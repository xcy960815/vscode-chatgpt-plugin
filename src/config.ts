import * as vscode from 'vscode';
import { i18n } from './i18n';
import { ReasoningMode } from './models';
import { collectLegacySettings, getSettingDef, SettingValue } from './settings/schema';
import { SETTINGS_STATE_KEY, SettingChange, SettingsStore } from './settings/settings-store';

/** SecretStorage 中保存 API Key 的键名（与旧版 settings.json 中的配置名相同） */
const SECRET_API_KEY = 'chatgpt.gpt.apiKey';
/** 旧版本把 API Key 明文存放在 globalState 中，启动时会自动迁移到 SecretStorage */
const LEGACY_API_KEY_STATE = 'chatgpt-gpt-apiKey';
/** settings.json → 插件自有存储的一次性迁移标记 */
const MIGRATION_FLAG = 'chatgpt.settings.migratedFromSettingsJson';

export class ConfigManager {
  private static _instance: ConfigManager;
  private _context!: vscode.ExtensionContext;
  private _store!: SettingsStore;
  /** SecretStorage 是异步 API，这里缓存一份供同步读取 */
  private _secretApiKey = '';
  /** 当前 API 地址下获取到的模型名，由 ModelCatalog 提供 */
  private _modelOptions: () => string[] = () => [];
  private readonly _onDidChangeApiKey = new vscode.EventEmitter<void>();
  public readonly onDidChangeApiKey = this._onDidChangeApiKey.event;

  private constructor() {}

  public static getInstance(): ConfigManager {
    if (!ConfigManager._instance) {
      ConfigManager._instance = new ConfigManager();
    }
    return ConfigManager._instance;
  }

  /** 需要在 i18n.init 之后调用：部分默认值（内置 Prompt、系统提示词）来自翻译文本 */
  public async init(context: vscode.ExtensionContext): Promise<void> {
    this._context = context;
    this._store = new SettingsStore(
      context.globalState,
      (key) => i18n.t(key),
      (key) => (key === 'gpt.model' ? this._modelOptions() : []),
    );
    await this.loadSecretApiKey();
    await this.migrateFromSettingsJson();
    this.applySync();
    context.subscriptions.push(
      this._onDidChangeApiKey,
      this._store.onDidChange(({ key }) => {
        if (key === 'sync.enabled') {
          this.applySync();
        }
      }),
      // 多窗口同步：其他窗口修改了 Key 后刷新本窗口的缓存
      context.secrets.onDidChange(async (event) => {
        if (event.key === SECRET_API_KEY) {
          this._secretApiKey = (await context.secrets.get(SECRET_API_KEY)) || '';
          this._onDidChangeApiKey.fire();
        }
      }),
    );
  }

  /** 让“模型”设置也接受从 API 获取到的模型 */
  public setModelOptionsProvider(provider: () => string[]): void {
    this._modelOptions = provider;
  }

  /** 插件自有的设置存储（设置页读写） */
  public get settings(): SettingsStore {
    return this._store;
  }

  public onDidChange(listener: (change: SettingChange) => void): { dispose(): void } {
    return this._store.onDidChange(listener);
  }

  private read<T extends SettingValue>(key: string): T {
    return this._store.get<T>(key);
  }

