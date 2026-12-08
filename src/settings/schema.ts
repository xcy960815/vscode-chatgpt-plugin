/**
 * 设置项的唯一定义：设置页渲染、默认值、保存时的校验和旧配置迁移都读这一份。
 * 纯逻辑，不依赖 vscode API，便于单元测试。
 */

export type SettingValue = boolean | number | string;
export type SettingType = 'boolean' | 'enum' | 'number' | 'slider' | 'string' | 'text';
export type Translate = (key: string) => string;

export interface SettingDef {
  key: string;
  type: SettingType;
  default: SettingValue;
  /** 存在时以翻译文本作为默认值（内置 Prompt、系统提示词随界面语言变化） */
  defaultI18nKey?: string;
  labelKey: string;
  descriptionKey?: string;
  /** enum 的可选值；没有对应的 optionLabelKeys 时直接显示值本身 */
  options?: string[];
  optionLabelKeys?: Record<string, string>;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  /** string / text 不允许为空 */
  required?: boolean;
  format?: 'url';
  placeholder?: string;
  /** enum 额外接受运行时提供的选项（如从 API 获取的模型列表） */
  dynamicOptions?: boolean;
  /** 只保存在本机，不参与设置同步 */
  local?: boolean;
}

import { DEFAULT_MODEL, isRetiredModel, MODEL_OPTIONS } from '../models';

const ITEM = 'chatgpt.settings.item.';
const label = (key: string) => `${ITEM}${key}.label`;
const desc = (key: string) => `${ITEM}${key}.description`;

/** 内置右键命令：直接使用设置中的 Prompt */
export const BUILTIN_PROMPT_COMMANDS = [
  'addTests',
  'findBugs',
  'optimize',
  'explain',
  'addComments',
  'completeCode',
];
/** 自定义右键命令：Prompt 为空时首次使用会弹框询问 */
export const CUSTOM_PROMPT_COMMANDS = ['customPrompt1', 'customPrompt2'];

const promptSettings: SettingDef[] = [
  ...BUILTIN_PROMPT_COMMANDS.flatMap((command): SettingDef[] => [
    {
      key: `promptPrefix.${command}-enabled`,
      type: 'boolean',
      default: true,
      labelKey: label('promptEnabled'),
    },
    {
      key: `promptPrefix.${command}`,
      type: 'text',
      default: '',
      defaultI18nKey: `chatgpt.promptPrefix.${command}.default`,
      required: true,
      labelKey: label('prompt'),
      descriptionKey: desc('prompt'),
    },
  ]),
  ...CUSTOM_PROMPT_COMMANDS.flatMap((command): SettingDef[] => [
    {
      key: `promptPrefix.${command}-enabled`,
      type: 'boolean',
      default: false,
      labelKey: label('promptEnabled'),
    },
    {
      key: `promptPrefix.${command}`,
      type: 'text',
      default: '',
      labelKey: label('prompt'),
      descriptionKey: desc('customPrompt'),
    },
  ]),
  {
    key: 'promptPrefix.adhoc-enabled',
    type: 'boolean',
    default: true,
    labelKey: label('promptEnabled'),
    descriptionKey: desc('adhoc'),
  },
];

