import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import {
  buildSettingsView,
  collectLegacySettings,
  getSettingDef,
  LAYOUT,
  maskApiKey,
  SettingDef,
  SETTINGS,
  validateSetting,
} from '../../settings/schema';

const def = (key: string): SettingDef => {
  const d = getSettingDef(key);
  assert.ok(d, `missing setting ${key}`);
  return d;
};

suite('settings schema: 定义与布局', () => {
  test('每个设置项在页面布局中恰好出现一次，布局里没有未定义的项', () => {
    const inLayout = buildSettingsView((key) => key)
      .flatMap((category) => category.groups.flatMap((group) => group.items))
      .flatMap((item) => (item.kind === 'setting' ? [item.key] : []));
    assert.deepStrictEqual([...inLayout].sort(), SETTINGS.map((d) => d.key).sort());
  });

  test('key 不重复', () => {
    const keys = SETTINGS.map((d) => d.key);
    assert.strictEqual(new Set(keys).size, keys.length);
  });

  test('非翻译默认值都能通过自身的校验', () => {
    for (const d of SETTINGS.filter((s) => !s.defaultI18nKey)) {
      const result = validateSetting(d, d.default);
      assert.ok(result.ok, `${d.key} 的默认值无效`);
    }
  });

  test('设置页用到的文案在中英文语言包里都存在', () => {
    const root = path.resolve(__dirname, '../../..');
    const en = JSON.parse(fs.readFileSync(path.join(root, 'package.nls.json'), 'utf-8'));
    const zh = JSON.parse(fs.readFileSync(path.join(root, 'package.nls.zh-cn.json'), 'utf-8'));
    const keys = new Set<string>();
    for (const d of SETTINGS) {
      [d.labelKey, d.descriptionKey, d.defaultI18nKey, ...Object.values(d.optionLabelKeys ?? {})]
        .filter((k): k is string => !!k)
        .forEach((k) => keys.add(k));
    }
    for (const c of LAYOUT) {
      keys.add(c.titleKey);
      keys.add(c.descriptionKey);
      c.groups.forEach((g) => keys.add(g.titleKey));
    }
    // 所有 chatgpt.settings.* 文案（含设置页界面、错误提示）中英文必须成对出现
    Object.keys(en)
      .concat(Object.keys(zh))
      .filter((k) => k.startsWith('chatgpt.settings.'))
      .forEach((k) => keys.add(k));
    const missing = [...keys].filter((k) => !(k in en) || !(k in zh));
    assert.deepStrictEqual(missing, []);
  });

  test('buildSettingsView 翻译标题、说明和选项', () => {
    const view = buildSettingsView((k) => `T(${k})`);
    const model = view.find((c) => c.id === 'model');
    assert.strictEqual(model?.title, 'T(chatgpt.settings.category.model.title)');
    const effort = model?.groups
      .flatMap((g) => g.items)
      .find((i) => i.kind === 'setting' && i.key === 'gpt.reasoningEffort');
    assert.ok(effort && effort.kind === 'setting');
    assert.deepStrictEqual(effort.options?.[0], {
      value: 'low',
      label: 'T(chatgpt.settings.item.gpt.reasoningEffort.option.low)',
    });
    const modelOption = model?.groups[0].items[0];
    assert.ok(modelOption && modelOption.kind === 'setting');
    assert.deepStrictEqual(modelOption.options?.[0], {
      value: 'gpt-6.2-astra',
      label: 'gpt-6.2-astra',
    });
  });
});

