/// <reference lib="dom" />
import * as vscode from 'vscode';
import ChatgptViewProvider from './chatgpt-view-provider';
import { registerCommands } from './commands';
import { configManager } from './config';
import { DiffApplyManager } from './diff-apply';
import { i18n } from './i18n';
import { ModelCatalog } from './model-catalog';
import { listModels } from './openai-service';
import { SettingsPanel } from './settings/settings-panel';

export async function activate(context: vscode.ExtensionContext) {
  i18n.init(context);
  await configManager.init(context);

  const catalog = new ModelCatalog(context.globalState, listModels);
  configManager.setModelOptionsProvider(() => catalog.getModelIds());
  const diff = new DiffApplyManager();
  const chat = new ChatgptViewProvider(context, diff);
  const settings = new SettingsPanel(context, chat, catalog);

  context.subscriptions.push(
    catalog,
    diff,
    settings,
    vscode.window.registerWebviewViewProvider('vscode-chatgpt-plugin.view', chat, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    catalog.onDidChange(() => chat.sendModelInfo()),
    configManager.settings.onDidChange(({ key }) => {
      if (key === 'gpt.model' || key === 'gpt.customModel') {
        chat.sendModelInfo();
      }
    }),
  );
  registerCommands(context, chat, diff, settings);
}