  /** 普通设置按开关加入设置同步；API Key 在 SecretStorage 中，对话历史和本机设置不同步 */
  private applySync(): void {
    const enabled = this._store.get<boolean>('sync.enabled');
    this._context.globalState.setKeysForSync(enabled ? [SETTINGS_STATE_KEY] : []);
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

  /**
   * 把旧版 settings.json 中的 `chatgpt.*` 配置迁移到插件自有存储，只执行一次。
   * 之后不再读取 settings.json（package.json 已不再声明这些配置项）。
   */
  private async migrateFromSettingsJson(): Promise<void> {
    const { globalState } = this._context;
    if (globalState.get<boolean>(MIGRATION_FLAG)) {
      return;
    }
    try {
      const configuration = vscode.workspace.getConfiguration();
      const readLegacy = (legacyKey: string): unknown => {
        const inspected = configuration.inspect(legacyKey);
        // 优先用户级配置；没有时再取当前工作区的配置
        return (
          inspected?.globalValue ?? inspected?.workspaceValue ?? inspected?.workspaceFolderValue
        );
      };
      const imported = await this._store.importMissing(collectLegacySettings(readLegacy).values);

      const legacyApiKey = readLegacy(SECRET_API_KEY);
      const legacyKeyText = typeof legacyApiKey === 'string' ? legacyApiKey.trim() : '';
      const apiKeyInSettings = legacyKeyText !== '';
      if (apiKeyInSettings && !this._secretApiKey) {
        await this.setApiKey(legacyKeyText);
      }

      await globalState.update(MIGRATION_FLAG, true);
      this.notifyMigration(imported.length > 0, apiKeyInSettings);
    } catch (error) {
      // 不阻塞激活；未写入迁移标记，下次启动会重试（只填充缺失项，不会覆盖新设置）
      console.error('Failed to migrate settings from settings.json', error);
    }
  }

  private notifyMigration(settingsMoved: boolean, apiKeyInSettings: boolean): void {
    if (!settingsMoved && !apiKeyInSettings) {
      return;
    }
    const openSettings = i18n.t('chatgpt.settings.openSettings');
    const openSettingsJson = i18n.t('chatgpt.settings.migration.openSettingsJson');
    const message = [
      settingsMoved ? i18n.t('chatgpt.settings.migration.done') : '',
      apiKeyInSettings ? i18n.t('chatgpt.settings.migration.apiKeyInSettings') : '',
    ]
      .filter(Boolean)
      .join(' ');
    // settings.json 里还留着明文 Key 时用警告提示，并提供打开 settings.json 的按钮
    const notification = apiKeyInSettings
      ? vscode.window.showWarningMessage(message, openSettingsJson, openSettings)
      : vscode.window.showInformationMessage(message, openSettings);
    notification.then((choice) => {
      if (choice === openSettings) {
        vscode.commands.executeCommand('vscode-chatgpt.openSettings');
      } else if (choice === openSettingsJson) {
        vscode.commands.executeCommand('workbench.action.openSettingsJson');
      }
    });
  }

  public get apiKey(): string {
    return this._secretApiKey;
  }

  public async setApiKey(key: string): Promise<void> {
    await this._context.secrets.store(SECRET_API_KEY, key);
    this._secretApiKey = key;
    this._onDidChangeApiKey.fire();
  }

  public async clearApiKey(): Promise<void> {
    await this._context.secrets.delete(SECRET_API_KEY);
    this._secretApiKey = '';
    this._onDidChangeApiKey.fire();
  }

  /** 自定义模型名不为空时覆盖下拉框中的模型 */
  public get model(): string {
    return this.read<string>('gpt.customModel').trim() || this.read<string>('gpt.model');
  }

  public get reasoningMode(): ReasoningMode {
    return this.read<string>('gpt.reasoningMode') as ReasoningMode;
  }

  public get autoScroll(): boolean {
    return this.read<boolean>('response.autoScroll');
  }

  public get subscribeToResponse(): boolean {
    return this.read<boolean>('response.subscribeToResponse');
  }

  public get organization(): string {
    return this.read<string>('gpt.organization');
  }

  public get maxTokens(): number {
    return this.read<number>('gpt.maxTokens');
  }

  public get temperature(): number {
    return this.read<number>('gpt.temperature');
  }

  /** 推理模型的 max_completion_tokens（包含隐藏推理 token），与普通模型的 maxTokens 分开配置 */
  public get reasoningMaxTokens(): number {
    return this.read<number>('gpt.reasoningMaxTokens');
  }

  public get reasoningEffort(): 'low' | 'medium' | 'high' {
    return this.read<string>('gpt.reasoningEffort') as 'low' | 'medium' | 'high';
  }

  /** 为空时使用 SDK 默认地址 https://api.openai.com/v1 */
  public get apiBaseUrl(): string {
    return this.read<string>('gpt.apiBaseUrl');
  }

  public get systemMessage(): string {
    return this.read<string>('gpt.systemMessage');
  }

  public getPromptPrefix(command: string): string | undefined {
    const key = `promptPrefix.${command}`;
    return getSettingDef(key) ? this.read<string>(key) : undefined;
  }

  public async setPromptPrefix(command: string, value: string): Promise<void> {
    await this._store.set(`promptPrefix.${command}`, value);
  }

  public getPromptPrefixEnabled(command: string): boolean {
    const key = `promptPrefix.${command}-enabled`;
    return getSettingDef(key) ? this.read<boolean>(key) : false;
  }

  public get adhocPrompt(): string {
    return this._context.globalState.get<string>('chatgpt-adhoc-prompt') || '';
  }

  public setAdhocPrompt(prompt: string): void {
    this._context.globalState.update('chatgpt-adhoc-prompt', prompt);
  }
}

export const configManager = ConfigManager.getInstance();
