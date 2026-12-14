import * as assert from 'assert';
import {
  LOCAL_SETTINGS_STATE_KEY,
  SETTINGS_STATE_KEY,
  SettingChange,
  SettingsStore,
  StateLike,
} from '../../settings/settings-store';

/** 内存版 globalState：读写都做深拷贝，模拟真实存储 */
function createState(seed: Record<string, unknown> = {}) {
  const data = new Map<string, string>(
    Object.entries(seed).map(([k, v]) => [k, JSON.stringify(v)]),
  );
  const state: StateLike = {
    get: <T>(key: string) => {
      const raw = data.get(key);
      return raw === undefined ? undefined : (JSON.parse(raw) as T);
    },
    update: async (key: string, value: unknown) => {
      data.set(key, JSON.stringify(value));
    },
  };
  const read = (key: string) => {
    const raw = data.get(key);
    return raw === undefined ? undefined : JSON.parse(raw);
  };
  return { state, read };
}

const t = (key: string) => `T(${key})`;

suite('SettingsStore', () => {
  test('没有保存过时返回默认值，翻译默认值随语言包变化', () => {
    const store = new SettingsStore(createState().state, t);
    assert.strictEqual(store.get('gpt.maxTokens'), 4096);
    assert.strictEqual(
      store.get('promptPrefix.addTests'),
      'T(chatgpt.promptPrefix.addTests.default)',
    );
    assert.strictEqual(store.isModified('gpt.maxTokens'), false);
  });

  test('保存有效值并通知监听者', async () => {
    const { state, read } = createState();
    const store = new SettingsStore(state, t);
    const changes: SettingChange[] = [];
    store.onDidChange((c) => changes.push(c));

    const result = await store.set('gpt.maxTokens', '2048');

    assert.deepStrictEqual(result, { ok: true, value: 2048 });
    assert.strictEqual(store.get('gpt.maxTokens'), 2048);
    assert.deepStrictEqual(read(SETTINGS_STATE_KEY), { 'gpt.maxTokens': 2048 });
    assert.deepStrictEqual(changes, [{ key: 'gpt.maxTokens', value: 2048 }]);
  });

  test('无效值不保存、不通知', async () => {
    const { state, read } = createState();
    const store = new SettingsStore(state, t);
    let notified = false;
    store.onDidChange(() => (notified = true));

    const result = await store.set('gpt.temperature', 3);

    assert.strictEqual(result.ok, false);
    assert.strictEqual(read(SETTINGS_STATE_KEY), undefined);
    assert.strictEqual(notified, false);
  });

  test('设为与默认值相同时删除覆盖值，继续跟随默认值', async () => {
    const { state, read } = createState();
    const store = new SettingsStore(state, t);
    await store.set('promptPrefix.explain', 'Mine');
    await store.set('promptPrefix.explain', 'T(chatgpt.promptPrefix.explain.default)');
    assert.deepStrictEqual(read(SETTINGS_STATE_KEY), {});
    assert.strictEqual(store.isModified('promptPrefix.explain'), false);
  });

  test('reset 恢复默认值', async () => {
    const store = new SettingsStore(createState().state, t);
    await store.set('gpt.model', 'gpt-5.5');
    await store.reset('gpt.model');
    assert.strictEqual(store.get('gpt.model'), 'gpt-6-luna');
  });

  test('重置时通知设置页恢复当前语言的默认值', async () => {
    const store = new SettingsStore(createState().state, t);
    const key = 'promptPrefix.explain';
    await store.set(key, 'Mine');
    const changes: SettingChange[] = [];
    store.onDidChange((change) => changes.push(change));
    await store.reset(key);
    assert.deepStrictEqual(changes, [{ key, value: t('chatgpt.promptPrefix.explain.default') }]);
  });

  test('本机设置保存在单独的 key，不随普通设置同步', async () => {
    const { state, read } = createState();
    const store = new SettingsStore(state, t);
    await store.set('sync.enabled', false);
    assert.deepStrictEqual(read(LOCAL_SETTINGS_STATE_KEY), { 'sync.enabled': false });
    assert.strictEqual(read(SETTINGS_STATE_KEY), undefined);
  });

  test('存储里的值损坏时回退到默认值', () => {
    const { state } = createState({
      // 'gpt-4o-mini' 是旧版本保存的、已移出列表的模型
      [SETTINGS_STATE_KEY]: { 'gpt.maxTokens': 'abc', 'gpt.model': 'gpt-4o-mini' },
    });
    const store = new SettingsStore(state, t);
    assert.strictEqual(store.get('gpt.maxTokens'), 4096);
    assert.strictEqual(store.get('gpt.model'), 'gpt-6-luna');
  });

  test('importMissing 只填充缺失项，跳过无效值和默认值，不通知', async () => {
    const { state, read } = createState({ [SETTINGS_STATE_KEY]: { 'gpt.model': 'gpt-5.5' } });
    const store = new SettingsStore(state, t);
    let notified = false;
    store.onDidChange(() => (notified = true));

    const imported = await store.importMissing({
      'gpt.model': 'gpt-6-luna',
      'gpt.maxTokens': 1000,
      'gpt.temperature': 0.2,
      'gpt.reasoningEffort': 'max',
      'unknown.key': 1,
    });

    assert.deepStrictEqual(imported, ['gpt.maxTokens']);
    assert.deepStrictEqual(read(SETTINGS_STATE_KEY), {
      'gpt.model': 'gpt-5.5',
      'gpt.maxTokens': 1000,
    });
    assert.strictEqual(notified, false);
  });

  test('取消订阅后不再通知', async () => {
    const store = new SettingsStore(createState().state, t);
    let count = 0;
    const subscription = store.onDidChange(() => count++);
    await store.set('gpt.maxTokens', 10);
    subscription.dispose();
    await store.set('gpt.maxTokens', 20);
    assert.strictEqual(count, 1);
  });

  test('模型可以保存为获取到的模型；列表里不再有时回退到默认模型', async () => {
    let fetched = ['deepseek-chat'];
    const store = new SettingsStore(createState().state, t, (key) =>
      key === 'gpt.model' ? fetched : [],
    );
    assert.deepStrictEqual(await store.set('gpt.model', 'deepseek-chat'), {
      ok: true,
      value: 'deepseek-chat',
    });
    assert.strictEqual(store.get('gpt.model'), 'deepseek-chat');
    fetched = [];
    assert.strictEqual(store.get('gpt.model'), 'gpt-6-luna');
  });

  test('未知设置项抛出错误', () => {
    const store = new SettingsStore(createState().state, t);
    assert.throws(() => store.get('nope'), /Unknown setting/);
  });
});