export const SETTINGS: SettingDef[] = [
  {
    key: 'response.autoScroll',
    type: 'boolean',
    default: true,
    labelKey: label('response.autoScroll'),
    descriptionKey: desc('response.autoScroll'),
  },
  {
    key: 'response.subscribeToResponse',
    type: 'boolean',
    default: false,
    labelKey: label('response.subscribeToResponse'),
    descriptionKey: desc('response.subscribeToResponse'),
  },
  {
    key: 'sync.enabled',
    type: 'boolean',
    default: true,
    local: true,
    labelKey: label('sync.enabled'),
    descriptionKey: desc('sync.enabled'),
  },
  {
    key: 'gpt.apiBaseUrl',
    type: 'string',
    // 留空表示使用 SDK 的默认地址 https://api.openai.com/v1
    default: '',
    format: 'url',
    placeholder: 'https://api.openai.com/v1',
    labelKey: label('gpt.apiBaseUrl'),
    descriptionKey: desc('gpt.apiBaseUrl'),
  },
  {
    key: 'gpt.organization',
    type: 'string',
    default: '',
    placeholder: 'org-...',
    labelKey: label('gpt.organization'),
    descriptionKey: desc('gpt.organization'),
  },
  {
    key: 'gpt.model',
    type: 'enum',
    default: DEFAULT_MODEL,
    options: MODEL_OPTIONS,
    dynamicOptions: true,
    labelKey: label('gpt.model'),
    descriptionKey: desc('gpt.model'),
  },
  {
    key: 'gpt.customModel',
    type: 'string',
    default: '',
    labelKey: label('gpt.customModel'),
    descriptionKey: desc('gpt.customModel'),
  },
  {
    key: 'gpt.reasoningMode',
    type: 'enum',
    default: 'auto',
    options: ['auto', 'on', 'off'],
    optionLabelKeys: {
      auto: `${ITEM}gpt.reasoningMode.option.auto`,
      on: `${ITEM}gpt.reasoningMode.option.on`,
      off: `${ITEM}gpt.reasoningMode.option.off`,
    },
    labelKey: label('gpt.reasoningMode'),
    descriptionKey: desc('gpt.reasoningMode'),
  },
  {
    key: 'gpt.temperature',
    type: 'slider',
    default: 0.2,
    min: 0,
    max: 2,
    step: 0.1,
    labelKey: label('gpt.temperature'),
    descriptionKey: desc('gpt.temperature'),
  },
  {
    key: 'gpt.maxTokens',
    type: 'number',
    default: 4096,
    min: 1,
    integer: true,
    labelKey: label('gpt.maxTokens'),
    descriptionKey: desc('gpt.maxTokens'),
  },
  {
    key: 'gpt.reasoningEffort',
    type: 'enum',
    default: 'medium',
    options: ['low', 'medium', 'high'],
    optionLabelKeys: {
      low: `${ITEM}gpt.reasoningEffort.option.low`,
      medium: `${ITEM}gpt.reasoningEffort.option.medium`,
      high: `${ITEM}gpt.reasoningEffort.option.high`,
    },
    labelKey: label('gpt.reasoningEffort'),
    descriptionKey: desc('gpt.reasoningEffort'),
  },
  {
    key: 'gpt.reasoningMaxTokens',
    type: 'number',
    default: 16384,
    min: 1,
    integer: true,
    labelKey: label('gpt.reasoningMaxTokens'),
    descriptionKey: desc('gpt.reasoningMaxTokens'),
  },
  {
    key: 'gpt.systemMessage',
    type: 'text',
    default: '',
    defaultI18nKey: 'chatgpt.gpt.systemMessage',
    labelKey: label('gpt.systemMessage'),
    descriptionKey: desc('gpt.systemMessage'),
  },
  ...promptSettings,
];

const settingsByKey = new Map(SETTINGS.map((def) => [def.key, def]));

export function getSettingDef(key: string): SettingDef | undefined {
  return settingsByKey.get(key);
}

export function resolveDefault(def: SettingDef, t: Translate): SettingValue {
  return def.defaultI18nKey ? t(def.defaultI18nKey) : def.default;
}

// ---------------------------------------------------------------- 校验

export type ValidationResult =
  | { ok: true; value: SettingValue }
  | { ok: false; error: string; params?: Record<string, number> };

const ok = (value: SettingValue): ValidationResult => ({ ok: true, value });
const fail = (error: string, params?: Record<string, number>): ValidationResult => ({
  ok: false,
  error: `chatgpt.settings.error.${error}`,
  params,
});

/** 校验并规范化设置值；数字允许以字符串形式传入（来自输入框） */
/** 运行时提供的额外选项，参数为设置项的 key */
export type DynamicOptions = (key: string) => string[];

