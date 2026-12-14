import type { ChatMessage, Conversation } from '../src/conversation-store';

export type WebviewMessage =
  | { type: 'show-in-progress'; inProgress: boolean }
  | { type: 'add-question' | 'add-error'; value: string; autoScroll: boolean }
  | { type: 'add-answer'; value: string; id: string; autoScroll: boolean; done?: boolean }
  | { type: 'clear-conversation' | 'export-conversation' }
  | { type: 'load-history'; history: Omit<Conversation, 'messages'>[] }
  | { type: 'load-conversation'; conversationId: string; messages: ChatMessage[] }
  | { type: 'set-chatgpt-config'; value: { model: string; contextWindow: number } }
  | {
      type: 'current-file-data' | 'selection-data';
      filename: string;
      language: string;
      content: string;
      truncated?: boolean;
    };

export type IncomingMessage =
  | { type: 'add-question'; value: string; attachedContent?: string; attachedLanguage?: string }
  | { type: 'open-newtab'; value: string; language?: string }
  | {
      type: 'insert-code' | 'apply-code' | 'load-conversation' | 'delete-conversation';
      value: string;
    }
  | {
      type:
        | 'clear-conversation'
        | 'stop-generating'
        | 'load-history'
        | 'get-current-file'
        | 'webview-ready';
    };
