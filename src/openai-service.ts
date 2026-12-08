import OpenAI from 'openai';
import { configManager } from './config';
import { ChatMessage } from './conversation-store';
import { i18n } from './i18n';

export interface SendMessageOptions {
  systemMessage?: string;
  onProgress?: (text: string) => void;
  abortSignal?: AbortSignal;
}

/** 是否为 o 系列推理模型（o1 / o3 / o3-mini / o4-mini ...） */
export function isReasoningModel(model: string): boolean {
  return /^o\d/i.test(model);
}

/**
 * 第一代推理模型 o1-mini / o1-preview：不支持 system 消息，也不支持 reasoning_effort。
 * 已从模型下拉列表中移除，但用户可能在旧配置或 customModel 中仍在使用，这里做兼容。
 */
export function isLegacyReasoningModel(model: string): boolean {
  return /^o1-(mini|preview)/i.test(model);
}

/** 把 system 消息转成 user 消息（仅作用于发送的请求，不修改保存的上下文） */
function toLegacyReasoningMessages(
  messages: OpenAI.Chat.ChatCompletionMessageParam[],
): OpenAI.Chat.ChatCompletionMessageParam[] {
  return messages.map(
    (m): OpenAI.Chat.ChatCompletionMessageParam =>
      m.role === 'system' ? { role: 'user', content: m.content as string } : m,
  );
}

export class OpenAIService {
  private client?: OpenAI;
  private clientSignature = '';
  private messages: OpenAI.Chat.ChatCompletionMessageParam[] = [];

  /**
   * 按需获取 OpenAI 客户端。
   * apiKey / apiBaseUrl / organization 任一发生变化时重建客户端，但保留 messages：
   * 更新 Key 或切换 API 地址后立即生效，且不会丢失当前对话上下文。
   */
  private getClient(): OpenAI {
    const apiKey = configManager.apiKey;
    const baseURL = configManager.apiBaseUrl || undefined;
    const organization = configManager.organization || undefined;
    const signature = JSON.stringify([apiKey, baseURL, organization]);

    if (!this.client || signature !== this.clientSignature) {
      this.client = new OpenAI({ apiKey, baseURL, organization });
      this.clientSignature = signature;
    }
    return this.client;
  }

  public clearSession() {
    this.messages = [];
  }

  /** 获取当前对话中的 user/assistant 消息（不含 system） */
  public getConversationMessages(): ChatMessage[] {
    return this.messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content as string }));
  }

  /** 从历史记录中恢复对话上下文 */
  public loadConversation(chatMessages: ChatMessage[], systemMessage?: string) {
    this.messages = [];
    if (systemMessage) {
      this.messages.push({ role: 'system', content: systemMessage });
    }
    for (const msg of chatMessages) {
      this.messages.push({ role: msg.role, content: msg.content });
    }
  }

  public async sendMessage(prompt: string, options: SendMessageOptions): Promise<string> {
    if (this.messages.length === 0 && options.systemMessage) {
      this.messages.push({ role: 'system', content: options.systemMessage });
    }

    this.messages.push({ role: 'user', content: prompt });
    let fullResponse = '';

    try {
      // 模型与参数每次请求实时读取，配置修改后下一次请求即生效
      const model = configManager.model || 'gpt-3.5-turbo';

      const createParams: OpenAI.Chat.ChatCompletionCreateParamsStreaming = {
        model,
        messages: this.messages,
        stream: true,
      };

      const reasoning = isReasoningModel(model);
      if (reasoning) {
        // o 系列推理模型：不支持 max_tokens 和自定义 temperature，
        // 需使用 max_completion_tokens（包含隐藏推理 token，单独配置更大的上限）
        // eslint-disable-next-line @typescript-eslint/naming-convention
        createParams.max_completion_tokens = configManager.reasoningMaxTokens;
        if (isLegacyReasoningModel(model)) {
          createParams.messages = toLegacyReasoningMessages(this.messages);
        } else {
          // eslint-disable-next-line @typescript-eslint/naming-convention
          createParams.reasoning_effort = configManager.reasoningEffort;
        }
      } else {
        // 普通模型继续使用 max_tokens，兼容各类 OpenAI 兼容接口（自定义 apiBaseUrl）
        // eslint-disable-next-line @typescript-eslint/naming-convention
        createParams.max_tokens = configManager.maxTokens;
        createParams.temperature = configManager.temperature;
      }

      const stream = await this.getClient().chat.completions.create(createParams, {
        signal: options.abortSignal,
      });

      let finishReason: string | null | undefined;
      for await (const chunk of stream) {
        finishReason = chunk.choices[0]?.finish_reason ?? finishReason;
        const delta = chunk.choices[0]?.delta?.content || '';
        fullResponse += delta;
        if (options.onProgress) {
          options.onProgress(fullResponse);
        }
      }

      // 推理 token 耗尽：模型只“思考”没有输出，给出明确提示而不是显示一个空气泡
      if (reasoning && finishReason === 'length' && !fullResponse.trim()) {
        throw new Error(i18n.t('chatgpt.pageMessage.reasoningTokensExhausted.message'));
      }

      this.messages.push({ role: 'assistant', content: fullResponse });
      return fullResponse;
    } catch (error: any) {
      if (options.abortSignal?.aborted && fullResponse) {
        // 用户主动停止：保留已生成的部分回答，让上下文、历史记录与界面显示一致
        this.messages.push({ role: 'assistant', content: fullResponse });
      } else {
        // 请求失败（或停止时尚无任何输出）：移除本轮的用户消息
        this.messages.pop();
      }
      throw error;
    }
  }
}