export function validateSetting(
  def: SettingDef,
  raw: unknown,
  dynamicOptions?: DynamicOptions,
): ValidationResult {
  switch (def.type) {
    case 'boolean':
      return typeof raw === 'boolean' ? ok(raw) : fail('invalid');
    case 'enum': {
      if (typeof raw !== 'string') {
        return fail('invalid');
      }
      const extra = def.dynamicOptions && dynamicOptions ? dynamicOptions(def.key) : [];
      if ((def.options ?? []).includes(raw) || extra.includes(raw)) {
        return ok(raw);
      }
      return fail(def.dynamicOptions ? 'notInModelList' : 'invalid');
    }
    case 'number':
    case 'slider': {
      const value =
        typeof raw === 'number'
          ? raw
          : typeof raw === 'string' && raw.trim() !== ''
          ? Number(raw)
          : NaN;
      if (!Number.isFinite(value)) {
        return fail('number');
      }
      if (def.integer && !Number.isInteger(value)) {
        return fail('integer');
      }
      if (def.min !== undefined && value < def.min) {
        return fail('min', { min: def.min });
      }
      if (def.max !== undefined && value > def.max) {
        return fail('max', { max: def.max });
      }
      return ok(value);
    }
    case 'string':
    case 'text': {
      if (typeof raw !== 'string') {
        return fail('invalid');
      }
      // 单行输入去掉首尾空白；多行 Prompt 保留原样（缩进和换行可能有意义）
      let value = def.type === 'string' ? raw.trim() : raw;
      if (def.required && value.trim() === '') {
        return fail('required');
      }
      if (def.format === 'url' && value !== '') {
        if (!/^https?:\/\/\S+$/i.test(value)) {
          return fail('url');
        }
        value = value.replace(/\/+$/, '');
      }
      return ok(value);
    }
    default:
      return fail('invalid');
  }
}

// ---------------------------------------------------------------- 页面布局

export const CATEGORY_IDS = [
  'general',
  'account',
  'model',
  'prompts',
  'contextMenu',
  'history',
  'about',
] as const;
export type CategoryId = (typeof CATEGORY_IDS)[number];
export type WidgetId = 'apiKey' | 'models' | 'history' | 'about';

export function isCategoryId(value: unknown): value is CategoryId {
  return typeof value === 'string' && (CATEGORY_IDS as readonly string[]).includes(value);
}

export type LayoutItem = string | { widget: WidgetId };
export interface LayoutGroup {
  id: string;
  titleKey: string;
  items: LayoutItem[];
}
export interface LayoutCategory {
  id: CategoryId;
  titleKey: string;
  descriptionKey: string;
  groups: LayoutGroup[];
}

const category = (id: CategoryId, groups: LayoutGroup[]): LayoutCategory => ({
  id,
  titleKey: `chatgpt.settings.category.${id}.title`,
  descriptionKey: `chatgpt.settings.category.${id}.description`,
  groups,
});
const group = (id: string, items: LayoutItem[]): LayoutGroup => ({
  id,
  titleKey: `chatgpt.settings.group.${id}`,
  items,
});

export const LAYOUT: LayoutCategory[] = [
  category('general', [
    group('response', ['response.autoScroll', 'response.subscribeToResponse']),
    group('sync', ['sync.enabled']),
  ]),
  category('account', [
    group('auth', [{ widget: 'apiKey' }]),
    group('endpoint', ['gpt.apiBaseUrl', 'gpt.organization']),
  ]),
  category('model', [
    group('model', ['gpt.model', { widget: 'models' }, 'gpt.customModel', 'gpt.reasoningMode']),
    group('generation', ['gpt.temperature', 'gpt.maxTokens']),
    group('reasoning', ['gpt.reasoningEffort', 'gpt.reasoningMaxTokens']),
  ]),
  category('prompts', [group('system', ['gpt.systemMessage'])]),
  category('contextMenu', [
    ...[...BUILTIN_PROMPT_COMMANDS, ...CUSTOM_PROMPT_COMMANDS].map((command) =>
      group(command, [`promptPrefix.${command}-enabled`, `promptPrefix.${command}`]),
    ),
    group('adhoc', ['promptPrefix.adhoc-enabled']),
  ]),
  category('history', [group('history', [{ widget: 'history' }])]),
  category('about', [group('about', [{ widget: 'about' }])]),
];

// ---------------------------------------------------------------- 发给设置页的视图数据

