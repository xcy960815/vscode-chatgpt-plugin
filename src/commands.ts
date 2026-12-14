import * as path from 'node:path';
import * as vscode from 'vscode';
import ChatgptViewProvider from './chatgpt-view-provider';
import { configManager } from './config';
import { DiffApplyManager } from './diff-apply';
import { i18n } from './i18n';
import { CUSTOM_PROMPTS, PROMPT_COMMANDS, isCategoryId } from './settings/schema';
import { SettingsPanel } from './settings/settings-panel';

/** 读取当前编辑器的选中代码（去掉首尾空白）；没有编辑器或没有选中内容时返回 undefined */
function getSelectionContext() {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return undefined;
  }
  const code = editor.document.getText(editor.selection).trim();
  if (!code) {
    return undefined;
  }
  return {
    code,
    language: editor.document.languageId,
    fileName: path.basename(editor.document.fileName),
  };
}

/** 弹出输入框，返回去掉首尾空白的内容；取消或为空时返回 undefined */
async function askForPrompt(i18nPrefix: string, value = ''): Promise<string | undefined> {
  const input = await vscode.window.showInputBox({
    title: i18n.t(`${i18nPrefix}.inputBox.title`),
    prompt: i18n.t(`${i18nPrefix}.inputBox.prompt`),
    placeHolder: i18n.t(`${i18nPrefix}.inputBox.placeholder`),
    ignoreFocusOut: true,
    value,
  });
  return input?.trim() || undefined;
}

export function registerCommands(
  context: vscode.ExtensionContext,
  chatGptViewProvider: ChatgptViewProvider,
  diffManager: DiffApplyManager,
  settingsPanel: SettingsPanel,
) {
  const { settings } = configManager;
  for (const command of [...PROMPT_COMMANDS, 'adhoc']) {
    const key = command + '-enabled';
    vscode.commands.executeCommand('setContext', key, settings.get<boolean>('promptPrefix.' + key));
  }

  context.subscriptions.push(
    settings.onDidChange(({ key, value }) => {
      if (key.startsWith('promptPrefix.') && key.endsWith('-enabled')) {
        vscode.commands.executeCommand('setContext', key.slice('promptPrefix.'.length), value);
      }
    }),
    // 打开插件自己的设置页；可传入分类 id 直接定位（如 'account'、'contextMenu'）
    vscode.commands.registerCommand('vscode-chatgpt.openSettings', (category?: unknown) =>
      settingsPanel.show(isCategoryId(category) ? category : undefined),
    ),

    // Apply Diff 的“接受 / 放弃”（Diff 编辑器标题栏按钮，也可从命令面板调用）
    vscode.commands.registerCommand('vscode-chatgpt.acceptDiff', (uri?: vscode.Uri) =>
      diffManager.accept(uri),
    ),
    vscode.commands.registerCommand('vscode-chatgpt.rejectDiff', (uri?: vscode.Uri) =>
      diffManager.reject(uri),
    ),

    // 自由提问
    vscode.commands.registerCommand('vscode-chatgpt.freeText', async () => {
      const question = await vscode.window.showInputBox({
        prompt: i18n.t('chatgpt.pageMessage.askAnything.inputBox.prompt'),
      });
      if (question) {
        chatGptViewProvider.sendApiRequest(question);
      }
    }),

    // 清空对话 / 导出对话
    vscode.commands.registerCommand('vscode-chatgpt.clearConversation', () => {
      chatGptViewProvider.sendMessageToWebview({ type: 'clear-conversation' }, true);
    }),
    vscode.commands.registerCommand('vscode-chatgpt.exportConversation', () => {
      chatGptViewProvider.sendMessageToWebview({ type: 'export-conversation' }, true);
    }),

    // 清除 API Key 和全部会话
    vscode.commands.registerCommand('vscode-chatgpt.clearSession', async () => {
      await configManager.clearApiKey();
      await chatGptViewProvider.clearAllHistory();
    }),

    // 自定义命令首次使用时询问并保存 Prompt，之后与内置命令共用发送流程。
    ...PROMPT_COMMANDS.map((command) =>
      vscode.commands.registerCommand(`vscode-chatgpt.${command}`, async () => {
        const selection = getSelectionContext();
        if (!selection) {
          return;
        }
        const key = `promptPrefix.${command}`;
        let prompt = settings.get<string>(key);
        const inputPrefix = CUSTOM_PROMPTS.get(command);
        if (!prompt && inputPrefix) {
          const input = await askForPrompt(inputPrefix);
          if (!input) {
            return;
          }
          await settings.set(key, input);
          prompt = input;
        }
        if (prompt) {
          chatGptViewProvider.sendApiRequest(prompt, selection);
        }
      }),
    ),

    // 临时指令：每次都弹出输入框，默认填入上一次的内容
    vscode.commands.registerCommand('vscode-chatgpt.adhoc', async () => {
      const selection = getSelectionContext();
      if (!selection) {
        return;
      }
      const prompt = await askForPrompt(
        'chatgpt.pageMessage.adhocCommand',
        configManager.adhocPrompt,
      );
      if (!prompt) {
        return;
      }
      configManager.setAdhocPrompt(prompt);
      chatGptViewProvider.sendApiRequest(prompt, selection);
    }),

    // Ask with Selection：把选中代码作为附件放到输入框上方
    vscode.commands.registerCommand('vscode-chatgpt.askSelection', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.selection.isEmpty) {
        return;
      }
      await chatGptViewProvider.showWebview();
      chatGptViewProvider.sendMessageToWebview({
        type: 'selection-data',
        content: editor.document.getText(editor.selection),
        language: editor.document.languageId,
        filename: path.basename(editor.document.fileName),
      });
    }),
  );
}
