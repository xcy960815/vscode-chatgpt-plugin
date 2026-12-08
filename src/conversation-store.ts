// 只用到类型：编译后不会 require('vscode')，单元测试可以直接使用
import type * as vscode from 'vscode';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  /** 最近一次保存（发送或收到消息）的时间；旧版本保存的数据没有该字段 */
  updatedAt?: number;
  messages: ChatMessage[];
}

/** 最近活动时间：旧数据没有 updatedAt 时退回到创建时间 */
export function lastActiveAt(conversation: Conversation): number {
  return conversation.updatedAt ?? conversation.createdAt;
}

const STORAGE_KEY = 'chatgpt-conversations';
export const MAX_CONVERSATIONS = 20;
const MAX_TITLE_LENGTH = 30;

export class ConversationStore {
  /**
   * @param now 时钟，默认 Date.now；单元测试可注入递增的假时钟，保证排序可预测
   */
  constructor(private context: vscode.ExtensionContext, private now: () => number = Date.now) {}

  /** 获取所有对话历史（按最近活动时间倒序，最近用过的在前） */
  public getAll(): Conversation[] {
    const data = this.context.globalState.get<Conversation[]>(STORAGE_KEY, []);
    return data.sort((a, b) => lastActiveAt(b) - lastActiveAt(a));
  }

  /** 根据 id 获取单个对话 */
  public getById(id: string): Conversation | undefined {
    const all = this.getAll();
    return all.find((c) => c.id === id);
  }

  /** 保存对话（新增或更新），并把它标记为最近使用 */
  public async save(conversation: Conversation): Promise<void> {
    const all = this.getAll();
    conversation.updatedAt = this.now();

    // 生成标题：取第一条用户消息的前 30 个字
    if (!conversation.title && conversation.messages.length > 0) {
      const firstUserMsg = conversation.messages.find((m) => m.role === 'user');
      if (firstUserMsg) {
        conversation.title =
          firstUserMsg.content.length > MAX_TITLE_LENGTH
            ? firstUserMsg.content.substring(0, MAX_TITLE_LENGTH) + '...'
            : firstUserMsg.content;
      }
    }

    // 当前对话移到最前（它刚被使用），其余保持按最近活动时间倒序
    const others = all.filter((c) => c.id !== conversation.id);

    // 超过上限时删除最久没用的对话；当前对话总在最前，不会被删
    const trimmed = [conversation, ...others].slice(0, MAX_CONVERSATIONS);

    await this.context.globalState.update(STORAGE_KEY, trimmed);
  }

  /** 标记对话为最近使用（打开历史对话时调用）：只更新 updatedAt 并移到最前，不修改内容 */
  public async touch(id: string): Promise<void> {
    const all = this.getAll();
    const target = all.find((c) => c.id === id);
    if (!target) {
      return;
    }
    target.updatedAt = this.now();
    // 数量不变，无需按上限裁剪
    const others = all.filter((c) => c.id !== id);
    await this.context.globalState.update(STORAGE_KEY, [target, ...others]);
  }

  /** 删除指定对话 */
  public async delete(id: string): Promise<void> {
    const all = this.getAll();
    const filtered = all.filter((c) => c.id !== id);
    await this.context.globalState.update(STORAGE_KEY, filtered);
  }

  /** 清空所有对话 */
  public async clearAll(): Promise<void> {
    await this.context.globalState.update(STORAGE_KEY, []);
  }
}
