import * as vscode from 'vscode';
import { configManager } from '../config';
import { MAX_CONVERSATIONS } from '../conversation-store';
import { i18n } from '../i18n';
import type { ModelCatalog } from '../model-catalog';
import { buildCsp, getNonce } from '../webview-security';
import {
  buildSettingsView,
  CategoryId,
  getSettingDef,
  maskApiKey,
  ValidationResult,
} from './schema';

const REPOSITORY_URL = 'https://github.com/xcy960815/vscode-chatgpt-plugin';
const MARKETPLACE_URL =
  'https://marketplace.visualstudio.com/items?itemName=xcy960815.vscode-chatgpt-plugin';

/** 设置页需要的、由其他模块提供的能力 */
export interface SettingsPanelDeps {
  getHistoryCount(): number;
  clearHistory(): Promise<void>;
  catalog: ModelCatalog;
}

interface IncomingMessage {
  type?: string;
  key?: unknown;
  value?: unknown;
}

/**
 * 插件自己的设置页：在编辑区打开一个标签页，左侧分类导航，右侧是当前分类的设置项。
 * 只保留一个实例，重复打开时切换到已有标签页。
 */
export class SettingsPanel implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private panelDisposables: vscode.Disposable[] = [];
  private readonly disposables: { dispose(): unknown }[];
  /** 页面脚本已加载（收到 settings-ready）后才发送消息 */
  private ready = false;
  private initialCategory?: CategoryId;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly deps: SettingsPanelDeps,
  ) {
    this.disposables = [
      configManager.onDidChange(() => this.postValues()),
      configManager.onDidChangeApiKey(() => this.postExtras()),
      deps.catalog.onDidChange(() => this.onCatalogChange()),
    ];
  }

  public show(category?: CategoryId): void {
    if (this.panel) {
      this.panel.reveal();
      if (category) {
        if (this.ready) {
          this.post({ type: 'settings-navigate', category });
        } else {
          this.initialCategory = category;
        }
      }
      return;
    }

    this.initialCategory = category;
    this.ready = false;
    const mediaRoot = vscode.Uri.joinPath(this.context.extensionUri, 'media');
    const panel = vscode.window.createWebviewPanel(
      'vscode-chatgpt-plugin.settings',
      i18n.t('chatgpt.settings.title'),
      vscode.ViewColumn.Active,
      { enableScripts: true, localResourceRoots: [mediaRoot] },
    );
    panel.iconPath = vscode.Uri.joinPath(this.context.extensionUri, 'images', 'openai-logo.svg');
    panel.webview.html = this.getHtml(panel.webview, mediaRoot);
    this.panelDisposables = [
      panel.webview.onDidReceiveMessage((message: IncomingMessage) => this.onMessage(message)),
      panel.onDidChangeViewState(({ webviewPanel }) => {
        if (!webviewPanel.visible) {
          // 隐藏后页面会被卸载，重新显示时脚本重新加载并再次发送 settings-ready
          this.ready = false;
        } else if (this.ready) {
          this.postExtras();
        }
      }),
      panel.onDidDispose(() => this.disposePanel()),
    ];
    this.panel = panel;
  }

  public dispose(): void {
    this.panel?.dispose();
    this.disposePanel();
    this.disposables.forEach((d) => d.dispose());
  }

  private async onMessage(message: IncomingMessage): Promise<void> {
    const key = typeof message?.key === 'string' && getSettingDef(message.key) ? message.key : '';
    switch (message?.type) {
      case 'settings-ready':
        this.ready = true;
        this.postInit();
        void this.deps.catalog.refreshIfStale();
        break;
      case 'settings-update':
        if (key) {
          const result = await configManager.settings.set(key, message.value);
          this.post({ type: 'settings-validation', key, error: this.formatError(result) });
        }
        break;
      case 'settings-reset':
        if (key) {
          await configManager.settings.reset(key);
          this.post({ type: 'settings-validation', key, error: '' });
        }
        break;
      case 'apikey-set':
        await this.promptApiKey();
        break;
      case 'apikey-clear':
        await this.confirmThen('chatgpt.settings.apiKey.clearConfirm', () =>
          configManager.clearApiKey(),
        );
        break;
      case 'models-refresh':
        await this.deps.catalog.refresh();
        break;
      case 'history-clear':
        await this.confirmThen('chatgpt.settings.history.clearConfirm', async () => {
          await this.deps.clearHistory();
          this.postExtras();
        });
        break;
      default:
        break;
    }
  }

  /**
   * 模型列表变化：保存的模型可能变为有效或无效，值和列表都要刷新。
   * 换了 API 地址、Key 或组织后缓存被清空（idle），设置页开着时自动重新获取
   */
  private onCatalogChange(): void {
    this.postValues();
    this.postExtras();
    if (this.panel?.visible && this.ready && this.deps.catalog.getState().status === 'idle') {
      void this.deps.catalog.refresh();
    }
  }

  private postInit(): void {
    const strings = Object.fromEntries(
      Object.entries(i18n.dict).filter(([k]) => k.startsWith('chatgpt.settings.ui.')),
    );
    this.post({
      type: 'settings-init',
      categories: buildSettingsView((k) => i18n.t(k)),
      values: configManager.settings.getAll(),
      defaults: configManager.settings.getDefaults(),
      extras: this.getExtras(),
      strings,
      category: this.initialCategory,
    });
    this.initialCategory = undefined;
  }

  private postValues(): void {
    this.post({ type: 'settings-values', values: configManager.settings.getAll() });
  }

  private postExtras(): void {
    this.post({ type: 'settings-extras', extras: this.getExtras() });
  }

  private getExtras() {
    const apiKey = configManager.apiKey;
    return {
      hasApiKey: !!apiKey,
      // Key 本身不发送到页面，只发送掩码
      apiKeyMasked: maskApiKey(apiKey),
      models: this.deps.catalog.getState(),
      historyCount: this.deps.getHistoryCount(),
      historyLimit: MAX_CONVERSATIONS,
      version: String(this.context.extension.packageJSON.version ?? ''),
      vscodeVersion: vscode.version,
      links: {
        repository: REPOSITORY_URL,
        changelog: `${REPOSITORY_URL}/blob/main/CHANGELOG.md`,
        issues: `${REPOSITORY_URL}/issues`,
        marketplace: MARKETPLACE_URL,
      },
    };
  }

  private formatError(result: ValidationResult): string {
    if (result.ok) {
      return '';
    }
    const params = result.params ?? {};
    return i18n
      .t(result.error)
      .replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match));
  }

  /** Key 通过 VS Code 的密码输入框录入，不经过 webview */
  private async promptApiKey(): Promise<void> {
    const value = await vscode.window.showInputBox({
      title: i18n.t('chatgpt.pageMessage.updateApiKey.inputBox.title'),
      prompt: i18n.t('chatgpt.pageMessage.updateApiKey.inputBox.prompt'),
      placeHolder: i18n.t('chatgpt.pageMessage.updateApiKey.inputBox.placeholder'),
      password: true,
      ignoreFocusOut: true,
    });
    if (value?.trim()) {
      await configManager.setApiKey(value.trim());
    }
  }

  private async confirmThen(messageKey: string, action: () => Promise<unknown>): Promise<void> {
    const confirm = i18n.t('chatgpt.settings.confirmClear');
    const choice = await vscode.window.showWarningMessage(
      i18n.t(messageKey),
      { modal: true },
      confirm,
    );
    if (choice === confirm) {
      await action();
    }
  }

  private post(message: Record<string, unknown>): void {
    if (this.panel && this.ready) {
      this.panel.webview.postMessage(message);
    }
  }

  private disposePanel(): void {
    this.panelDisposables.forEach((d) => d.dispose());
    this.panelDisposables = [];
    this.panel = undefined;
    this.ready = false;
  }

  private getHtml(webview: vscode.Webview, mediaRoot: vscode.Uri): string {
    const nonce = getNonce();
    const uri = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(mediaRoot, file));
    const lang = vscode.env.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
    const title = i18n.t('chatgpt.settings.title').replace(/[<>&"]/g, '');
    return `<!DOCTYPE html>
<html lang="${lang}">
  <head>
    <meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="${buildCsp(webview.cspSource, nonce)}" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link href="${uri('settings.css')}" rel="stylesheet" />
    <title>${title}</title>
  </head>
  <body>
    <div class="settings-layout">
      <nav class="settings-nav" id="nav"></nav>
      <main class="settings-content" id="content"></main>
    </div>
    <script nonce="${nonce}" src="${uri('settings.js')}"></script>
  </body>
</html>`;
  }
}
