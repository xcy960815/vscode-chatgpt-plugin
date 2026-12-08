import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { alignIndentation, indentWidth, IndentStyle } from './code-indent';
import { OpenAIService } from './openai-service';
import { configManager } from './config';
import { ConversationStore } from './conversation-store';
import { mergeAiIntoDocument } from './code-merge';
import { DiffApplyManager } from './diff-apply';
import { i18n } from './i18n';
import { DEFAULT_MODEL, getContextWindow } from './models';
import { PendingMessageQueue } from './pending-message-queue';
import { buildCsp } from './webview-security';
import { buildQuestion, hasUnclosedCodeFence } from './prompt-builder';
// import { OnDidReceiveMessageOptions, SendApiRequestOption, WebviewMessageOptions } from './types';

export default class ChatgptViewProvider implements vscode.WebviewViewProvider {
  private webView?: vscode.WebviewView;
  private openaiService?: OpenAIService;
  private questionCount: number = 0;
  private inProgress: boolean = false;
  private abortController?: AbortController;
  private currentConversationId: string = '';
  private currentMessageId: string = '';
  private response: string = '';
  /** 前端脚本已加载并注册消息监听（收到 webview-ready）后才直接发送消息 */
  private webviewReady = false;
  /** 前端就绪前发出的消息，就绪后按顺序补发 */
  private pendingMessages = new PendingMessageQueue<WebviewMessageOptions>();
  private conversationStore: ConversationStore;

  constructor(private context: vscode.ExtensionContext, private diffManager: DiffApplyManager) {
    this.conversationStore = new ConversationStore(context);
    this.initConfig();
  }

  private webviewViewOnDidReceiveMessage(webviewView: vscode.WebviewView): void {
    webviewView.webview.onDidReceiveMessage(async (data: OnDidReceiveMessageOptions) => {
      switch (data.type) {
        case 'add-question':
          const question = data.value || '';
          // 如果前端附带了附加文件内容，使用 option.code 传递给 sendApiRequest
          // 这样既能通过 buildQuestion 拼接到发送给 API 的数据中，又不会在用户的气泡里显示一大坨代码
          if (data.attachedContent) {
            this.sendApiRequest(question, {
              command: 'freeText',
              code: data.attachedContent,
              language: data.attachedLanguage || '',
            });
          } else {
            this.sendApiRequest(question, { command: 'freeText' });
          }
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
          this.openaiService?.clearSession();
          this.currentConversationId = '';
          break;
        case 'open-settings':
          vscode.commands.executeCommand('vscode-chatgpt.openSettings');
          break;
        case 'update-key':
          this.showUpdateApiKeyInput();
          break;
        case 'open-prompt-settings':
          vscode.commands.executeCommand('vscode-chatgpt.openSettings', 'contextMenu');
          break;
        case 'stop-generating':
          this.stopGenerating();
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
          await this.handleApplyCode(data);
          break;
        default:
          break;
      }
    });
  }

