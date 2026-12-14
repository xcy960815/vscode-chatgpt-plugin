window.onload = function () {
  const vscode = acquireVsCodeApi();

  // marked 5+ 移除了内置的 highlight 选项，代码高亮改由 marked-highlight 插件完成
  marked.use(
    markedHighlight({
      langPrefix: 'hljs language-',
      highlight(code, lang) {
        // 标注了已知语言时按该语言高亮，否则自动识别
        return lang && hljs.getLanguage(lang)
          ? hljs.highlight(code, { language: lang }).value
          : hljs.highlightAuto(code).value;
      },
    }),
  );
  marked.setOptions({ gfm: true, breaks: true, pedantic: false });

  // 模型输出不可信：所有 Markdown 渲染结果必须先经过 DOMPurify 过滤，再写入 innerHTML
  const renderMarkdown = (markdown) => DOMPurify.sanitize(marked.parse(markdown || ''));

  // DOM 元素引用
  const dom = {
    questionInput: document.getElementById('question-input'),
    answerList: document.getElementById('answer-list'),
    inProgress: document.getElementById('in-progress'),
    introduction: document.getElementById('introduction'),
    chatButtonWrapper: document.getElementById('chat-button-wrapper'),
    questionInputButtons: document.getElementById('question-input-buttons'),
    modelName: document.getElementById('model-name'),
    stopGeneratingButton: document.getElementById('stop-generating-button'),
    historyPanel: document.getElementById('history-panel'),
    historyList: document.getElementById('history-list'),
    historyCount: document.getElementById('history-count'),
    attachedFiles: document.getElementById('attached-files'),
    tokenBar: document.getElementById('token-bar'),
    tokenBarLabel: document.getElementById('token-bar-label'),
  };

  // 附加文件状态
  let attachedFile = null; // { filename, language, content }

  // HTML 转义
  const escapeHtml = (unsafe) => {
    if (!unsafe) return '';
    return unsafe
      .toString()
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  };

  // 模板渲染函数
  const getTemplate = (id) => {
    const template = document.getElementById(id);
    return template ? template.innerHTML : '';
  };

  // 发送问题
  const handleSendQuestion = () => {
    const text = dom.questionInput.value.trim();
    if (!text) return;
    dom.historyPanel.classList.add('hidden');
    currentHistoryId = '';
    const message = { type: 'add-question', value: text };
    if (attachedFile) {
      message.attachedContent = attachedFile.content;
      message.attachedLanguage = attachedFile.language;
    }
    vscode.postMessage(message);
    dom.questionInput.value = '';
    resizeInput();
    removeAttachedFile();
  };

  // UI 状态切换：生成中
  const handleShowInProgress = ({ inProgress }) => {
    dom.stopGeneratingButton.classList.toggle('hidden', !inProgress);
    dom.inProgress.classList.toggle('hidden', !inProgress);
    dom.questionInputButtons.classList.toggle('hidden', inProgress);
    dom.questionInput.disabled = inProgress;
    if (!inProgress) dom.questionInput.focus();
  };

  // 添加用户提问
  const handleAddQuestion = ({ value, autoScroll }, editable = true) => {
    dom.answerList.classList.remove('hidden');
    dom.introduction?.classList?.add('hidden');

    const msgContainer = document.createElement('div');
    msgContainer.className = 'msg-container msg-user question-element';
    msgContainer.innerHTML = `
      <div class="msg-header">
        ${getTemplate('tpl-user-icon')}
        You
      </div>
      ${editable ? `<no-export class="edit-actions">
        <button data-action="edit-question" class="edit-btn" title="Edit">
          ${getTemplate('tpl-edit-icon')}
        </button>
        <div class="send-cancel-container hidden flex gap-2">
          <button data-action="send-edited" class="edit-btn" title="Send">
            ${getTemplate('tpl-send-icon')} Send
          </button>
          <button data-action="cancel-edit" class="edit-btn" title="Cancel">
            Cancel
          </button>
        </div>
      </no-export>` : ''}
      <div class="msg-content question-content">${escapeHtml(value)}</div>
    `;

    dom.answerList.appendChild(msgContainer);
    scrollToBottom(autoScroll);
  };

  const handleAddAnswer = ({ id, value, done, autoScroll }) => {
    let content = id && document.getElementById(id);
    if (!content) {
      const message = document.createElement('div');
      message.className = 'msg-container msg-ai answer-element';
      message.innerHTML = `
        <div class="msg-header">
          ${getTemplate('tpl-ai-icon')}
          ChatGPT
        </div>
        <div class="msg-content"></div>
      `;
      content = message.querySelector('.msg-content');
      if (id) content.id = id;
      dom.answerList.appendChild(message);
    }

    // 历史消息保持原文，流式回答在显示时临时闭合代码块。
    const needsFence = id && value.split('```').length % 2 === 0;
    const html = renderMarkdown(needsFence ? value + '\n\n```\n\n' : value);
    content.classList.toggle('result-streaming', !done);
    content.innerHTML = html;
    if (done) processCodeBlocks(content);
    if (done || html.endsWith('\n')) scrollToBottom(autoScroll);
  };

  // 添加错误消息
  const handleAddError = (messageOption) => {
    if (dom.introduction && !dom.introduction.classList.contains('hidden')) {
      dom.introduction.classList.add('hidden');
      dom.answerList.classList.remove('hidden');
    }

    const msgContainer = document.createElement('div');
    msgContainer.className = 'msg-container msg-error error-element-ext';
    msgContainer.innerHTML = `
      <div class="msg-header">
        ${getTemplate('tpl-error-icon')}
        Error
      </div>
      <div class="msg-content">${renderMarkdown(messageOption.value)}</div>
    `;

    dom.answerList.appendChild(msgContainer);
    scrollToBottom(messageOption.autoScroll);
  };

  // 处理代码块，添加操作按钮
  const processCodeBlocks = (container) => {
    container.querySelectorAll('pre').forEach((pre) => {
      // 避免重复添加
      if (pre.parentNode.classList.contains('code-wrapper')) return;

      const codeElem = pre.querySelector('code');
      const langMatch = codeElem ? codeElem.className.match(/language-(\w+)/) : null;
      const lang = langMatch ? langMatch[1] : 'code';

      const wrapper = document.createElement('div');
      wrapper.className = 'code-wrapper';
      pre.parentNode.insertBefore(wrapper, pre);

      const header = document.createElement('no-export');
      header.className = 'code-header';
      header.innerHTML = `
        <span class="code-lang">${lang}</span>
        <div class="code-actions">
          <button data-action="copy-code" title="Copy code">${getTemplate('tpl-copy-icon')} Copy</button>
          <button data-action="insert-code" title="Insert into editor">${getTemplate('tpl-insert-icon')} Insert</button>
          <button data-action="new-tab-code" title="Open in new tab">${getTemplate('tpl-new-tab-icon')} New Tab</button>
          <button data-action="apply-code" title="Compare with current file">${getTemplate('tpl-apply-icon')} Apply</button>
        </div>
      `;

      wrapper.appendChild(header);
      wrapper.appendChild(pre);
    });
  };

  const scrollToBottom = (autoScroll) => {
    if (autoScroll) {
      dom.answerList.lastElementChild?.scrollIntoView({
        behavior: 'smooth',
        block: 'end',
      });
    }
  };

  const handleClearConversation = () => {
    dom.answerList.innerHTML = '';
    dom.answerList.classList.add('hidden');
    dom.introduction?.classList?.remove('hidden');
    dom.historyPanel.classList.add('hidden');
    currentHistoryId = '';
    vscode.postMessage({ type: 'clear-conversation' });
  };

  const handleExportConversation = () => {
    const turndownService = new TurndownService({ codeBlockStyle: 'fenced' });
    turndownService.remove('no-export');
    const markdownContent = turndownService.turndown(dom.answerList);
    vscode.postMessage({
      type: 'open-newtab',
      value: markdownContent,
      language: 'markdown',
    });
  };

  // --- 历史对话管理 ---
  let currentHistoryId = '';

  const handleLoadHistory = (messageOption) => {
    const history = messageOption.history || [];
    dom.historyCount.textContent = history.length > 0 ? `(${history.length})` : '';

    if (history.length === 0) {
      dom.historyList.innerHTML = `<div class="history-empty">${dom.historyList.dataset.emptyText || 'No history'}</div>`;
    } else {
      dom.historyList.innerHTML = history.map(item => {
        // 显示最近活动时间，与列表排序一致；旧数据退回到创建时间
        const date = new Date(item.updatedAt || item.createdAt);
        const timeStr = `${date.getMonth() + 1}/${date.getDate()} ${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`;
        const activeClass = item.id === currentHistoryId ? ' active' : '';
        return `
          <div class="history-item${activeClass}" data-conversation-id="${escapeHtml(item.id)}">
            <span class="history-item-title">${escapeHtml(item.title)}</span>
            <span class="history-item-time">${timeStr}</span>
            <button data-action="delete-history" data-id="${escapeHtml(item.id)}" class="history-item-delete" title="Delete">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>
        `;
      }).join('');
    }
  };

  const handleLoadConversation = (messageOption) => {
    const messages = messageOption.messages || [];
    currentHistoryId = messageOption.conversationId || '';

    // 清空当前显示
    dom.answerList.innerHTML = '';
    dom.answerList.classList.remove('hidden');
    dom.introduction?.classList?.add('hidden');
    dom.historyPanel.classList.add('hidden');

    // 渲染历史消息
    messages.forEach(msg => {
      if (msg.role === 'user') {
        handleAddQuestion({ value: msg.content }, false);
      } else if (msg.role === 'assistant') {
        handleAddAnswer({ value: msg.content, done: true });
      }
    });
  };

  const toggleHistoryPanel = () => {
    if (!dom.historyPanel.classList.toggle('hidden')) {
      vscode.postMessage({ type: 'load-history' });
    }
  };

  // --- 附加文件处理 ---
  const handleAttachment = ({ type, filename, language, content, truncated }) => {
    if (!filename) return;
    const isSelection = type === 'selection-data';
    attachedFile = { filename, language, content };
    if (isSelection) dom.questionInput.focus();
    dom.attachedFiles.classList.remove('hidden');

    const chip = document.createElement('span');
    chip.className = 'file-chip';
    const truncBadge = truncated
      ? '<span class="file-chip-truncated" title="File was truncated (too large)">⚠ truncated</span>'
      : '';
    const selBadge = isSelection
      ? '<span class="file-chip-selection" title="Selected code">Selected</span>'
      : '';
    chip.innerHTML = `
      <span class="file-chip-icon">📎</span>
      <span class="file-chip-name" title="${escapeHtml(filename)}">${escapeHtml(filename)}</span>
      <span class="file-chip-lang">(${escapeHtml(language)})</span>
      ${selBadge}
      ${truncBadge}
      <button data-action="remove-attached-file" class="file-chip-remove" title="Remove">&times;</button>
    `;
    dom.attachedFiles.replaceChildren(chip);
  };

  const removeAttachedFile = () => {
    attachedFile = null;
    dom.attachedFiles.innerHTML = '';
    dom.attachedFiles.classList.add('hidden');
  };

  // --- Token 估算进度条 ---
  // 当前模型的上下文窗口，由扩展端随模型信息推送；收到之前按 128K 估算
  let maxContextTokens = 128000;
  const updateTokenBar = () => {
    const text = dom.questionInput.value;
    // 用户当前输入 + 附加文件（用于决定是否显示标签）
    const userChars = text.length + (attachedFile ? attachedFile.content.length + attachedFile.language.length + 10 : 0);

    // 历史对话也占 context window
    let historyChars = 0;
    const historyMsgs = dom.answerList.querySelectorAll('.msg-content');
    historyMsgs.forEach((el) => {
      historyChars += (el.textContent || '').length;
    });

    const totalChars = userChars + historyChars;
    const estimatedTokens = Math.ceil(totalChars / 4);
    const pct = Math.min((estimatedTokens / maxContextTokens) * 100, 100);

    // 进度条始终反映总 context 占用
    dom.tokenBar.style.width = pct > 0 ? `${Math.max(pct, 0.5)}%` : '0%';
    dom.tokenBar.classList.toggle('token-bar-warning', pct >= 80);

    // 标签只在用户有实际输入或附加文件时显示
    if (userChars > 0) {
      dom.tokenBarLabel.textContent = `~${estimatedTokens.toLocaleString()} tokens`;
    }
    dom.tokenBarLabel.classList.toggle('hidden', !userChars);
  };

  const setEditing = (target, editing) => {
    const container = target.closest('.question-element');
    const content = container.querySelector('.question-content');
    const actions = container.querySelector('.send-cancel-container');
    content.setAttribute('contenteditable', String(editing));
    container.querySelector('[data-action="edit-question"]').classList.toggle('hidden', editing);
    actions.classList.toggle('hidden', !editing);
    actions.classList.toggle('flex', editing);
    if (editing) content.focus();
    return content;
  };

  const codeText = (target) => target.closest('.code-wrapper').querySelector('pre code').textContent;
  const sendCode = (type) => (target) => vscode.postMessage({ type, value: codeText(target) });

  // 扩展发来的消息和界面操作共用同一组处理函数。
  const messages = {
    'show-in-progress': handleShowInProgress,
    'add-question': handleAddQuestion,
    'add-answer': handleAddAnswer,
    'add-error': handleAddError,
    'clear-conversation': handleClearConversation,
    'export-conversation': handleExportConversation,
    'load-history': handleLoadHistory,
    'load-conversation': handleLoadConversation,
    'current-file-data': handleAttachment,
    'selection-data': handleAttachment,
    'set-chatgpt-config': ({ value }) => {
      if (value.model) dom.modelName.textContent = value.model;
      if (value.contextWindow) {
        maxContextTokens = value.contextWindow;
        updateTokenBar();
      }
    },
  };
  window.addEventListener('message', ({ data }) => {
    if (Object.hasOwn(messages, data.type)) messages[data.type](data);
  });

  const ACTION_HANDLERS = {
    'send-question': handleSendQuestion,
    'attach-current-file': () => vscode.postMessage({ type: 'get-current-file' }),
    'remove-attached-file': () => {
      removeAttachedFile();
      updateTokenBar();
    },
    'toggle-more': () => dom.chatButtonWrapper?.classList.toggle('hidden'),
    'clear-conversation': handleClearConversation,
    'export-conversation': handleExportConversation,
    'stop-generating': () => vscode.postMessage({ type: 'stop-generating' }),
    'toggle-history': toggleHistoryPanel,
    'delete-history': (target) => {
      const id = target.getAttribute('data-id');
      if (id) {
        vscode.postMessage({ type: 'delete-conversation', value: id });
      }
    },

    // 消息内操作
    'edit-question': (target) => setEditing(target, true),
    'cancel-edit': (target) => setEditing(target, false),
    'send-edited': (target) => {
      const text = setEditing(target, false).textContent.trim();
      if (text) vscode.postMessage({ type: 'add-question', value: text });
    },

    // 代码块操作
    'copy-code': (target) => {
      navigator.clipboard.writeText(codeText(target)).then(() => {
        const originalHtml = target.innerHTML;
        target.innerHTML = `${getTemplate('tpl-copied-icon')} Copied`;
        setTimeout(() => {
          target.innerHTML = originalHtml;
        }, 1500);
      });
    },
    'insert-code': sendCode('insert-code'),
    'new-tab-code': sendCode('open-newtab'),
    'apply-code': sendCode('apply-code'),
  };

  // 全局点击事件委托
  document.addEventListener('click', (e) => {
    // 处理 a 标签
    if (e.target.tagName.toLowerCase() === 'a' && e.target.getAttribute('href') === '#') {
      e.preventDefault();
    }

    const actionElement = e.target.closest('[data-action]');
    if (actionElement) {
      e.preventDefault();
      const { action } = actionElement.dataset;
      if (Object.hasOwn(ACTION_HANDLERS, action)) {
        ACTION_HANDLERS[action](actionElement);
      }
    }

    // 点击历史项加载对话
    const historyItem = e.target.closest('.history-item');
    if (historyItem && !e.target.closest('[data-action="delete-history"]')) {
      const id = historyItem.getAttribute('data-conversation-id');
      if (id) {
        vscode.postMessage({ type: 'load-conversation', value: id });
      }
    }

    // 点击其他区域关闭更多菜单
    if (!e.target.closest('#chat-button-wrapper') && !e.target.closest('[data-action="toggle-more"]')) {
      dom.chatButtonWrapper?.classList.add('hidden');
    }
  });

  // 输入框事件
  dom.questionInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      handleSendQuestion();
    }
  });

  // 同步输入框高度和 Token 进度条
  const resizeInput = () => {
    dom.questionInput.parentNode.dataset.replicatedValue = dom.questionInput.value;
  };
  dom.questionInput.addEventListener('input', resizeInput);
  dom.questionInput.addEventListener('blur', resizeInput);
  dom.questionInput.addEventListener('input', updateTokenBar);

  // 通知扩展端：消息监听已注册。扩展端在此之前发送的消息会排队，收到后按顺序补发
  vscode.postMessage({ type: 'webview-ready' });
};
