/// <reference lib="dom" />
import * as vscode from 'vscode';
import ChatgptViewProvider from './chatgpt-view-provider';
import { registerCommands, setRightMenu } from './commands';
import { configManager } from './config';
import { DiffApplyManager } from './diff-apply';
import { i18n } from './i18n';
import { ModelCatalog } from './model-catalog';
import { listModels } from './openai-service';
import { SettingsPanel } from './settings/settings-panel';

export async function activate(context: vscode.ExtensionContext) {
  // 1. 先初始化国际化：配置的部分默认值（内置 Prompt、系统提示词）来自翻译文本
  i18n.init(context);
  await configManager.init(context);

  // 模型列表：从 API 的 /models 获取并缓存；“模型”设置的校验也会用到。
  // 需要在设置页之前创建，Key 变化时先清缓存，设置页再据此重新获取
  const modelCatalog = new ModelCatalog(context.globalState, listModels);
  configManager.setModelOptionsProvider(() => modelCatalog.getModelIds());
  context.subscriptions.push(modelCatalog);

  // 2. 注册 webview
  const diffManager = new DiffApplyManager();
  context.subscriptions.push(diffManager);
  const chatGptViewProvider = new ChatgptViewProvider(context, diffManager);
  const webviewViewProvider = vscode.window.registerWebviewViewProvider(
    'vscode-chatgpt-plugin.view',
    chatGptViewProvider,
    {
      webviewOptions: {
        retainContextWhenHidden: true, // webview被隐藏时保持状态，避免被重置
      },
    },
  );

  // 3. 设置页
  const settingsPanel = new SettingsPanel(context, {
    getHistoryCount: () => chatGptViewProvider.getHistoryCount(),
    clearHistory: () => chatGptViewProvider.clearAllHistory(),
    catalog: modelCatalog,
  });

  // 4. 注册所有的扩展命令
  registerCommands(context, chatGptViewProvider, diffManager, settingsPanel);

  // 5. 设置变化：模型与参数每次请求实时读取，这里只刷新需要主动更新的界面
  const settingsChanged = configManager.onDidChange(({ key }) => {
    if (key === 'gpt.model' || key === 'gpt.customModel') {
      chatGptViewProvider.sendModelInfo();
    }
    if (key.startsWith('promptPrefix.')) {
      setRightMenu();
    }
  });

  // 模型列表更新后，保存的模型可能变为有效或无效，同步刷新面板底部的模型名
  const catalogChanged = modelCatalog.onDidChange(() => chatGptViewProvider.sendModelInfo());

  context.subscriptions.push(webviewViewProvider, settingsPanel, settingsChanged, catalogChanged);

  // 6. 更新右键菜单的启用状态
  setRightMenu();
}

export function deactivate() {}
