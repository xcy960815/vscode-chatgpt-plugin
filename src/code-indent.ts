/**
 * 代码缩进工具：把 AI 生成的代码块对齐到目标位置的缩进。
 * 纯函数，不依赖 vscode API，便于单元测试。
 */

/** 缩进风格，对应编辑器的 insertSpaces / tabSize */
export interface IndentStyle {
  insertSpaces: boolean;
  tabSize: number;
}

/** 计算行首空白占用的列数（tab 对齐到下一个制表位） */
export function indentWidth(line: string, tabSize: number): number {
  let cols = 0;
  for (const ch of line) {
    if (ch === ' ') {
      cols++;
    } else if (ch === '\t') {
      cols += tabSize - (cols % tabSize);
    } else {
      break;
    }
  }
  return cols;
}

/** 按缩进风格生成指定列数的缩进字符串 */
function makeIndent(cols: number, style: IndentStyle): string {
  if (style.insertSpaces) {
    return ' '.repeat(cols);
  }
  return '\t'.repeat(Math.floor(cols / style.tabSize)) + ' '.repeat(cols % style.tabSize);
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/**
 * 把代码块整体对齐到 targetCols：
 * 1. 平移：首个非空行的缩进变为 targetCols，其余行保持相对缩进（允许比首行更浅，例如以 `}` 结尾的片段）。
 * 2. 换算缩进单位：AI 代码的缩进单位是 2 或 4、且与编辑器 tabSize 不同时，按比例换算相对缩进
 *    （例如 AI 用 2 空格、项目用 4 空格）。存在对齐括号等非整齐缩进时（单位为 1）不换算。
 * 3. 统一风格：用编辑器的 insertSpaces 重新生成缩进，tab / 空格混用会被统一。
 * 空白行统一输出为空字符串。
 */
export function alignIndentation(
  lines: string[],
  targetCols: number,
  style: IndentStyle,
): string[] {
  const widths = lines.filter((l) => l.trim().length > 0).map((l) => indentWidth(l, style.tabSize));
  if (widths.length === 0) {
    return lines;
  }

  const minCols = Math.min(...widths);
  const unit = widths.reduce((g, w) => (w > minCols ? gcd(g, w - minCols) : g), 0);
  const ratio = (unit === 2 || unit === 4) && unit !== style.tabSize ? style.tabSize / unit : 1;
  const scale = (cols: number) => Math.round((cols - minCols) * ratio);
  const offset = targetCols - scale(widths[0]);

  return lines.map((line) => {
    if (line.trim().length === 0) {
      return '';
    }
    const cols = Math.max(0, offset + scale(indentWidth(line, style.tabSize)));
    return makeIndent(cols, style) + line.trimStart();
  });
}
