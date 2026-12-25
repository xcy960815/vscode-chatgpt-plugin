import type ChatgptViewProvider from '../chatgpt-view-provider';
import * as vscode from 'vscode';
import { configManager } from '../config';
import { MAX_CONVERSATIONS } from '../conversation-store';
import { i18n } from '../i18n';
import type { ModelCatalog } from '../model-catalog';
import { buildCsp, getNonce } from '../webview-security';
import { buildSettingsView, CategoryId, getSettingDef, maskApiKey } from './schema';

const REPOSITORY_URL = 'https://github.com/xcy960815/vscode-chatgpt-plugin';
const MARKETPLACE_URL =
  'https://marketplace.visualstudio.com/items?itemName=xcy960815.vscode-chatgpt-plugin';

interface IncomingMessage {
  type?: string;
  key?: unknown;
  value?: unknown;
}

export class SettingsPanel implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private ready = false;
  private initialCategory?: CategoryId;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly chat: ChatgptViewProvider,
    private readonly catalog: ModelCatalog,
  ) {}

  public show(category?: CategoryId): void {
    if (this.panel) {
      this.panel.reveal();
      if (category && this.ready) {
        this.post({ type: 'settings-navigate', category });
      } else if (category) {
        this.initialCategory = category;
      }
      return;
    }

    this.initialCategory = category;
    const mediaRoot = vscode.Uri.joinPath(this.context.extensionUri, 'media');
    const panel = vscode.window.createWebviewPanel(
      'vscode-chatgpt-plugin.settings',
      i18n.t('chatgpt.settings.title'),
      vscode.ViewColumn.Active,
      { enableScripts: true, localResourceRoots: [mediaRoot] },
    );
    this.panel = panel;
    panel.iconPath = vscode.Uri.joinPath(this.context.extensionUri, 'images', 'openai-logo.svg');
    const subscriptions = [
      configManager.settings.onDidChange((change) =>
        this.post({ type: 'settings-change', ...change }),
      ),
      configManager.onDidChangeApiKey(() =>
        this.updateWidget('apiKey', maskApiKey(configManager.apiKey)),
      ),
      this.catalog.onDidChange(() => {
        if (!this.ready) {
          return;
        }
        // 列表变化可能让保存的模型失效或重新可用。
        const models = this.catalog.getState();
        this.post({
          type: 'widget-change',
          widget: 'models',
          value: models,
          model: configManager.settings.get('gpt.model'),
        });
        if (models.status === 'idle' && panel.visible) {
          void this.catalog.refresh();
        }
      }),
      panel.webview.onDidReceiveMessage((message: IncomingMessage) => this.onMessage(message)),
      panel.onDidChangeViewState(() => {
        if (!panel.visible) {
          this.ready = false;
        } else if (this.ready) {
          this.updateWidget('history', this.chat.getHistoryCount());
        }
      }),
    ];
    panel.onDidDispose(() => {
      subscriptions.forEach((d) => d.dispose());
      this.panel = undefined;
      this.ready = false;
    });
    panel.webview.html = this.getHtml(panel.webview, mediaRoot);
  }

  public dispose(): void {
    this.panel?.dispose();
  }

  private post(message: Record<string, unknown>): void {
    if (this.ready) {
      this.panel?.webview.postMessage(message);
    }
  }

  private updateWidget(widget: string, value: unknown): void {
    this.post({ type: 'widget-change', widget, value });
  }

  private async onMessage(message: IncomingMessage): Promise<void> {
    const { settings } = configManager;
    const key = message?.key;
    switch (message?.type) {
      case 'settings-ready':
        this.ready = true;
        this.postInit();
        void this.catalog.refreshIfStale();
        break;
      case 'settings-update':
      case 'settings-reset': {
        if (typeof key !== 'string' || !getSettingDef(key)) {
          return;
        }
        if (message.type === 'settings-reset') {
          return settings.reset(key);
        }
        const result = await settings.set(key, message.value);
        if (!result.ok) {
          const params = result.params ?? {};
          const error = i18n
            .t(result.error)
            .replace(/\{(\w+)\}/g, (match, name) =>
              name in params ? String(params[name]) : match,
            );
          this.post({ type: 'settings-validation', key, error });
        }
        break;
      }
      case 'apikey-set':
        await this.saveApiKey(message.value);
        break;
      case 'apikey-clear':
        await configManager.clearApiKey();
        break;
      case 'models-refresh':
        await this.catalog.refresh();
        break;
      case 'history-clear': {
        const confirm = i18n.t('chatgpt.settings.confirmClear');
        const choice = await vscode.window.showWarningMessage(
          i18n.t('chatgpt.settings.history.clearConfirm'),
          { modal: true },
          confirm,
        );
        if (choice === confirm) {
          await this.chat.clearAllHistory();
          this.updateWidget('history', this.chat.getHistoryCount());
        }
        break;
      }
    }
  }

  private postInit(): void {
    this.post({
      type: 'settings-init',
      category: this.initialCategory,
      categories: buildSettingsView((k) => i18n.t(k)),
      values: configManager.settings.getAll(),
      defaults: configManager.settings.getDefaults(),
      strings: Object.fromEntries(
        Object.entries(i18n.dict).filter(([k]) => k.startsWith('chatgpt.settings.ui.')),
      ),
      historyLimit: MAX_CONVERSATIONS,
      widgets: {
        apiKey: maskApiKey(configManager.apiKey),
        models: this.catalog.getState(),
        history: this.chat.getHistoryCount(),
        about: {
          version: String(this.context.extension.packageJSON.version ?? ''),
          vscodeVersion: vscode.version,
          links: {
            repository: REPOSITORY_URL,
            changelog: `${REPOSITORY_URL}/blob/main/CHANGELOG.md`,
            issues: `${REPOSITORY_URL}/issues`,
            marketplace: MARKETPLACE_URL,
          },
        },
      },
    });
    this.initialCategory = undefined;
  }

  private async saveApiKey(raw: unknown): Promise<void> {
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (!value) {
      this.post({ type: 'apikey-result', error: i18n.t('chatgpt.settings.ui.apiKey.empty') });
      return;
    }
    try {
      await configManager.setApiKey(value);
      this.post({ type: 'apikey-result', error: '' });
    } catch (error) {
      // 系统钥匙串不可用等情况
      const message = error instanceof Error && error.message ? error.message : String(error);
      this.post({
        type: 'apikey-result',
        error: i18n.t('chatgpt.settings.apiKey.saveFailed').replace('{error}', message),
      });
    }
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