  public resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken,
  ) {
    this.webView = webviewView;
    this.webviewReady = false;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.context.extensionUri],
    };
    webviewView.webview.html = this.getWebviewHtml(webviewView.webview);
    this.webviewViewOnDidReceiveMessage(webviewView);
    webviewView.onDidDispose(() => {
      if (this.webView === webviewView) {
        this.webView = undefined;
        this.webviewReady = false;
        this.pendingMessages.clear();
      }
    });
    // 模型名称、历史列表等初始状态在前端发来 webview-ready 后推送（见 handleWebviewReady）
  }

  private stopGenerating(): void {
    this.abortController?.abort?.();
    this.inProgress = false;
    this.sendMessageToWebview({ type: 'show-in-progress', inProgress: this.inProgress });
    this.sendMessageToWebview({
      type: 'add-answer',
      value: this.response,
      done: true,
      id: this.currentMessageId,
      autoScroll: configManager.autoScroll,
    });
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
  private async handleApplyCode(data: OnDidReceiveMessageOptions): Promise<void> {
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

    const aiCode = data.value || '';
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

  /** 将选中代码作为附件发送到 Webview（Ask with Selection） */
  public attachSelection(
    content: string,
    language: string,
    fileName: string,
    isSelection: boolean,
  ): void {
    this.sendMessageToWebview({
      type: 'selection-data',
      filename: fileName,
      language,
      content,
      isSelection,
    });
  }

  public clearSession(): void {
    this.stopGenerating();
    this.openaiService?.clearSession();
    this.openaiService = undefined;
    this.conversationStore.clearAll();
    // 同时清理前端聊天显示（旧消息不再残留）
    this.sendMessageToWebview({ type: 'clear-conversation' }, true);
    this.sendMessageToWebview({ type: 'load-history', history: [] }, true);
  }

  /**
   * 确保 API Key 存在且 OpenAIService 已创建。
   * 注意：配置变化时不再重建 service —— 模型/参数每次请求实时读取，
   * apiKey / apiBaseUrl / organization 的变化由 OpenAIService 内部检测并重建客户端，
   * 从而保留当前对话上下文，避免保存时覆盖历史记录。
   */
  public async initConfig(): Promise<boolean> {
    const hasApiKey = await this.checkAPIExistence();
    if (!hasApiKey) {
      return false;
    }
    if (!this.openaiService) {
      this.openaiService = new OpenAIService();
    }
    return true;
  }

  private async checkAPIExistence(): Promise<boolean> {
    if (!configManager.apiKey) {
      return await this.promptApiKey();
    } else {
      return true;
    }
  }

  private async promptApiKey(): Promise<boolean> {
    const noApiKeyMessage = i18n.t('chatgpt.pageMessage.noApiKey.message');
    const noApiKeyChoose1 = i18n.t('chatgpt.pageMessage.noApiKey.choose1');
    const noApiKeyChoose2 = i18n.t('chatgpt.pageMessage.noApiKey.choose2');
    const choice = await vscode.window.showErrorMessage(
      noApiKeyMessage,
      noApiKeyChoose1,
      noApiKeyChoose2,
    );
    if (choice === noApiKeyChoose1) {
      const apiKeyValue = await this.showNoApiKeyInput();
      if (apiKeyValue?.trim()) {
        await configManager.setApiKey(apiKeyValue.trim());
        return true;
      } else {
        return false;
      }
    } else if (choice === noApiKeyChoose2) {
      vscode.commands.executeCommand('vscode-chatgpt.openSettings', 'account');
      return false;
    } else {
      return false;
    }
  }

  private async showNoApiKeyInput(apikey?: string): Promise<string> {
    const noApiKeyInputTitle = i18n.t('chatgpt.pageMessage.noApiKey.inputBox.title');
    const noApiKeyInputPrompt = i18n.t('chatgpt.pageMessage.noApiKey.inputBox.prompt');
    const noApiKeyInputPlaceHolder = i18n.t('chatgpt.pageMessage.noApiKey.inputBox.placeholder');
    apikey = apikey || '';
    const newApiKey = await vscode.window.showInputBox({
      title: noApiKeyInputTitle,
      prompt: noApiKeyInputPrompt,
      ignoreFocusOut: true,
      password: true,
      value: apikey,
      placeHolder: noApiKeyInputPlaceHolder,
    });
    return newApiKey || '';
  }

  private async showUpdateApiKeyInput(): Promise<void> {
    const updateApiKeyInputTitle = i18n.t('chatgpt.pageMessage.updateApiKey.inputBox.title');
    const updateApiKeyInputPrompt = i18n.t('chatgpt.pageMessage.updateApiKey.inputBox.prompt');
    const updateApiKeyInputPlaceHolder = i18n.t(
      'chatgpt.pageMessage.updateApiKey.inputBox.placeholder',
    );
    const newApiKey = await vscode.window.showInputBox({
      title: updateApiKeyInputTitle,
      prompt: updateApiKeyInputPrompt,
      ignoreFocusOut: true,
      password: true,
      value: configManager.apiKey,
      placeHolder: updateApiKeyInputPlaceHolder,
    });
    if (newApiKey?.trim()) {
      await configManager.setApiKey(newApiKey.trim());
    }
  }

  public async showWebview(): Promise<void> {
    if (this.webView) {
      this.webView.show?.(true);
      return;
    }
    // 首次打开：聚焦视图会触发 resolveWebviewView；前端就绪前发出的消息进入队列，就绪后按顺序补发
    await vscode.commands.executeCommand('vscode-chatgpt-plugin.view.focus');
  }

  private createAbortController(): void {
    this.abortController = new AbortController();
  }

  private processPreviousAnswer(option: SendApiRequestOption): void {
    if (!!option.previousAnswer) {
      this.response = option.previousAnswer + this.response;
    }
  }

  private async checkForContinuation(option: SendApiRequestOption): Promise<void> {
    const hasContinuation = hasUnclosedCodeFence(this.response);
    if (hasContinuation) {
      this.response = this.response + ' \r\n ```\r\n';
      const dontCompleteMessage = i18n.t('chatgpt.pageMessage.dontComplete.message');
      const dontCompleteChoose = i18n.t('chatgpt.pageMessage.dontComplete.choose');
      const choice = await vscode.window.showInformationMessage(
        dontCompleteMessage,
        dontCompleteChoose,
      );
      if (choice === dontCompleteChoose) {
        const prompt = i18n.t('chatgpt.pageMessage.dontComplete.prompt');
        this.sendApiRequest(prompt, {
          command: option.command,
          code: undefined,
          previousAnswer: this.response,
        });
      }
    }
  }

  private async subscribeResponseDialog(): Promise<void> {
    if (configManager.subscribeToResponse) {
      const subscribeToResponseMessage = i18n.t('chatgpt.pageMessage.subscribeToResponse.message');
      const subscribeToResponseChoose = i18n.t('chatgpt.pageMessage.subscribeToResponse.choose');

      vscode.window
        .showInformationMessage(subscribeToResponseMessage, subscribeToResponseChoose)
        .then(async () => {
          await vscode.commands.executeCommand('vscode-chatgpt-plugin.view.focus');
        });
    }
  }

  public async sendApiRequest(prompt: string, option: SendApiRequestOption): Promise<void> {
    if (this.inProgress) {
      return;
    }
    this.questionCount++;
    this.currentMessageId = this.getRandomId();

    if (!(await this.initConfig())) {
      return;
    }
    this.response = '';

    const question = buildQuestion(prompt, option.code, option.language, option.fileName);
    await this.showWebview();
    this.inProgress = true;
    this.createAbortController();
    // 记录本次请求自己的 controller，用来判断异常是否由“停止生成”引起
    const abortController = this.abortController;
    this.sendMessageToWebview({
      type: 'show-in-progress',
      inProgress: this.inProgress,
      showStopButton: true,
    });
    // 如果是新对话，分配一个对话 ID；否则沿用当前对话 ID
    if (!this.currentConversationId) {
      this.currentConversationId = this.getRandomId();
    }
    this.sendMessageToWebview({
      type: 'add-question',
      value: prompt,
      code: option.code,
      autoScroll: configManager.autoScroll,
    });

    try {
      if (this.openaiService) {
        this.response = await this.openaiService.sendMessage(question, {
          systemMessage: configManager.systemMessage,
          abortSignal: this.abortController?.signal,
          onProgress: (text) => {
            this.response = text;
            this.sendMessageToWebview({
              type: 'add-answer',
              value: this.response,
              id: this.currentMessageId,
              autoScroll: configManager.autoScroll,
            });
          },
        });
      }
      await this.processPreviousAnswer(option);
      this.checkForContinuation(option);
      this.sendMessageToWebview({
        type: 'add-answer',
        value: this.response,
        done: true,
        id: this.currentMessageId,
        autoScroll: configManager.autoScroll,
      });
      // 保存对话到历史
      await this.saveCurrentConversation();
      this.sendHistoryList();
      await this.subscribeResponseDialog();
    } catch (error: any) {
      // 用户点击“停止生成”：stopGenerating 已渲染部分回答，这里只保存记录，不显示错误气泡
      if (abortController?.signal.aborted) {
        await this.saveCurrentConversation();
        this.sendHistoryList();
        return;
      }
      const statusCode = error?.status || error?.statusCode || 'Error';
      const msg = error?.message || String(error);
      this.sendMessageToWebview({
        type: 'add-error',
        value: `[${statusCode}] ${msg}`,
        autoScroll: configManager.autoScroll,
      });
      return;
    } finally {
      this.inProgress = false;
      this.sendMessageToWebview({ type: 'show-in-progress', inProgress: this.inProgress });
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
    this.sendMessageToWebview({ type: 'load-history', history });
  }

  /** 已保存的历史对话数量（设置页显示） */
  public getHistoryCount(): number {
    return this.conversationStore.getAll().length;
  }

  /** 清空全部历史（设置页调用）。当前对话一并清掉，避免下一次提问把它重新存回历史 */
  public async clearAllHistory(): Promise<void> {
    if (this.inProgress) {
      this.stopGenerating();
    }
    // 先清空当前对话 id，再清空存储：被中断的请求随后保存时会因为没有对话 id 而跳过
    this.currentConversationId = '';
    this.openaiService?.clearSession();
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

    // 重建 OpenAI service 并加载上下文
    if (!(await this.initConfig())) {
      return;
    }
    this.openaiService?.clearSession();
    this.openaiService?.loadConversation(conversation.messages, configManager.systemMessage);
    this.currentConversationId = id;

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
      this.openaiService?.clearSession();
      this.currentConversationId = '';
      this.sendMessageToWebview({ type: 'clear-conversation' });
    }
    this.sendHistoryList();
  }

  /** 保存当前对话到历史 */
  private async saveCurrentConversation(): Promise<void> {
    if (!this.openaiService || !this.currentConversationId) {
      return;
    }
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
  }

  /**
   * 向前端发送消息。前端尚未就绪（首次打开、重新加载）时先放入队列，收到 webview-ready 后按顺序补发。
   * @param ignoreMessageIfNullWebView 视图从未打开时直接丢弃（用于清空界面等无需补发的消息）
   */
  public sendMessageToWebview(
    webviewMessage: WebviewMessageOptions,
    ignoreMessageIfNullWebView?: boolean,
  ): void {
    if (this.webView && this.webviewReady) {
      this.webView.webview.postMessage(webviewMessage);
    } else if (this.webView || !ignoreMessageIfNullWebView) {
      this.pendingMessages.push(webviewMessage);
    }
  }

  private getWebviewHtml(webview?: vscode.Webview): string {
    const reg = /\{{([\w.]+)}}/g;
    const webviewHtmlPath = path.join(this.context.extensionPath, 'media', 'web-view.html');
    const webViewScriptPatch = path.join(this.context.extensionPath, 'media', 'web-view.js');
    let html = fs.readFileSync(webviewHtmlPath, 'utf-8');
    let script = fs.readFileSync(webViewScriptPatch, 'utf-8');
    const nonce = this.getRandomId();
    const cspSource = webview?.cspSource ?? '';

    const documentPath = path.dirname(webviewHtmlPath);
    html = html.replace(/(<link.+?href="|<script.+?src="|<img.+?src=")(.+?)"/g, (_m, $1, $2) => {
      return `${$1}${webview?.asWebviewUri(vscode.Uri.file(path.resolve(documentPath, $2)))}"`;
    });
    html = html.replace(reg, (_match, matchedValue) => {
      return i18n.t(matchedValue);
    });
    script = script.replace(reg, (_match, matchedValue) => {
      return i18n.t(matchedValue);
    });
    // 内容安全策略与设置页共用（见 webview-security.ts）
    html = html.replace('__CSP__', buildCsp(cspSource, nonce));
    // 使用函数形式替换，避免脚本中的 `$&`、`$'` 等被当作替换模式
    html = html.replace(
      /<script nonce="nonce">(.*)<\/script>/,
      () => `<script nonce="${nonce}">${script}</script>`,
    );
    return html;
  }

  private getRandomId(): string {
    let text = '';
    const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    for (let i = 0; i < 32; i++) {
      text += possible.charAt(Math.floor(Math.random() * possible.length));
    }
    return text;
  }
}
