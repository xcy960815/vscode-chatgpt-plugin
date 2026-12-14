import OpenAI from 'openai';
import { configManager } from './config';
import { ChatMessage } from './conversation-store';
import { i18n } from './i18n';
import { DEFAULT_MODEL, RawModel, ReasoningMode, resolveReasoning } from './models';

interface SendMessageOptions {
  onProgress: (text: string) => void;
  abortSignal: AbortSignal;
}

/** 按当前设置创建客户端：对话请求和获取模型列表使用同一套 API 地址、Key 和组织 ID */
function createOpenAIClient(): OpenAI {
  return new OpenAI({
    apiKey: configManager.apiKey,
    baseURL: configManager.apiBaseUrl || undefined,
    organization: configManager.settings.get<string>('gpt.organization') || undefined,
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
  private readonly messages: ChatMessage[];
  private systemMessage?: string;

  constructor(history: ChatMessage[] = []) {
    this.messages = [...history];
    if (history.length) {
      this.systemMessage = configManager.settings.get<string>('gpt.systemMessage');
    }
  }

  public getConversationMessages(): ChatMessage[] {
    return [...this.messages];
  }

  public async sendMessage(prompt: string, options: SendMessageOptions): Promise<string> {
    if (!this.messages.length && !this.systemMessage) {
      this.systemMessage = configManager.settings.get<string>('gpt.systemMessage');
    }
    const question: ChatMessage = { role: 'user', content: prompt };
    let fullResponse = '';

    try {
      // 模型与参数每次请求实时读取，配置修改后下一次请求即生效
      const model = configManager.model || DEFAULT_MODEL;

      const createParams: OpenAI.Chat.ChatCompletionCreateParamsStreaming = {
        model,
        messages: this.systemMessage
          ? [{ role: 'system', content: this.systemMessage }, ...this.messages, question]
          : [...this.messages, question],
        stream: true,
      };

      // “推理参数”为自动时按模型名判断，也可以在设置页强制指定
      const { settings } = configManager;
      const reasoning = resolveReasoning(model, settings.get<ReasoningMode>('gpt.reasoningMode'));
      if (reasoning) {
        // 推理模型（GPT-5 及之后、o 系列）：不支持 max_tokens 和自定义 temperature，
        // 需使用 max_completion_tokens（包含隐藏推理 token，单独配置更大的上限）
        // eslint-disable-next-line @typescript-eslint/naming-convention
        createParams.max_completion_tokens = settings.get<number>('gpt.reasoningMaxTokens');
        // eslint-disable-next-line @typescript-eslint/naming-convention
        createParams.reasoning_effort = settings.get<'low' | 'medium' | 'high'>(
          'gpt.reasoningEffort',
        );
      } else {
        // 非推理模型（如自定义模型名里填写的兼容接口模型）继续使用 max_tokens 和 temperature
        // eslint-disable-next-line @typescript-eslint/naming-convention
        createParams.max_tokens = settings.get<number>('gpt.maxTokens');
        createParams.temperature = settings.get<number>('gpt.temperature');
      }

      const stream = await createOpenAIClient().chat.completions.create(createParams, {
        signal: options.abortSignal,
      });

      let finishReason: string | null | undefined;
      for await (const chunk of stream) {
        finishReason = chunk.choices[0]?.finish_reason ?? finishReason;
        if (options.abortSignal.aborted) {
          break;
        }
        fullResponse += chunk.choices[0]?.delta?.content || '';
        options.onProgress(fullResponse);
      }

      // 推理 token 耗尽：模型只“思考”没有输出，给出明确提示而不是显示一个空气泡
      if (reasoning && finishReason === 'length' && !fullResponse.trim()) {
        throw new Error(i18n.t('chatgpt.pageMessage.reasoningTokensExhausted.message'));
      }
    } catch (error) {
      if (!options.abortSignal.aborted) {
        throw error;
      }
    }

    // 流中断可能抛错，也可能正常结束。只提交完整的一轮或用户停止前收到的部分回答。
    if (!options.abortSignal.aborted || fullResponse) {
      this.messages.push(question, { role: 'assistant', content: fullResponse });
    }
    return fullResponse;
  }
}
