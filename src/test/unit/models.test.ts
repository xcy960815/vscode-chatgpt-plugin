import * as assert from 'assert';
import {
  DEFAULT_MODEL,
  filterChatModels,
  getContextWindow,
  isReasoningModel,
  isRetiredModel,
  MODEL_OPTIONS,
  parseShutdownDate,
  resolveReasoning,
} from '../../models';

suite('models', () => {
  test('默认模型在列表里，列表里没有已下线的模型', () => {
    assert.ok(MODEL_OPTIONS.includes(DEFAULT_MODEL));
    assert.deepStrictEqual(MODEL_OPTIONS.filter(isRetiredModel), []);
  });

  test('GPT-5 及之后、o 系列都是推理模型', () => {
    for (const model of [...MODEL_OPTIONS, 'o3', 'GPT-6-LUNA', 'gpt-10']) {
      assert.strictEqual(isReasoningModel(model), true, model);
    }
  });

  test('其他模型不是推理模型', () => {
    for (const model of ['gpt-4o', 'gpt-4.1', 'deepseek-chat', 'qwen-max', '']) {
      assert.strictEqual(isReasoningModel(model), false, model);
    }
  });

  test('识别已下线的模型，忽略大小写和首尾空白', () => {
    assert.strictEqual(isRetiredModel(' GPT-4o-Mini '), true);
    assert.strictEqual(isRetiredModel('o3'), true);
    assert.strictEqual(isRetiredModel('gpt-6-luna'), false);
    assert.strictEqual(isRetiredModel('deepseek-chat'), false);
  });

  test('上下文窗口：列表中的模型 1,050,000，其他按 128K', () => {
    assert.strictEqual(getContextWindow('gpt-6.2-sol'), 1_050_000);
    assert.strictEqual(getContextWindow('gpt-5.5'), 1_050_000);
    assert.strictEqual(getContextWindow('deepseek-chat'), 128_000);
  });

  test('resolveReasoning：自动时按模型名判断，也可以强制指定', () => {
    assert.strictEqual(resolveReasoning('deepseek-chat', 'auto'), false);
    assert.strictEqual(resolveReasoning('gpt-6-luna', 'auto'), true);
    assert.strictEqual(resolveReasoning('deepseek-reasoner', 'on'), true);
    assert.strictEqual(resolveReasoning('o3-compatible-chat', 'off'), false);
  });

  test('parseShutdownDate：秒、毫秒、数字字符串和日期字符串', () => {
    assert.strictEqual(parseShutdownDate(1799884800), '2027-01-14');
    assert.strictEqual(parseShutdownDate(1799884800000), '2027-01-14');
    assert.strictEqual(parseShutdownDate('1799884800'), '2027-01-14');
    assert.strictEqual(parseShutdownDate('2027-01-14T00:00:00Z'), '2027-01-14');
    assert.strictEqual(parseShutdownDate(undefined), undefined);
    assert.strictEqual(parseShutdownDate(0), undefined);
    assert.strictEqual(parseShutdownDate('soon'), undefined);
  });

  test('filterChatModels：过滤非对话模型、去重、排序，并读取下线日期', () => {
    const result = filterChatModels([
      { id: 'gpt-6-luna' },
      { id: 'text-embedding-3-large' },
      { id: 'whisper-1' },
      { id: 'gpt-4o-mini-tts' },
      { id: 'gpt-image-2' },
      { id: 'gpt-realtime-2.1' },
      { id: 'omni-moderation-latest' },
      { id: 'gpt-4o', shutdown_date: 1799884800 },
      { id: 'deepseek-chat' },
      { id: 'gpt-6-luna' },
      { id: '' },
    ]);
    assert.deepStrictEqual(result, [
      { id: 'deepseek-chat' },
      { id: 'gpt-4o', shutdownDate: '2027-01-14' },
      { id: 'gpt-6-luna' },
    ]);
  });
});
