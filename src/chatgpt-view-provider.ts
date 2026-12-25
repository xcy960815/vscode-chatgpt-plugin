import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { alignIndentation, indentWidth, IndentStyle } from './code-indent';
import { OpenAIService } from './openai-service';
import { configManager } from './config';
import type { IncomingMessage, WebviewMessage } from '../types';
import { Conversation, ConversationStore } from './conversation-store';
import { mergeAiIntoDocument } from './code-merge';
import { DiffApplyManager } from './diff-apply';
import { i18n } from './i18n';
import { DEFAULT_MODEL, getContextWindow } from './models';
import { PendingMessageQueue } from './pending-message-queue';
import { buildCsp, getNonce } from './webview-security';
import { buildQuestion, hasUnclosedCodeFence } from './prompt-builder';

interface RequestOptions {
  code?: string;
  language?: string;
  fileName?: string;
  previousAnswer?: string;
}

export default class ChatgptViewProvider implements vscode.WebviewViewProvider {
  private webView?: vscode.WebviewView;
  private openaiService = new OpenAIService();
  private currentConversationId = '';
  private activeRequest?: AbortController;
  /** 前端脚本已加载并注册消息监听（收到 webview-ready）后才直接发送消息 */
  private webviewReady = false;
  /** 前端就绪前发出的消息，就绪后按顺序补发 */
  private pendingMessages = new PendingMessageQueue<WebviewMessage>();
  private conversationStore: ConversationStore;

  constructor(private context: vscode.ExtensionContext, private diffManager: DiffApplyManager) {
    this.conversationStore = new ConversationStore(context);
  }

  private async onMessage(data: IncomingMessage): Promise<void> {
    switch (data.type) {
      case 'add-question':
        this.sendApiRequest(data.value || '', {
          code: data.attachedContent,
          language: data.attachedLanguage,
        });
        break;
      case 'insert-code':
        // appendText 会正确转义 snippet 语法中的 $、}、\，保证代码原样插入，
        // 同时保留 insertSnippet 的自动缩进与多光标行为
        vscode.window.activeTextEditor?.insertSnippet(
          new vscode.SnippetString().appendText(data.value || ''),
        );
        break;
      case 'open-newtab':
        const document = await vscode.workspace.openTextDocument({
          content: data.value,
          language: data.language,
        });
        vscode.window.showTextDocument(document);
        break;
      case 'clear-conversation':
        this.resetConversation();
        break;
      case 'stop-generating':
        this.activeRequest?.abort();
        break;
      case 'load-history':
        this.sendHistoryList();
        break;
      case 'load-conversation':
        await this.loadConversation(data.value || '');
        break;
      case 'delete-conversation':
        await this.deleteConversation(data.value || '');
        break;
      case 'get-current-file':
        this.handleGetCurrentFile();
        break;
      case 'webview-ready':
        this.handleWebviewReady();
        break;
      case 'apply-code':
        await this.handleApplyCode(data.value || '');
        break;
    }
  }

