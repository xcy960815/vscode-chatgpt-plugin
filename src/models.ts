/**
 * 模型列表与模型能力判断。纯逻辑，不依赖 vscode API，便于单元测试。
 * 模型状态以 OpenAI 弃用页面为准：https://platform.openai.com/docs/deprecations
 */

/** 设置页下拉列表中的模型：GPT-6 系列和仍在提供的 GPT-5.x，均未宣布下线 */
export const MODEL_OPTIONS = [
  'gpt-6.2-astra',
  'gpt-6.2-sol',
  'gpt-6.1-terra',
  'gpt-6-luna',
  'gpt-5.6-sol',
  'gpt-5.6-terra',
  'gpt-5.6-luna',
  'gpt-5.5',
];

/** 默认用最便宜的 gpt-6-luna（输出 $0.50 / 百万 Token），需要更强的模型时在设置页切换 */
export const DEFAULT_MODEL = 'gpt-6-luna';

/**
 * 旧版本下拉列表中出现过的模型，均已下线或已宣布下线：
 * gpt-3.5-turbo / gpt-4 / gpt-4-turbo / o1 / o3-mini / o4-mini 已于 2026-10-23 下线，
 * o1-mini / o1-preview 已于 2025 年下线，o3 于 2026-12-11 下线，gpt-4o 系列于 2027-01-14 下线。
 * 迁移旧配置时不保留这些模型，改用默认模型。
 */
const RETIRED_MODELS = new Set([
  'gpt-3.5-turbo',
  'gpt-4',
  'gpt-4-turbo',
  'gpt-4o',
  'gpt-4o-mini',
  'gpt-4o-2024-11-20',
  'o1',
  'o1-mini',
  'o1-preview',
  'o3',
  'o3-mini',
  'o4-mini',
]);

export function isRetiredModel(model: string): boolean {
  return RETIRED_MODELS.has(model.trim().toLowerCase());
}

/**
 * 是否为推理模型：o 系列，以及 GPT-5 及之后的所有模型。
 * 推理模型使用 max_completion_tokens 和 reasoning_effort，不接受 max_tokens 和 temperature。
 */
export function isReasoningModel(model: string): boolean {
  const name = model.trim().toLowerCase();
  if (/^o\d/.test(name)) {
    return true;
  }
  const match = /^gpt-(\d+)/.exec(name);
  return match !== null && Number(match[1]) >= 5;
}

/** 列表中的模型上下文窗口都是 1,050,000；其他模型（如兼容接口的自定义模型）按 128K 保守估算 */
export function getContextWindow(model: string): number {
  return MODEL_OPTIONS.includes(model.trim().toLowerCase()) ? 1_050_000 : 128_000;
}

// ---------------------------------------------------------------- 推理参数

/** 推理参数的发送方式：auto 按模型名判断，on / off 强制按推理模型或非推理模型发送 */
export type ReasoningMode = 'auto' | 'on' | 'off';

export function resolveReasoning(model: string, mode: ReasoningMode): boolean {
  if (mode === 'on') {
    return true;
  }
  if (mode === 'off') {
    return false;
  }
  return isReasoningModel(model);
}

// ---------------------------------------------------------------- 从 API 获取的模型列表

/** GET /models 返回的一项；shutdown_date 不在 SDK 类型里，按可选字段读取 */
export interface RawModel {
  id: string;
  // eslint-disable-next-line @typescript-eslint/naming-convention
  shutdown_date?: unknown;
}

export interface CatalogModel {
  id: string;
  /** 下线日期（YYYY-MM-DD，UTC） */
  shutdownDate?: string;
}

/**
 * /models 会把嵌入、语音、转写、图像、审核等模型一起返回，这些模型不能用于对话，按名字过滤。
 * 只能尽量准确：漏掉的模型仍可以填到“自定义模型名”。
 */
const NON_CHAT_MODEL =
  /(embed|tts|whisper|transcri|realtime|audio|image|dall-e|moderation|search|computer-use|davinci|babbage|sora|rerank|speech|translat|^gpt-live)/i;

/** 解析下线日期：支持秒或毫秒时间戳、数字字符串和日期字符串 */
export function parseShutdownDate(value: unknown): string | undefined {
  const numeric = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
  let time = NaN;
  if (typeof numeric === 'number') {
    time = numeric < 1e12 ? numeric * 1000 : numeric;
  } else if (typeof numeric === 'string') {
    time = Date.parse(numeric);
  }
  return Number.isFinite(time) && time > 0 ? new Date(time).toISOString().slice(0, 10) : undefined;
}

/** 过滤出对话模型，去重并按名字排序 */
export function filterChatModels(models: RawModel[]): CatalogModel[] {
  const seen = new Set<string>();
  const result: CatalogModel[] = [];
  for (const model of models) {
    const id = typeof model?.id === 'string' ? model.id.trim() : '';
    if (!id || seen.has(id) || NON_CHAT_MODEL.test(id)) {
      continue;
    }
    seen.add(id);
    const shutdownDate = parseShutdownDate(model.shutdown_date);
    result.push(shutdownDate ? { id, shutdownDate } : { id });
  }
  return result.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
}
