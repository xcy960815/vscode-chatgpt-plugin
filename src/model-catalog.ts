import * as vscode from 'vscode';
import { configManager } from './config';
import { i18n } from './i18n';
import { CatalogModel, filterChatModels, RawModel } from './models';

/** 按 API 地址分别缓存；只保存在本机，不参与设置同步 */
const CACHE_KEY = 'chatgpt.models.cache';
/** 缓存超过一天后，打开设置页时自动重新获取 */
const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

interface CacheEntry {
  fetchedAt: number;
  models: CatalogModel[];
}
type Cache = Record<string, CacheEntry>;

export type CatalogStatus = 'idle' | 'loading' | 'ok' | 'error';

/** 发给设置页的模型列表状态 */
export interface CatalogState {
  status: CatalogStatus;
  items: CatalogModel[];
  count: number;
  fetchedAt?: number;
  error?: string;
}

/**
 * 当前 API 地址下可用的模型列表：通过 GET /models 获取，结果按 API 地址缓存。
 * 获取失败时保留上一次的结果，并记录错误信息。
 */
export class ModelCatalog implements vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<void>();
  public readonly onDidChange = this.emitter.event;
  private readonly loading = new Map<string, Promise<void>>();
  private readonly errors = new Map<string, string>();
  private readonly disposables: { dispose(): unknown }[];

  constructor(
    private readonly state: vscode.Memento,
    private readonly fetchModels: () => Promise<RawModel[]>,
  ) {
    this.disposables = [
      this.emitter,
      // Key 或组织变化后，同一地址下可用的模型可能不同：清掉缓存，由设置页重新获取
      configManager.onDidChangeApiKey(() => this.invalidate()),
      configManager.settings.onDidChange(({ key }) => {
        if (key === 'gpt.organization') {
          this.invalidate();
        } else if (key === 'gpt.apiBaseUrl') {
          // 换了地址就是另一份缓存，通知界面刷新
          this.emitter.fire();
        }
      }),
    ];
  }

  /** 当前 API 地址对应的缓存 key；留空表示 OpenAI 官方地址 */
  private get key(): string {
    return configManager.apiBaseUrl || 'default';
  }

  private readCache(): Cache {
    const raw = this.state.get<unknown>(CACHE_KEY);
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Cache) : {};
  }

  /** 当前 API 地址下获取到的模型名（模型设置的校验会用到） */
  public getModelIds(): string[] {
    return (this.readCache()[this.key]?.models ?? []).map((model) => model.id);
  }

  public getState(): CatalogState {
    const key = this.key;
    const entry = this.readCache()[key];
    const error = this.errors.get(key);
    const items = entry?.models ?? [];
    const status: CatalogStatus = this.loading.has(key)
      ? 'loading'
      : error
      ? 'error'
      : entry
      ? 'ok'
      : 'idle';
    return { status, items, count: items.length, fetchedAt: entry?.fetchedAt, error };
  }

  /** 没有缓存或缓存已超过一天时重新获取 */
  public refreshIfStale(): Promise<void> {
    const entry = this.readCache()[this.key];
    if (entry && Date.now() - entry.fetchedAt < STALE_AFTER_MS) {
      return Promise.resolve();
    }
    return this.refresh();
  }

  /** 重新获取；同一地址正在获取时复用同一个请求 */
  public refresh(): Promise<void> {
    const key = this.key;
    const pending = this.loading.get(key);
    if (pending) {
      return pending;
    }
    const task = this.load(key).finally(() => {
      this.loading.delete(key);
      this.emitter.fire();
    });
    this.loading.set(key, task);
    this.emitter.fire();
    return task;
  }

  public dispose(): void {
    this.disposables.forEach((d) => d.dispose());
  }

  private async load(key: string): Promise<void> {
    if (!configManager.apiKey) {
      this.errors.set(key, i18n.t('chatgpt.settings.ui.models.noApiKey'));
      return;
    }
    try {
      const models = filterChatModels(await this.fetchModels());
      await this.state.update(CACHE_KEY, {
        ...this.readCache(),
        [key]: { fetchedAt: Date.now(), models },
      });
      this.errors.delete(key);
    } catch (error) {
      // 失败时保留上一次的结果，只记录错误
      const message = error instanceof Error && error.message ? error.message : String(error);
      this.errors.set(key, message.slice(0, 300));
    }
  }

  private async invalidate(): Promise<void> {
    const key = this.key;
    const cache = { ...this.readCache() };
    delete cache[key];
    this.errors.delete(key);
    await this.state.update(CACHE_KEY, cache);
    this.emitter.fire();
  }
}