  public resolveWebviewView(webviewView: vscode.WebviewView) {
    this.webView = webviewView;
    this.webviewReady = false;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.context.extensionUri],
    };
    webviewView.webview.html = this.getWebviewHtml(webviewView.webview);
    webviewView.webview.onDidReceiveMessage((message) => this.onMessage(message));
    webviewView.onDidDispose(() => {
      if (this.webView === webviewView) {
        this.webView = undefined;
        this.webviewReady = false;
        this.pendingMessages.clear();
      }
    });
    // 模型名称、历史列表等初始状态在前端发来 webview-ready 后推送（见 handleWebviewReady）
  }

  private resetConversation(conversation?: Conversation): void {
    this.activeRequest?.abort();
    this.currentConversationId = conversation?.id ?? '';
    this.openaiService = new OpenAIService(conversation?.messages);
  }

  /** 读取当前活动编辑器文件信息并回传给前端 */
  private handleGetCurrentFile(): void {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      this.sendMessageToWebview({
        type: 'current-file-data',
        filename: '',
        language: '',
        content: '',
      });
      return;
    }
    const document = editor.document;
    const fullContent = document.getText();
    const MAX_FILE_CHARS = 50000;
    const truncated = fullContent.length > MAX_FILE_CHARS;
    this.sendMessageToWebview({
      type: 'current-file-data',
      filename: path.basename(document.fileName),
      language: document.languageId,
      content: truncated ? fullContent.slice(0, MAX_FILE_CHARS) : fullContent,
      truncated,
    });
  }

  /** 将 AI 代码与当前编辑器内容做 Diff 对比；确认后可在 Diff 标题栏一键写回 */
  private async handleApplyCode(aiCode: string): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showWarningMessage('No active editor to apply code to.');
      return;
    }
    // 焦点停在上一个 AI Diff 的虚拟文档上时，无法确定要修改哪个文件
    if (this.diffManager.isDiffDocument(editor.document.uri)) {
      vscode.window.showWarningMessage(i18n.t('chatgpt.pageMessage.applyDiff.pendingDiff'));
      return;
    }

    if (!aiCode.trim()) {
      vscode.window.showWarningMessage('AI code block is empty.');
      return;
    }

    const document = editor.document;
    const selection = editor.selection;
    const style = this.getIndentStyle(editor);
    const eol = document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
    const fileName = path.basename(document.fileName);
    const fullText = document.getText();
    const aiLines = aiCode.split(/\r?\n/);

    if (!selection.isEmpty) {
      // 选区模式：原始选区 vs AI 代码
      // 选区从行首缩进区内开始时（最常见的整行/整块选择），把左侧扩展到行首，
      // 两侧都带完整缩进，AI 代码再对齐到选区首个非空行的缩进；
      // 选区从行中间开始（如只选了一个表达式）时不调整缩进
      const startLine = document.lineAt(selection.start.line);
      const fromLineStart = selection.start.character <= startLine.firstNonWhitespaceCharacterIndex;
      const range = fromLineStart
        ? new vscode.Range(startLine.range.start, selection.end)
        : selection;
      const originalText = document.getText(range);
      const anchorLine = originalText.split(/\r?\n/).find((l) => l.trim().length > 0);
      const aiText = (
        fromLineStart && anchorLine !== undefined
          ? alignIndentation(aiLines, indentWidth(anchorLine, style.tabSize), style)
          : aiLines
      ).join(eol);

      const start = document.offsetAt(range.start);
      const end = document.offsetAt(range.end);
      await this.diffManager.open({
        document,
        leftContent: originalText,
        leftLabel: 'Original Selection',
        rightContent: aiText,
        rightLabel: 'AI Code',
        title: `Original Selection ↔ AI Code (${fileName})`,
        modifiedText: fullText.slice(0, start) + aiText + fullText.slice(end),
      });
    } else {
      // 全文模式：将 AI 代码智能合并到全文，左侧直接是当前文件
      const mergedText = mergeAiIntoDocument(fullText, aiCode, style);
      await this.diffManager.open({
        document,
        rightContent: mergedText,
        rightLabel: 'AI Modified',
        title: `Current File ↔ AI Modified (${fileName})`,
        modifiedText: mergedText,
      });
    }
  }

  /** 读取编辑器的缩进设置（VS Code 已按 detectIndentation 解析为实际值） */
  private getIndentStyle(editor: vscode.TextEditor): IndentStyle {
    const { insertSpaces, tabSize } = editor.options;
    return {
      insertSpaces: typeof insertSpaces === 'boolean' ? insertSpaces : true,
      tabSize: typeof tabSize === 'number' && tabSize > 0 ? tabSize : 4,
    };
  }

  /** 没有 API Key：不弹框，在聊天面板显示提示，并打开设置页的「账号与 API」 */
  private async handleMissingApiKey(): Promise<void> {
    await this.showWebview();
    this.sendMessageToWebview({
      type: 'add-error',
      value: i18n.t('chatgpt.pageMessage.noApiKey.message'),
      autoScroll: configManager.autoScroll,
    });
    await vscode.commands.executeCommand('vscode-chatgpt.openSettings', 'account');
  }

  public async showWebview(): Promise<void> {
    if (this.webView) {
      this.webView.show(true);
      return;
    }
    // 首次打开：聚焦视图会触发 resolveWebviewView；前端就绪前发出的消息进入队列，就绪后按顺序补发
    await vscode.commands.executeCommand('vscode-chatgpt-plugin.view.focus');
  }

  private async offerContinuation(previousAnswer: string): Promise<void> {
    const service = this.openaiService;
    const more = i18n.t('chatgpt.pageMessage.dontComplete.choose');
    const choice = await vscode.window.showInformationMessage(
      i18n.t('chatgpt.pageMessage.dontComplete.message'),
      more,
    );
    if (choice === more && this.openaiService === service) {
      this.sendApiRequest(i18n.t('chatgpt.pageMessage.dontComplete.prompt'), { previousAnswer });
    }
  }

  public async sendApiRequest(prompt: string, option: RequestOptions = {}): Promise<void> {
    if (this.activeRequest) {
      return;
    }
    if (!configManager.apiKey) {
      return this.handleMissingApiKey();
    }

    const id = randomUUID();
    const service = this.openaiService;
    this.activeRequest = new AbortController();
    const { signal } = this.activeRequest;
    const sendAnswer = (value: string, done = false) => {
      if (service === this.openaiService) {
        this.sendMessageToWebview({
          type: 'add-answer',
          value,
          id,
          done,
          autoScroll: configManager.autoScroll,
        });
      }
    };

    try {
      await this.showWebview();
      if (signal.aborted) {
        return;
      }
      this.currentConversationId ||= randomUUID();
      this.sendMessageToWebview({ type: 'show-in-progress', inProgress: true });
      this.sendMessageToWebview({
        type: 'add-question',
        value: prompt,
        autoScroll: configManager.autoScroll,
      });
      const question = buildQuestion(prompt, option.code, option.language, option.fileName);
      let response = await service.sendMessage(question, {
        abortSignal: signal,
        onProgress: sendAnswer,
      });
      if (service !== this.openaiService) {
        return;
      }
      if (!signal.aborted) {
        response = (option.previousAnswer || '') + response;
        if (hasUnclosedCodeFence(response)) {
          response += ' \r\n ```\r\n';
          void this.offerContinuation(response);
        }
      }
      sendAnswer(response, true);
      await this.saveCurrentConversation();
      if (!signal.aborted && configManager.settings.get<boolean>('response.subscribeToResponse')) {
        vscode.window
          .showInformationMessage(
            i18n.t('chatgpt.pageMessage.subscribeToResponse.message'),
            i18n.t('chatgpt.pageMessage.subscribeToResponse.choose'),
          )
          .then(() => vscode.commands.executeCommand('vscode-chatgpt-plugin.view.focus'));
      }
    } catch (error) {
      if (!signal.aborted) {
        const detail = typeof error === 'object' && error !== null ? error : undefined;
        const status =
          (detail && 'status' in detail && detail.status) ||
          (detail && 'statusCode' in detail && detail.statusCode) ||
          'Error';
        const message =
          detail && 'message' in detail && typeof detail.message === 'string' && detail.message
            ? detail.message
            : String(error);
        this.sendMessageToWebview({
          type: 'add-error',
          value: `[${status}] ${message}`,
          autoScroll: configManager.autoScroll,
        });
      }
    } finally {
      this.activeRequest = undefined;
      this.sendMessageToWebview({ type: 'show-in-progress', inProgress: false });
    }
  }

  /** 前端脚本加载完成：先按顺序补发排队的消息，再推送当前状态（保证最新状态最后到达） */
  private handleWebviewReady(): void {
    this.webviewReady = true;
    for (const message of this.pendingMessages.drain()) {
      this.webView?.webview.postMessage(message);
    }
    this.sendModelInfo();
    this.sendHistoryList();
  }

  /** 同步面板底部显示的模型名称，以及 Token 进度条按哪个上下文窗口估算 */
  public sendModelInfo(): void {
    const model = configManager.model || DEFAULT_MODEL;
    this.sendMessageToWebview(
      { type: 'set-chatgpt-config', value: { model, contextWindow: getContextWindow(model) } },
      true,
    );
  }

  /** 发送历史列表到前端 */
  private sendHistoryList(): void {
    const all = this.conversationStore.getAll();
    const history = all.map((c) => ({
      id: c.id,
      title: c.title,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }));
    this.sendMessageToWebview({ type: 'load-history', history }, true);
  }

  /** 已保存的历史对话数量（设置页显示） */
  public getHistoryCount(): number {
    return this.conversationStore.getAll().length;
  }

  /** 清空全部历史（设置页调用）。当前对话一并清掉，避免下一次提问把它重新存回历史 */
  public async clearAllHistory(): Promise<void> {
    this.resetConversation();
    await this.conversationStore.clearAll();
    this.sendMessageToWebview({ type: 'clear-conversation' }, true);
    this.sendHistoryList();
  }

  /** 加载指定历史对话 */
  private async loadConversation(id: string): Promise<void> {
    const conversation = this.conversationStore.getById(id);
    if (!conversation) {
      return;
    }

    // 查看历史不需要 API Key，发送新消息时才检查
    this.resetConversation(conversation);

    // 告诉前端渲染这些消息
    this.sendMessageToWebview({
      type: 'load-conversation',
      conversationId: id,
      messages: conversation.messages,
    });

    // 打开也算一次使用：移到历史列表最前。放在 load-conversation 之后发送，
    // 前端已更新当前对话 id，刷新后的列表能正确高亮它
    await this.conversationStore.touch(id);
    this.sendHistoryList();
  }

  /** 删除指定历史对话 */
  private async deleteConversation(id: string): Promise<void> {
    await this.conversationStore.delete(id);
    // 如果删除的是当前对话，清空显示
    if (id === this.currentConversationId) {
      this.resetConversation();
      this.sendMessageToWebview({ type: 'clear-conversation' });
    }
    this.sendHistoryList();
  }

  /** 保存当前对话到历史 */
  private async saveCurrentConversation(): Promise<void> {
    const messages = this.openaiService.getConversationMessages();
    if (messages.length === 0) {
      return;
    }

    // 获取已有对话以保留标题
    const existing = this.conversationStore.getById(this.currentConversationId);

    await this.conversationStore.save({
      id: this.currentConversationId,
      title: existing?.title || '',
      createdAt: existing?.createdAt || Date.now(),
      messages,
    });
    this.sendHistoryList();
  }

  /**
   * 向前端发送消息。前端尚未就绪（首次打开、重新加载）时先放入队列，收到 webview-ready 后按顺序补发。
   * @param ignoreMessageIfNullWebView 视图从未打开时直接丢弃（用于清空界面等无需补发的消息）
   */
  public sendMessageToWebview(
    webviewMessage: WebviewMessage,
    ignoreMessageIfNullWebView?: boolean,
  ): void {
    if (this.webView && this.webviewReady) {
      this.webView.webview.postMessage(webviewMessage);
    } else if (this.webView || !ignoreMessageIfNullWebView) {
      this.pendingMessages.push(webviewMessage);
    }
  }

  private getWebviewHtml(webview: vscode.Webview): string {
    const media = vscode.Uri.joinPath(this.context.extensionUri, 'media');
    const html = fs.readFileSync(
      path.join(this.context.extensionPath, 'media', 'web-view.html'),
      'utf8',
    );
    const nonce = getNonce();
    return html
      .replace('__CSP__', buildCsp(webview.cspSource, nonce))
      .replace('__NONCE__', nonce)
      .replace(
        /(href|src)="\.\/([^"]+)"/g,
        (_, attr, file) => `${attr}="${webview.asWebviewUri(vscode.Uri.joinPath(media, file))}"`,
      )
      .replace(/\{\{([\w.]+)\}\}/g, (_, key) => i18n.t(key));
  }
}
