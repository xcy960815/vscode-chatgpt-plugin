import * as assert from 'assert';
import { alignIndentation, indentWidth, IndentStyle } from '../../code-indent';

const spaces4: IndentStyle = { insertSpaces: true, tabSize: 4 };
const tabs4: IndentStyle = { insertSpaces: false, tabSize: 4 };

suite('code-indent: indentWidth', () => {
  test('统计行首空格的列数', () => {
    assert.strictEqual(indentWidth('    x', 4), 4);
    assert.strictEqual(indentWidth('x', 4), 0);
    assert.strictEqual(indentWidth('', 4), 0);
  });

  test('tab 对齐到下一个制表位', () => {
    assert.strictEqual(indentWidth('\t  x', 4), 6);
    assert.strictEqual(indentWidth('  \tx', 4), 4);
  });
});

suite('code-indent: alignIndentation', () => {
  test('平移到目标缩进，并把 2 空格换算为编辑器的 4 空格', () => {
    assert.deepStrictEqual(alignIndentation(['foo() {', '  a();', '}'], 4, spaces4), [
      '    foo() {',
      '        a();',
      '    }',
    ]);
  });

  test('tab 风格的编辑器生成 tab 缩进', () => {
    assert.deepStrictEqual(alignIndentation(['bar() {', '  c2();', '}'], 4, tabs4), [
      '\tbar() {',
      '\t\tc2();',
      '\t}',
    ]);
  });

  test('非整齐缩进（按括号对齐）只平移、不换算', () => {
    assert.deepStrictEqual(alignIndentation(['call(a,', '     b);'], 8, spaces4), [
      '        call(a,',
      '             b);',
    ]);
  });

  test('允许比首行更浅的行（以 } 结尾的片段）', () => {
    assert.deepStrictEqual(alignIndentation(['        x();', '    }'], 4, spaces4), [
      '    x();',
      '}',
    ]);
  });

  test('空白行输出为空字符串', () => {
    assert.deepStrictEqual(alignIndentation(['a() {', '   ', '  b();', '}'], 0, spaces4), [
      'a() {',
      '',
      '    b();',
      '}',
    ]);
  });

  test('缩进不会变成负数', () => {
    assert.deepStrictEqual(alignIndentation(['    a', 'b'], 0, spaces4), ['a', 'b']);
  });

  test('全是空白行时原样返回', () => {
    assert.deepStrictEqual(alignIndentation(['', '  '], 4, spaces4), ['', '  ']);
  });
});
