/**
 * 计算把 original 变成 modified 所需的最小单段替换（去掉公共前缀和公共后缀）。
 * 只替换真正变化的区域，文档其余部分的光标、断点、折叠等状态不受影响。
 * 纯函数，不依赖 vscode API，便于单元测试。
 */
export interface TextReplacement {
  /** original 中被替换区域的起始偏移（含） */
  start: number;
  /** original 中被替换区域的结束偏移（不含） */
  end: number;
  /** 替换成的新文本 */
  text: string;
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

export function computeReplacement(original: string, modified: string): TextReplacement {
  const minLength = Math.min(original.length, modified.length);
  let start = 0;
  while (start < minLength && original.charCodeAt(start) === modified.charCodeAt(start)) {
    start++;
  }
  // 边界不落在 CRLF 或 UTF-16 代理对中间
  while (
    start > 0 &&
    (original[start - 1] === '\r' || isHighSurrogate(original.charCodeAt(start - 1)))
  ) {
    start--;
  }

  let endOriginal = original.length;
  let endModified = modified.length;
  while (
    endOriginal > start &&
    endModified > start &&
    original.charCodeAt(endOriginal - 1) === modified.charCodeAt(endModified - 1)
  ) {
    endOriginal--;
    endModified--;
  }
  while (
    endOriginal < original.length &&
    ((original[endOriginal] === '\n' && original[endOriginal - 1] === '\r') ||
      isLowSurrogate(original.charCodeAt(endOriginal)))
  ) {
    endOriginal++;
    endModified++;
  }

  return { start, end: endOriginal, text: modified.slice(start, endModified) };
}
