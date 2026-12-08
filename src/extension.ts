/// <reference lib="dom" />
import * as vscode from 'vscode';
import ChatgptViewProvider from './chatgpt-view-provider';
import { registerCommands, setRightMenu } from './commands';
import { configManager } from './config';
import { DiffApplyManager } from './diff-apply';
import { i18n } from './i18n';

export async function activate(context: vscode.ExtensionContext) {
  // 1. 初始化配置与国际化支持
  await configManager.init(context);
  i18n.init(context);

  // 2. 注册webview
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

  // 3. 注册所有的扩展命令
  registerCommands(context, chatGptViewProvider, diffManager);

  // 4. 监听配置文件变更
  const vscodeConfigChanged = vscode.workspace.onDidChangeConfiguration((event) => {
    // 其余 gpt.* 配置无需在此处理：模型与参数每次请求实时读取，
    // apiKey / apiBaseUrl / organization 的变化由 OpenAIService 在下次请求时自动检测并重建客户端

    // 模型变化时同步更新面板底部显示的模型名称
    if (
      event.affectsConfiguration('chatgpt.gpt.model') ||
      event.affectsConfiguration('chatgpt.gpt.customModel')
    ) {
      chatGptViewProvider.sendModelInfo();
    }

    if (
      // 监听 promptPrefix 配置变更，重新设置右键菜单
      event.affectsConfiguration('chatgpt.promptPrefix')
    ) {
      setRightMenu();
    }
  });

  context.subscriptions.push(webviewViewProvider, vscodeConfigChanged);

  // 5. 更新右键菜单的启用状态
  setRightMenu();
}

export function deactivate() {}
