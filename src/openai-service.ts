import OpenAI from 'openai';
import { configManager } from './config';
import { ChatMessage } from './conversation-store';
import { i18n } from './i18n';
import { DEFAULT_MODEL, RawModel, resolveReasoning } from './models';

export interface SendMessageOptions {
  systemMessage?: string;
  onProgress?: (text: string) => void;
  abortSignal?: AbortSignal;
}

/** 按当前设置创建客户端：对话请求和获取模型列表使用同一套 API 地址、Key 和组织 ID */
export function createOpenAIClient(): OpenAI {
  return new OpenAI({
    apiKey: configManager.apiKey,
    baseURL: configManager.apiBaseUrl || undefined,
    organization: configManager.organization || undefined,
  });
}

/** 列出当前 API 地址下的模型（GET /models），最多 1000 个 */
export async function listModels(): Promise<RawModel[]> {
  const models: RawModel[] = [];
  for await (const model of createOpenAIClient().models.list({ timeout: 15_000, maxRetries: 1 })) {
    models.push(model);
    if (models.length >= 1000) {
      break;
    }
  }
  return models;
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
      this.client = createOpenAIClient();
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
      const model = configManager.model || DEFAULT_MODEL;

      const createParams: OpenAI.Chat.ChatCompletionCreateParamsStreaming = {
        model,
        messages: this.messages,
        stream: true,
      };

      // “推理参数”为自动时按模型名判断，也可以在设置页强制指定
      const reasoning = resolveReasoning(model, configManager.reasoningMode);
      if (reasoning) {
        // 推理模型（GPT-5 及之后、o 系列）：不支持 max_tokens 和自定义 temperature，
        // 需使用 max_completion_tokens（包含隐藏推理 token，单独配置更大的上限）
        // eslint-disable-next-line @typescript-eslint/naming-convention
        createParams.max_completion_tokens = configManager.reasoningMaxTokens;
        // eslint-disable-next-line @typescript-eslint/naming-convention
        createParams.reasoning_effort = configManager.reasoningEffort;
      } else {
        // 非推理模型（如自定义模型名里填写的兼容接口模型）继续使用 max_tokens 和 temperature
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
