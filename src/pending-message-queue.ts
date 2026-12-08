/** 可排队的消息：只依赖 type 和可选的 id */
export interface QueueableMessage {
  type: string;
  id?: string;
}

/** 流式回答会以同一 id 连续推送全文快照，排队时只需保留最新一条 */
const COALESCED_TYPES = new Set(['add-answer']);

/**
 * WebView 就绪前的消息队列：保持发送顺序，合并同一回答的流式快照，超出上限时丢弃最早的消息。
 * 纯逻辑，不依赖 vscode API，便于单元测试。
 */
export class PendingMessageQueue<T extends QueueableMessage> {
  private items: T[] = [];

  constructor(private readonly limit = 100) {}

  public get size(): number {
    return this.items.length;
  }

  public push(message: T): void {
    if (COALESCED_TYPES.has(message.type) && message.id) {
      const index = this.items.findIndex((m) => m.type === message.type && m.id === message.id);
      if (index !== -1) {
        // 原位替换，保持与其他消息（如 add-question）的先后顺序
        this.items[index] = message;
        return;
      }
    }
    this.items.push(message);
    if (this.items.length > this.limit) {
      this.items.splice(0, this.items.length - this.limit);
    }
  }

  /** 取出全部消息并清空队列 */
  public drain(): T[] {
    const items = this.items;
    this.items = [];
    return items;
  }

  public clear(): void {
    this.items = [];
  }
}
