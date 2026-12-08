import * as assert from 'assert';
import { computeReplacement, TextReplacement } from '../../text-replace';

const apply = (original: string, r: TextReplacement) =>
  original.slice(0, r.start) + r.text + original.slice(r.end);

suite('text-replace: computeReplacement', () => {
  test('只替换真正变化的部分', () => {
    assert.deepStrictEqual(computeReplacement('const a = 1;', 'const a = 2;'), {
      start: 10,
      end: 11,
      text: '2',
    });
  });

  test('内容相同时替换为空', () => {
    assert.deepStrictEqual(computeReplacement('abc', 'abc'), { start: 3, end: 3, text: '' });
  });

  test('全部删除', () => {
    assert.deepStrictEqual(computeReplacement('abc', ''), { start: 0, end: 3, text: '' });
  });

  test('CRLF 文件中插入一行', () => {
    assert.deepStrictEqual(computeReplacement('a\r\nc', 'a\r\nb\r\nc'), {
      start: 3,
      end: 3,
      text: 'b\r\n',
    });
  });

  test('边界不会落在 \\r 和 \\n 之间', () => {
    assert.deepStrictEqual(computeReplacement('l1\r\nl2', 'l1\r\r\nl2'), {
      start: 2,
      end: 2,
      text: '\r',
    });
  });

  test('边界不会落在 emoji（UTF-16 代理对）中间', () => {
    assert.deepStrictEqual(computeReplacement("x = '😀';", "x = '😁';"), {
      start: 5,
      end: 7,
      text: '😁',
    });
  });

  test('替换结果总能还原出目标文本', () => {
    const cases: [string, string][] = [
      ['', 'abc'],
      ['abc', 'abc'],
      ['aaa', 'aa'],
      ['line1\nline2\n', 'line1\nnew\nline2\n'],
      ['a\r\nb\r\nc', 'a\r\nc'],
      ["s = '😀a';", "s = '😀b';"],
    ];
    for (const [original, modified] of cases) {
      assert.strictEqual(apply(original, computeReplacement(original, modified)), modified);
    }
  });
});
