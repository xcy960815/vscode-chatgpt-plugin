import * as vscode from 'vscode';

/** SecretStorage 中保存 API Key 的键名 */
const SECRET_API_KEY = 'chatgpt.gpt.apiKey';
/** 旧版本把 API Key 明文存放在 globalState 中，启动时会自动迁移到 SecretStorage */
const LEGACY_API_KEY_STATE = 'chatgpt-gpt-apiKey';

export class ConfigManager {
  private static _instance: ConfigManager;
  private _context!: vscode.ExtensionContext;
  /** SecretStorage 是异步 API，这里缓存一份供同步读取 */
  private _secretApiKey = '';

  private constructor() {}

  public static getInstance(): ConfigManager {
    if (!ConfigManager._instance) {
      ConfigManager._instance = new ConfigManager();
    }
    return ConfigManager._instance;
  }

  public async init(context: vscode.ExtensionContext): Promise<void> {
    this._context = context;
    await this.loadSecretApiKey();
    // 多窗口同步：其他窗口修改了 Key 后刷新本窗口的缓存
    context.subscriptions.push(
      context.secrets.onDidChange(async (event) => {
        if (event.key === SECRET_API_KEY) {
          this._secretApiKey = (await context.secrets.get(SECRET_API_KEY)) || '';
        }
      }),
    );
  }

  private async loadSecretApiKey(): Promise<void> {
    const { secrets, globalState } = this._context;
    let key = (await secrets.get(SECRET_API_KEY)) || '';
    const legacyKey = globalState.get<string>(LEGACY_API_KEY_STATE);
    if (legacyKey) {
      try {
        if (!key) {
          await secrets.store(SECRET_API_KEY, legacyKey);
          key = legacyKey;
        }
        await globalState.update(LEGACY_API_KEY_STATE, undefined);
      } catch (error) {
        // 系统钥匙串不可用时保留旧值，避免用户丢失 Key
        console.error('Failed to migrate API key to SecretStorage', error);
        key = key || legacyKey;
      }
    }
    this._secretApiKey = key;
  }

  private get chatGptConfig(): vscode.WorkspaceConfiguration {
    return vscode.workspace.getConfiguration('chatgpt');
  }

  /** 优先使用 SecretStorage 中的 Key；兼容用户手动写在 settings.json 里的 chatgpt.gpt.apiKey */
  public get apiKey(): string {
    return this._secretApiKey || this.chatGptConfig.get<string>('gpt.apiKey') || '';
  }

  /** 只写入 SecretStorage，不再同步写回 settings.json（避免明文落盘） */
  public async setApiKey(key: string): Promise<void> {
    await this._context.secrets.store(SECRET_API_KEY, key);
    this._secretApiKey = key;
  }

  public async clearApiKey(): Promise<void> {
    await this._context.secrets.delete(SECRET_API_KEY);
    this._secretApiKey = '';
  }

  public get model(): string {
    return (
      this.chatGptConfig.get<string>('gpt.customModel') ||
      this.chatGptConfig.get<string>('gpt.model') ||
      ''
    );
  }

  public get autoScroll(): boolean {
    return this.chatGptConfig.get<boolean>('response.autoScroll') || false;
  }

  public get subscribeToResponse(): boolean {
    return this.chatGptConfig.get<boolean>('response.subscribeToResponse') || false;
  }

  public get organization(): string {
    return this.chatGptConfig.get<string>('gpt.organization') || '';
  }

  public get maxTokens(): number {
    return this.chatGptConfig.get<number>('gpt.maxTokens') || 4096;
  }

  public get temperature(): number {
    // 用 ?? 而不是 ||：temperature = 0 是合法且常用的值（完全确定性输出）
    return this.chatGptConfig.get<number>('gpt.temperature') ?? 0.2;
  }

  /** 推理模型的 max_completion_tokens（包含隐藏推理 token），与普通模型的 maxTokens 分开配置 */
  public get reasoningMaxTokens(): number {
    return this.chatGptConfig.get<number>('gpt.reasoningMaxTokens') || 16384;
  }

  public get reasoningEffort(): 'low' | 'medium' | 'high' {
    return this.chatGptConfig.get<'low' | 'medium' | 'high'>('gpt.reasoningEffort') || 'medium';
  }

  public get apiBaseUrl(): string {
    return this.chatGptConfig.get<string>('gpt.apiBaseUrl')?.trim() || '';
  }

  public get systemMessage(): string {
    return this.chatGptConfig.get<string>('gpt.systemMessage') || '';
  }

  public getPromptPrefix(command: string): string | undefined {
    return this.chatGptConfig.get<string>(`promptPrefix.${command}`);
  }

  public async setPromptPrefix(command: string, value: string): Promise<void> {
    await this.chatGptConfig.update(`promptPrefix.${command}`, value, true);
  }

  public getPromptPrefixEnabled(command: string): boolean {
    return this.chatGptConfig.get<boolean>(`promptPrefix.${command}-enabled`) || false;
  }

  public get adhocPrompt(): string {
    return this._context.globalState.get<string>('chatgpt-adhoc-prompt') || '';
  }

  public setAdhocPrompt(prompt: string): void {
    this._context.globalState.update('chatgpt-adhoc-prompt', prompt);
  }
}

export const configManager = ConfigManager.getInstance();
