import * as assert from 'assert';
import { buildQuestion, hasUnclosedCodeFence } from '../../prompt-builder';

suite('prompt-builder: buildQuestion', () => {
  test('没有代码时原样返回问题', () => {
    assert.strictEqual(buildQuestion('hello'), 'hello');
  });

  test('附带语言和文件名', () => {
    assert.strictEqual(
      buildQuestion('Explain', 'const a = 1;', 'typescript', 'a.ts'),
      'Explain\n\n[language: typescript, file: a.ts] ```typescript\nconst a = 1;\n```',
    );
  });

  test('只有代码时不加前缀', () => {
    assert.strictEqual(buildQuestion('Q', 'x'), 'Q\n\n```\nx\n```');
  });
});

suite('prompt-builder: hasUnclosedCodeFence', () => {
  test('代码块未闭合', () => {
    assert.strictEqual(hasUnclosedCodeFence('see ```js\nconst a'), true);
  });

  test('代码块已闭合或没有代码块', () => {
    assert.strictEqual(hasUnclosedCodeFence('```js\nconst a\n```'), false);
    assert.strictEqual(hasUnclosedCodeFence('plain text'), false);
  });
});
