import * as assert from 'assert';
import { IndentStyle } from '../../code-indent';
import { mergeAiIntoDocument } from '../../code-merge';

const spaces4: IndentStyle = { insertSpaces: true, tabSize: 4 };
const tabs4: IndentStyle = { insertSpaces: false, tabSize: 4 };

const doc = [
  'class A {',
  '    foo() {',
  '        if (x) {',
  '            a();',
  '        }',
  '        b();',
  '    }',
  '',
  '    bar() {',
  '        c();',
  '    }',
  '}',
].join('\n');

suite('code-merge: mergeAiIntoDocument', () => {
  test('按首尾锚点替换方法，跳过内层的 }，并对齐缩进', () => {
    const ai = ['foo() {', '  if (x) {', '    a2();', '  }', '  b2();', '}'].join('\n');
    assert.strictEqual(
      mergeAiIntoDocument(doc, ai, spaces4),
      doc.replace('a();', 'a2();').replace('b();', 'b2();'),
    );
  });

  test('tab 缩进的文件', () => {
    const tabDoc = doc.replace(/ {4}/g, '\t');
    assert.strictEqual(
      mergeAiIntoDocument(tabDoc, 'bar() {\n  c2();\n}', tabs4),
      tabDoc.replace('c();', 'c2();'),
    );
  });

  test('保留原文件的 CRLF 换行', () => {
    const result = mergeAiIntoDocument(doc.replace(/\n/g, '\r\n'), 'bar() {\n  c2();\n}', spaces4);
    assert.ok(!/[^\r]\n/.test(result), '不应出现单独的 \\n');
    assert.ok(result.includes('        c2();'));
  });

  test('找不到锚点时用 AI 代码整体替换', () => {
    assert.strictEqual(mergeAiIntoDocument('a\nb', 'zzz', spaces4), 'zzz');
  });

  test('AI 代码明显比原文长时视为全文重写', () => {
    assert.strictEqual(mergeAiIntoDocument('a', 'x\ny', spaces4), 'x\ny');
  });
});