suite('settings schema: validateSetting', () => {
  test('boolean / enum', () => {
    assert.deepStrictEqual(validateSetting(def('response.autoScroll'), false), {
      ok: true,
      value: false,
    });
    assert.strictEqual(validateSetting(def('response.autoScroll'), 'true').ok, false);
    assert.strictEqual(validateSetting(def('gpt.reasoningEffort'), 'high').ok, true);
    assert.strictEqual(validateSetting(def('gpt.reasoningEffort'), 'max').ok, false);
  });

  test('数字：接受字符串、检查整数和范围', () => {
    assert.deepStrictEqual(validateSetting(def('gpt.maxTokens'), ' 2048 '), {
      ok: true,
      value: 2048,
    });
    assert.deepStrictEqual(validateSetting(def('gpt.maxTokens'), ''), {
      ok: false,
      error: 'chatgpt.settings.error.number',
      params: undefined,
    });
    assert.strictEqual(
      (validateSetting(def('gpt.maxTokens'), 1.5) as { error: string }).error,
      'chatgpt.settings.error.integer',
    );
    assert.deepStrictEqual(validateSetting(def('gpt.maxTokens'), 0), {
      ok: false,
      error: 'chatgpt.settings.error.min',
      params: { min: 1 },
    });
    assert.deepStrictEqual(validateSetting(def('gpt.temperature'), 0), { ok: true, value: 0 });
    assert.deepStrictEqual(validateSetting(def('gpt.temperature'), 2.5), {
      ok: false,
      error: 'chatgpt.settings.error.max',
      params: { max: 2 },
    });
  });

  test('模型：接受内置列表和获取到的模型，其他模型给出专门的提示', () => {
    const fetched = () => ['deepseek-chat'];
    assert.strictEqual(validateSetting(def('gpt.model'), 'gpt-6-luna').ok, true);
    assert.deepStrictEqual(validateSetting(def('gpt.model'), 'deepseek-chat', fetched), {
      ok: true,
      value: 'deepseek-chat',
    });
    assert.strictEqual(
      (validateSetting(def('gpt.model'), 'deepseek-chat') as { error: string }).error,
      'chatgpt.settings.error.notInModelList',
    );
    // 其他下拉框不接受运行时选项
    assert.strictEqual(
      validateSetting(def('gpt.reasoningMode'), 'deepseek-chat', fetched).ok,
      false,
    );
  });

  test('单行文本去掉首尾空白，多行文本保留原样', () => {
    assert.deepStrictEqual(validateSetting(def('gpt.customModel'), '  my-model '), {
      ok: true,
      value: 'my-model',
    });
    assert.deepStrictEqual(validateSetting(def('gpt.systemMessage'), '  line1\n  line2\n'), {
      ok: true,
      value: '  line1\n  line2\n',
    });
  });

  test('必填的内置 Prompt 不能为空，自定义 Prompt 可以为空', () => {
    assert.strictEqual(
      (validateSetting(def('promptPrefix.explain'), '  \n') as { error: string }).error,
      'chatgpt.settings.error.required',
    );
    assert.strictEqual(validateSetting(def('promptPrefix.customPrompt1'), '').ok, true);
  });

  test('API 地址：允许为空，必须是 http(s)，去掉末尾的 /', () => {
    assert.deepStrictEqual(validateSetting(def('gpt.apiBaseUrl'), ''), { ok: true, value: '' });
    assert.deepStrictEqual(validateSetting(def('gpt.apiBaseUrl'), 'https://example.com/v1/'), {
      ok: true,
      value: 'https://example.com/v1',
    });
    assert.strictEqual(
      (validateSetting(def('gpt.apiBaseUrl'), 'ftp://example.com') as { error: string }).error,
      'chatgpt.settings.error.url',
    );
  });
});

suite('settings schema: collectLegacySettings', () => {
  const reader = (values: Record<string, unknown>) => (key: string) => values[key];

  test('迁移有效值，跳过无效值和本机设置', () => {
    const result = collectLegacySettings(
      reader({
        'chatgpt.gpt.model': 'gpt-5.5',
        'chatgpt.gpt.temperature': 0,
        'chatgpt.gpt.maxTokens': -1,
        'chatgpt.promptPrefix.explain': 'Explain briefly',
        'chatgpt.promptPrefix.explain-enabled': false,
        'chatgpt.sync.enabled': false,
      }),
    );
    assert.deepStrictEqual(result.values, {
      'gpt.model': 'gpt-5.5',
      'gpt.temperature': 0,
      'promptPrefix.explain': 'Explain briefly',
      'promptPrefix.explain-enabled': false,
    });
    assert.deepStrictEqual(result.skipped, ['gpt.maxTokens']);
  });

  test('旧的默认 API 地址（缺少 /v1）不迁移，自定义地址保留', () => {
    assert.deepStrictEqual(
      collectLegacySettings(reader({ 'chatgpt.gpt.apiBaseUrl': 'https://api.openai.com/' })).values,
      {},
    );
    assert.deepStrictEqual(
      collectLegacySettings(reader({ 'chatgpt.gpt.apiBaseUrl': 'https://proxy.example.com/v1' }))
        .values,
      { 'gpt.apiBaseUrl': 'https://proxy.example.com/v1' },
    );
  });

  test('已下线的旧模型不迁移，改用默认模型', () => {
    const result = collectLegacySettings(
      reader({ 'chatgpt.gpt.model': 'gpt-4o-mini', 'chatgpt.gpt.customModel': 'O1-MINI ' }),
    );
    assert.deepStrictEqual(result.values, {});
    assert.deepStrictEqual(result.skipped, ['gpt.model', 'gpt.customModel']);
  });

  test('其他不在列表里的模型转为自定义模型名', () => {
    assert.deepStrictEqual(
      collectLegacySettings(reader({ 'chatgpt.gpt.model': 'deepseek-chat' })).values,
      { 'gpt.customModel': 'deepseek-chat' },
    );
    const withCustom = collectLegacySettings(
      reader({ 'chatgpt.gpt.model': 'deepseek-chat', 'chatgpt.gpt.customModel': 'my-model' }),
    );
    assert.deepStrictEqual(withCustom.values, { 'gpt.customModel': 'my-model' });
    assert.deepStrictEqual(withCustom.skipped, ['gpt.model']);
  });
});

suite('settings schema: maskApiKey', () => {
  test('只显示首尾几位', () => {
    assert.strictEqual(maskApiKey(''), '');
    assert.strictEqual(maskApiKey('short'), '•••••');
    assert.strictEqual(maskApiKey('sk-proj-1234567890abcd'), 'sk-…abcd');
  });
});