export interface SettingItemView {
  kind: 'setting';
  key: string;
  type: SettingType;
  label: string;
  description: string;
  options?: { value: string; label: string }[];
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  /** 可输入搜索的下拉框，选项由设置页按获取到的模型列表补充 */
  combobox?: boolean;
}
export interface WidgetItemView {
  kind: 'widget';
  widget: WidgetId;
}
export interface CategoryView {
  id: CategoryId;
  title: string;
  description: string;
  groups: { id: string; title: string; items: (SettingItemView | WidgetItemView)[] }[];
}

function settingView(def: SettingDef, t: Translate): SettingItemView {
  return {
    kind: 'setting',
    key: def.key,
    type: def.type,
    label: t(def.labelKey),
    description: def.descriptionKey ? t(def.descriptionKey) : '',
    options: def.options?.map((value) => ({
      value,
      label: def.optionLabelKeys?.[value] ? t(def.optionLabelKeys[value]) : value,
    })),
    min: def.min,
    max: def.max,
    step: def.step,
    placeholder: def.placeholder,
    combobox: def.dynamicOptions || undefined,
  };
}

export function buildSettingsView(t: Translate): CategoryView[] {
  return LAYOUT.map((c) => ({
    id: c.id,
    title: t(c.titleKey),
    description: t(c.descriptionKey),
    groups: c.groups.map((g) => ({
      id: g.id,
      title: t(g.titleKey),
      items: g.items.map((item): SettingItemView | WidgetItemView => {
        if (typeof item !== 'string') {
          return { kind: 'widget', widget: item.widget };
        }
        const def = getSettingDef(item);
        if (!def) {
          throw new Error(`Unknown setting in layout: ${item}`);
        }
        return settingView(def, t);
      }),
    })),
  }));
}

/** 设置页只显示 Key 的首尾几位 */
export function maskApiKey(key: string): string {
  if (!key) {
    return '';
  }
  if (key.length <= 8) {
    return '•'.repeat(key.length);
  }
  return `${key.slice(0, 3)}…${key.slice(-4)}`;
}

// ---------------------------------------------------------------- 旧配置迁移

/** 旧版本 package.json 中的默认 API 地址缺少 /v1，原样传给 SDK 会请求错误的路径 */
const LEGACY_DEFAULT_BASE_URL = /^https:\/\/api\.openai\.com\/?$/i;

export interface LegacyMigrationResult {
  values: Record<string, SettingValue>;
  /** 值无效、无法迁移的设置项 */
  skipped: string[];
}

/**
 * 读取 settings.json 中旧的 `chatgpt.*` 配置并转换为新存储的值。
 * @param readLegacy 返回旧配置项的显式设置值，没有设置时返回 undefined
 */
export function collectLegacySettings(
  readLegacy: (legacyKey: string) => unknown,
): LegacyMigrationResult {
  const values: Record<string, SettingValue> = {};
  const skipped: string[] = [];
  let unknownModel: string | undefined;

  for (const def of SETTINGS) {
    if (def.local) {
      continue;
    }
    const raw = readLegacy(`chatgpt.${def.key}`);
    if (raw === undefined || raw === null) {
      continue;
    }
    if (
      def.key === 'gpt.apiBaseUrl' &&
      typeof raw === 'string' &&
      LEGACY_DEFAULT_BASE_URL.test(raw.trim())
    ) {
      continue;
    }
    // 已下线或即将下线的模型不迁移，改用默认模型，避免升级后请求报错
    const isModelKey = def.key === 'gpt.model' || def.key === 'gpt.customModel';
    if (isModelKey && typeof raw === 'string' && isRetiredModel(raw)) {
      skipped.push(def.key);
      continue;
    }
    const result = validateSetting(def, raw);
    if (result.ok) {
      values[def.key] = result.value;
    } else if (def.key === 'gpt.model' && typeof raw === 'string' && raw.trim()) {
      unknownModel = raw.trim();
    } else {
      skipped.push(def.key);
    }
  }

  // 其他不在下拉列表里的模型（如兼容接口的模型）转为自定义模型名，升级后继续使用同一个模型
  if (unknownModel) {
    if (values['gpt.customModel']) {
      skipped.push('gpt.model');
    } else {
      values['gpt.customModel'] = unknownModel;
    }
  }
  return { values, skipped };
}
