import * as assert from 'assert';
import type * as vscode from 'vscode';
import { Conversation, ConversationStore, lastActiveAt } from '../../conversation-store';

const STORAGE_KEY = 'chatgpt-conversations';

/**
 * 内存版 globalState：读写都做深拷贝，模拟真实存储。
 * 时钟每次调用递增 1，保证每次保存的 updatedAt 都不同、排序可预测。
 */
function createStore(seed?: Conversation[]): ConversationStore {
  const data = new Map<string, string>();
  if (seed) {
    data.set(STORAGE_KEY, JSON.stringify(seed));
  }
  const globalState = {
    get: <T>(key: string, defaultValue?: T): T | undefined => {
      const raw = data.get(key);
      return raw === undefined ? defaultValue : (JSON.parse(raw) as T);
    },
    update: async (key: string, value: unknown) => {
      if (value === undefined) {
        data.delete(key);
      } else {
        data.set(key, JSON.stringify(value));
      }
    },
  };
  let clock = 1000;
  return new ConversationStore(
    { globalState } as unknown as vscode.ExtensionContext,
    () => ++clock,
  );
}

const conversation = (id: string, createdAt: number, firstMessage = 'hello'): Conversation => ({
  id,
  title: '',
  createdAt,
  messages: [
    { role: 'user', content: firstMessage },
    { role: 'assistant', content: 'hi' },
  ],
});

const ids = (store: ConversationStore) => store.getAll().map((c) => c.id);

suite('ConversationStore', () => {
  test('用第一条用户消息生成标题，超过 30 字截断', async () => {
    const store = createStore();
    await store.save(conversation('a', 1, 'x'.repeat(31)));
    await store.save(conversation('b', 2, 'y'.repeat(30)));
    assert.strictEqual(store.getById('a')?.title, 'x'.repeat(30) + '...');
    assert.strictEqual(store.getById('b')?.title, 'y'.repeat(30));
  });

  test('已有标题不会被覆盖', async () => {
    const store = createStore();
    await store.save({ ...conversation('a', 1), title: 'Keep' });
    assert.strictEqual(store.getById('a')?.title, 'Keep');
  });

  test('保存时写入 updatedAt', async () => {
    const store = createStore();
    await store.save(conversation('a', 1));
    assert.strictEqual(store.getById('a')?.updatedAt, 1001);
  });

  test('按最近活动时间倒序返回，而不是创建时间', async () => {
    const store = createStore();
    await store.save(conversation('c1', 1));
    await store.save(conversation('c3', 3));
    await store.save(conversation('c2', 2));
    assert.deepStrictEqual(ids(store), ['c2', 'c3', 'c1']);

    // 在旧对话里继续聊（再次保存）会把它移到最前
    await store.save({ ...conversation('c1', 1), title: 'hello' });
    assert.deepStrictEqual(ids(store), ['c1', 'c2', 'c3']);
  });

  test('旧数据没有 updatedAt 时按 createdAt 排序', () => {
    const store = createStore([
      conversation('old1', 1),
      conversation('old3', 3),
      conversation('old2', 2),
    ]);
    assert.deepStrictEqual(ids(store), ['old3', 'old2', 'old1']);
    assert.strictEqual(lastActiveAt(conversation('x', 5)), 5);
  });

  test('相同 id 更新而不是新增', async () => {
    const store = createStore();
    await store.save(conversation('a', 1, 'first'));
    await store.save({ ...conversation('a', 1, 'second'), title: 'first' });
    assert.strictEqual(store.getAll().length, 1);
    assert.strictEqual(store.getById('a')?.messages[0].content, 'second');
  });

  test('超过 20 条时删除最久没用的，而不是最早创建的', async () => {
    const store = createStore();
    for (let i = 1; i <= 20; i++) {
      await store.save(conversation(`c${i}`, i));
    }
    // c1 创建得最早，但刚刚又用过
    await store.save({ ...conversation('c1', 1), title: 'hello' });
    await store.save(conversation('c21', 21));

    assert.strictEqual(store.getAll().length, 20);
    assert.ok(store.getById('c1'), '最近用过的旧对话应保留');
    assert.strictEqual(store.getById('c2'), undefined, '最久没用的 c2 应被删除');
    assert.ok(store.getById('c21'));
  });

  test('新数据与旧数据混合时也按最近活动时间淘汰', async () => {
    const seed = Array.from({ length: 20 }, (_, i) => conversation(`old${i + 1}`, i + 1));
    const store = createStore(seed);
    await store.save(conversation('new', 100));
    assert.strictEqual(store.getAll().length, 20);
    assert.strictEqual(store.getById('old1'), undefined);
    assert.strictEqual(ids(store)[0], 'new');
  });

  test('touch：移到最前并更新 updatedAt，不修改内容', async () => {
    const store = createStore();
    await store.save(conversation('a', 1, 'first'));
    await store.save(conversation('b', 2));
    assert.deepStrictEqual(ids(store), ['b', 'a']);

    await store.touch('a');

    assert.deepStrictEqual(ids(store), ['a', 'b']);
    const a = store.getById('a');
    assert.strictEqual(a?.updatedAt, 1003);
    assert.strictEqual(a?.title, 'first');
    assert.strictEqual(a?.messages.length, 2);
  });

  test('touch：旧数据（没有 updatedAt）打开后也会移到最前', async () => {
    const store = createStore([conversation('old1', 1), conversation('old2', 2)]);
    await store.touch('old1');
    assert.deepStrictEqual(ids(store), ['old1', 'old2']);
  });

  test('touch：打开过的旧对话在超出上限时不会被删除', async () => {
    const store = createStore();
    for (let i = 1; i <= 20; i++) {
      await store.save(conversation(`c${i}`, i));
    }
    await store.touch('c1');
    await store.save(conversation('c21', 21));
    assert.ok(store.getById('c1'));
    assert.strictEqual(store.getById('c2'), undefined);
  });

  test('touch：不存在的 id 什么也不做', async () => {
    const store = createStore();
    await store.save(conversation('a', 1));
    await store.touch('missing');
    assert.deepStrictEqual(ids(store), ['a']);
    assert.strictEqual(store.getById('a')?.updatedAt, 1001);
  });

  test('删除和清空', async () => {
    const store = createStore();
    await store.save(conversation('a', 1));
    await store.save(conversation('b', 2));
    await store.delete('a');
    assert.deepStrictEqual(ids(store), ['b']);
    await store.clearAll();
    assert.deepStrictEqual(store.getAll(), []);
  });
});
