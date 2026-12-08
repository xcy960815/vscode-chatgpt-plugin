import * as path from 'node:path';
import * as vscode from 'vscode';
import ChatgptViewProvider from './chatgpt-view-provider';
import { configManager } from './config';
import { DiffApplyManager } from './diff-apply';
import { i18n } from './i18n';
import { BUILTIN_PROMPT_COMMANDS, CUSTOM_PROMPT_COMMANDS, isCategoryId } from './settings/schema';
import { SettingsPanel } from './settings/settings-panel';

/** 右键菜单命令，对应 package.json 中 `${command}-enabled` 的上下文开关 */
const menuCommands = [...BUILTIN_PROMPT_COMMANDS, 'adhoc', ...CUSTOM_PROMPT_COMMANDS];

/** 直接使用设置中 Prompt 的内置命令 */
const builtinPromptCommands = BUILTIN_PROMPT_COMMANDS;

/** 首次使用时让用户输入 Prompt 并保存的自定义命令：[命令名, 输入框文案的 i18n 前缀] */
const customPromptCommands: [string, string][] = [
  ['customPrompt1', 'chatgpt.pageMessage.customCommand1'],
  ['customPrompt2', 'chatgpt.pageMessage.customCommand2'],
];

interface SelectionContext {
  code: string;
  language: string;
  fileName: string;
}

/** 读取当前编辑器的选中代码（去掉首尾空白）；没有编辑器或没有选中内容时返回 undefined */
function getSelectionContext(): SelectionContext | undefined {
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
  const sendWithSelection = (prompt: string, command: string, selection: SelectionContext) => {
    chatGptViewProvider.sendApiRequest(prompt, { command, ...selection });
  };

  context.subscriptions.push(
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
        chatGptViewProvider.sendApiRequest(question, { command: 'freeText' });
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
      chatGptViewProvider.clearSession();
    }),

    // 内置右键命令：选中代码 + 配置中的 promptPrefix
    ...builtinPromptCommands.map((command) =>
      vscode.commands.registerCommand(`vscode-chatgpt.${command}`, () => {
        const selection = getSelectionContext();
        const prompt = configManager.getPromptPrefix(command);
        if (selection && prompt) {
          sendWithSelection(prompt, command, selection);
        }
      }),
    ),

    // 自定义命令：首次使用时输入 Prompt 并保存到配置，之后直接使用
    ...customPromptCommands.map(([command, i18nPrefix]) =>
      vscode.commands.registerCommand(`vscode-chatgpt.${command}`, async () => {
        const selection = getSelectionContext();
        if (!selection) {
          return;
        }
        let prompt = configManager.getPromptPrefix(command);
        if (!prompt) {
          prompt = await askForPrompt(i18nPrefix);
          if (!prompt) {
            return;
          }
          await configManager.setPromptPrefix(command, prompt);
        }
        sendWithSelection(prompt, command, selection);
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
      sendWithSelection(prompt, 'adhoc', selection);
    }),

    // Ask with Selection：把选中代码作为附件放到输入框上方
    vscode.commands.registerCommand('vscode-chatgpt.askSelection', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.selection.isEmpty) {
        return;
      }
      await chatGptViewProvider.showWebview();
      chatGptViewProvider.attachSelection(
        editor.document.getText(editor.selection),
        editor.document.languageId,
        path.basename(editor.document.fileName),
        true,
      );
    }),
  );
}

export function setRightMenu() {
  menuCommands.forEach((command) => {
    const commandEnabled = configManager.getPromptPrefixEnabled(command);
    vscode.commands.executeCommand('setContext', `${command}-enabled`, commandEnabled);
  });
}
