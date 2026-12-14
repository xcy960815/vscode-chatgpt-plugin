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

export const CUSTOM_PROMPTS = new Map([
  ['customPrompt1', 'chatgpt.pageMessage.customCommand1'],
  ['customPrompt2', 'chatgpt.pageMessage.customCommand2'],
]);

export const PROMPT_COMMANDS = [
  'addTests',
  'findBugs',
  'optimize',
  'explain',
  'addComments',
  'completeCode',
  ...CUSTOM_PROMPTS.keys(),
];

function setting(
  key: string,
  type: SettingType,
  defaultValue: SettingValue,
  options: Partial<Omit<SettingDef, 'key' | 'type' | 'default'>> = {},
): SettingDef {
  return {
    key,
    type,
    default: defaultValue,
    labelKey: `${ITEM}${key}.label`,
    descriptionKey: `${ITEM}${key}.description`,
    ...options,
  };
}

function promptSettings(command: string): SettingDef[] {
  const key = `promptPrefix.${command}`;
  const custom = CUSTOM_PROMPTS.has(command);
  return [
    {
      key: `${key}-enabled`,
      type: 'boolean',
      default: !custom,
      labelKey: `${ITEM}promptEnabled.label`,
    },
    setting(key, 'text', '', {
      labelKey: `${ITEM}prompt.label`,
      descriptionKey: `${ITEM}${custom ? 'customPrompt' : 'prompt'}.description`,
      ...(!custom && { required: true, defaultI18nKey: `chatgpt.${key}.default` }),
    }),
  ];
}

function choice(key: string, initial: string, options: string[]): SettingDef {
  return setting(key, 'enum', initial, {
    options,
    optionLabelKeys: Object.fromEntries(
      options.map((value) => [value, `${ITEM}${key}.option.${value}`]),
    ),
  });
}

type LayoutItem = SettingDef | { widget: 'apiKey' | 'models' | 'history' | 'about' };

const group = (id: string, items: LayoutItem[]) => ({
  id,
  titleKey: `chatgpt.settings.group.${id}`,
  items,
});

const category = <T extends string>(id: T, groups: ReturnType<typeof group>[]) => ({
  id,
  titleKey: `chatgpt.settings.category.${id}.title`,
  descriptionKey: `chatgpt.settings.category.${id}.description`,
  groups,
});

export const LAYOUT = [
  category('general', [
    group('response', [
      setting('response.autoScroll', 'boolean', true),
      setting('response.subscribeToResponse', 'boolean', false),
    ]),
    group('sync', [setting('sync.enabled', 'boolean', true, { local: true })]),
  ]),
  category('account', [
    group('auth', [{ widget: 'apiKey' }]),
    group('endpoint', [
      setting('gpt.apiBaseUrl', 'string', '', {
        format: 'url',
        placeholder: 'https://api.openai.com/v1',
      }),
      setting('gpt.organization', 'string', '', { placeholder: 'org-...' }),
    ]),
  ]),
  category('model', [
    group('model', [
      setting('gpt.model', 'enum', DEFAULT_MODEL, { options: MODEL_OPTIONS, dynamicOptions: true }),
      { widget: 'models' },
      setting('gpt.customModel', 'string', ''),
      choice('gpt.reasoningMode', 'auto', ['auto', 'on', 'off']),
    ]),
    group('generation', [
      setting('gpt.temperature', 'slider', 0.2, { min: 0, max: 2, step: 0.1 }),
      setting('gpt.maxTokens', 'number', 4096, { min: 1, integer: true }),
    ]),
    group('reasoning', [
      choice('gpt.reasoningEffort', 'medium', ['low', 'medium', 'high']),
      setting('gpt.reasoningMaxTokens', 'number', 16384, { min: 1, integer: true }),
    ]),
  ]),
  category('prompts', [
    group('system', [
      setting('gpt.systemMessage', 'text', '', { defaultI18nKey: 'chatgpt.gpt.systemMessage' }),
    ]),
  ]),
  category('contextMenu', [
    ...PROMPT_COMMANDS.map((command) => group(command, promptSettings(command))),
    group('adhoc', [
      setting('promptPrefix.adhoc-enabled', 'boolean', true, {
        labelKey: `${ITEM}promptEnabled.label`,
        descriptionKey: `${ITEM}adhoc.description`,
      }),
    ]),
  ]),
  category('history', [group('history', [{ widget: 'history' }])]),
  category('about', [group('about', [{ widget: 'about' }])]),
];

export const SETTINGS = LAYOUT.flatMap((c) => c.groups.flatMap((g) => g.items)).filter(
  (item): item is SettingDef => 'key' in item,
);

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

/** 运行时提供的额外选项，参数为设置项的 key */
export type DynamicOptions = (key: string) => string[];

/** 校验并规范化设置值；数字允许以字符串形式传入（来自输入框） */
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
      if (
        def.options?.includes(raw) ||
        (def.dynamicOptions && dynamicOptions?.(def.key).includes(raw))
      ) {
        return ok(raw);
      }
      return fail(def.dynamicOptions ? 'notInModelList' : 'invalid');
    }
    case 'number':
    case 'slider': {
      const value = typeof raw === 'string' && raw.trim() ? Number(raw) : raw;
      if (typeof value !== 'number' || !Number.isFinite(value)) {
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

// ---------------------------------------------------------------- 发给设置页的视图数据

export type CategoryId = (typeof LAYOUT)[number]['id'];

export function isCategoryId(value: unknown): value is CategoryId {
  return LAYOUT.some((category) => category.id === value);
}

function settingView(def: SettingDef, t: Translate) {
  return {
    kind: 'setting' as const,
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

export function buildSettingsView(t: Translate) {
  return LAYOUT.map((c) => ({
    id: c.id,
    title: t(c.titleKey),
    description: t(c.descriptionKey),
    groups: c.groups.map((g) => ({
      id: g.id,
      title: t(g.titleKey),
      items: g.items.map((item) =>
        'widget' in item ? { kind: 'widget' as const, widget: item.widget } : settingView(item, t),
      ),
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
