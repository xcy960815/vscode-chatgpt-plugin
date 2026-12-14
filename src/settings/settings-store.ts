import {
  DynamicOptions,
  getSettingDef,
  resolveDefault,
  SETTINGS,
  SettingDef,
  SettingValue,
  Translate,
  validateSetting,
  ValidationResult,
} from './schema';

/** 普通设置：开启同步时加入 globalState.setKeysForSync */
export const SETTINGS_STATE_KEY = 'chatgpt.settings';
/** 只保存在本机的设置（如同步开关本身） */
export const LOCAL_SETTINGS_STATE_KEY = 'chatgpt.settings.local';

/** globalState 的最小接口，单元测试可以用内存实现替代 */
export interface StateLike {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): PromiseLike<unknown>;
}

export interface SettingChange {
  key: string;
  value: SettingValue;
}

type Overrides = Record<string, SettingValue>;
const hasOwn = (o: object, key: string) => Object.prototype.hasOwnProperty.call(o, key);

/**
 * 插件自有的设置存储：只保存用户改过的值（覆盖值），其余读取时取默认值。
 * 纯逻辑，不依赖 vscode API，便于单元测试。
 */
export class SettingsStore {
  private readonly listeners = new Set<(change: SettingChange) => void>();

  /**
   * @param dynamicOptions 运行时的额外选项（如从 API 获取的模型），模型设置的校验会用到
   */
  constructor(
    private readonly state: StateLike,
    private readonly t: Translate,
    private readonly dynamicOptions: DynamicOptions = () => [],
  ) {}

  public get<T extends SettingValue>(key: string): T {
    const def = this.requireDef(key);
    const overrides = this.read(def);
    if (hasOwn(overrides, key)) {
      const result = validateSetting(def, overrides[key], this.dynamicOptions);
      // 同步来的其他版本数据或被改坏的值：回退到默认值
      if (result.ok) {
        return result.value as T;
      }
    }
    return resolveDefault(def, this.t) as T;
  }

  public getAll(): Record<string, SettingValue> {
    return Object.fromEntries(SETTINGS.map((def) => [def.key, this.get(def.key)]));
  }

  public getDefaults(): Record<string, SettingValue> {
    return Object.fromEntries(SETTINGS.map((def) => [def.key, resolveDefault(def, this.t)]));
  }

  public isModified(key: string): boolean {
    return hasOwn(this.read(this.requireDef(key)), key);
  }

  /** 校验并保存；与默认值相同时删除覆盖值，继续跟随默认值（例如内置 Prompt 随界面语言切换） */
  public async set(key: string, value: unknown): Promise<ValidationResult> {
    const def = this.requireDef(key);
    const result = validateSetting(def, value, this.dynamicOptions);
    if (result.ok) {
      await this.write(def, result.value);
    }
    return result;
  }

  public reset(key: string): Promise<void> {
    return this.write(this.requireDef(key));
  }

  private async write(def: SettingDef, value?: SettingValue): Promise<void> {
    const { key } = def;
    const overrides = { ...this.read(def) };
    if (value === undefined || value === resolveDefault(def, this.t)) {
      delete overrides[key];
    } else {
      overrides[key] = value;
    }
    await this.state.update(this.bucketOf(def), overrides);
    const change = { key, value: this.get(key) };
    for (const listener of [...this.listeners]) {
      listener(change);
    }
  }

  /**
   * 导入旧配置：只填充新存储里还没有的项，跳过无效值和等于默认值的项，不触发变更通知。
   * @returns 实际导入的设置项
   */
  public async importMissing(values: Record<string, unknown>): Promise<string[]> {
    const imported: string[] = [];
    const buckets = new Map<string, Overrides>();
    for (const [key, raw] of Object.entries(values)) {
      const def = getSettingDef(key);
      if (!def) {
        continue;
      }
      const bucket = this.bucketOf(def);
      const overrides = buckets.get(bucket) ?? { ...this.read(def) };
      if (hasOwn(overrides, key)) {
        continue;
      }
      const result = validateSetting(def, raw, this.dynamicOptions);
      if (!result.ok || result.value === resolveDefault(def, this.t)) {
        continue;
      }
      overrides[key] = result.value;
      buckets.set(bucket, overrides);
      imported.push(key);
    }
    for (const [bucket, overrides] of buckets) {
      await this.state.update(bucket, overrides);
    }
    return imported;
  }

  public onDidChange(listener: (change: SettingChange) => void): { dispose(): void } {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }

  private bucketOf(def: SettingDef): string {
    return def.local ? LOCAL_SETTINGS_STATE_KEY : SETTINGS_STATE_KEY;
  }

  private read(def: SettingDef): Overrides {
    const raw = this.state.get<unknown>(this.bucketOf(def));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Overrides) : {};
  }

  private requireDef(key: string): SettingDef {
    const def = getSettingDef(key);
    if (!def) {
      throw new Error(`Unknown setting: ${key}`);
    }
    return def;
  }
}
