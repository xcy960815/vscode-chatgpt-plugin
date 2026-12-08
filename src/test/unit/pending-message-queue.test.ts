import * as assert from 'assert';
import { PendingMessageQueue } from '../../pending-message-queue';

interface Msg {
  type: string;
  id?: string;
  value?: string;
}

suite('PendingMessageQueue', () => {
  test('按顺序取出并清空', () => {
    const queue = new PendingMessageQueue<Msg>();
    queue.push({ type: 'a' });
    queue.push({ type: 'b' });
    assert.deepStrictEqual(queue.drain(), [{ type: 'a' }, { type: 'b' }]);
    assert.strictEqual(queue.size, 0);
    assert.deepStrictEqual(queue.drain(), []);
  });

  test('同一条流式回答只保留最新快照，并保持原来的位置', () => {
    const queue = new PendingMessageQueue<Msg>();
    queue.push({ type: 'add-question', value: 'Q' });
    queue.push({ type: 'add-answer', id: '1', value: 'h' });
    queue.push({ type: 'show-in-progress' });
    queue.push({ type: 'add-answer', id: '1', value: 'hello' });
    assert.deepStrictEqual(queue.drain(), [
      { type: 'add-question', value: 'Q' },
      { type: 'add-answer', id: '1', value: 'hello' },
      { type: 'show-in-progress' },
    ]);
  });

  test('不同回答、其他类型的消息不合并', () => {
    const queue = new PendingMessageQueue<Msg>();
    queue.push({ type: 'add-answer', id: '1' });
    queue.push({ type: 'add-answer', id: '2' });
    queue.push({ type: 'load-history' });
    queue.push({ type: 'load-history' });
    assert.strictEqual(queue.size, 4);
  });

  test('超出上限时丢弃最早的消息', () => {
    const queue = new PendingMessageQueue<Msg>(3);
    ['1', '2', '3', '4', '5'].forEach((value) => queue.push({ type: 'x', value }));
    assert.deepStrictEqual(
      queue.drain().map((m) => m.value),
      ['3', '4', '5'],
    );
  });

  test('clear 清空队列', () => {
    const queue = new PendingMessageQueue<Msg>();
    queue.push({ type: 'a' });
    queue.clear();
    assert.strictEqual(queue.size, 0);
  });
});
