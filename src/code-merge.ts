import { alignIndentation, indentWidth, IndentStyle } from './code-indent';

/**
 * 将 AI 代码智能合并到原始文档中。
 * 策略：用 AI 代码的首尾非空行作为锚点，在原文中定位替换区域，
 * 并把 AI 代码的缩进对齐到首锚点所在行。
 * 若无法定位，则直接用 AI 代码替换全文（保守降级，不调整缩进）。
 */
export function mergeAiIntoDocument(fullText: string, aiCode: string, style: IndentStyle): string {
  const indentOf = (line: string) => indentWidth(line, style.tabSize);
  // 保留原文件的换行风格（CRLF / LF），避免合并后出现混合换行
  const eol = fullText.includes('\r\n') ? '\r\n' : '\n';
  const aiLines = aiCode.split(/\r?\n/);
  const docLines = fullText.split(/\r?\n/);
  const aiWhole = aiLines.join(eol);

  // AI 代码显著比原文长 → 视为全文重写
  if (aiLines.length > docLines.length * 1.5) {
    return aiWhole;
  }

  // 提取 AI 代码首尾非空行作为锚点
  const firstAiIdx = aiLines.findIndex((l) => l.trim().length > 0);
  let lastAiIdx = -1;
  for (let i = aiLines.length - 1; i >= 0; i--) {
    if (aiLines[i].trim().length > 0) {
      lastAiIdx = i;
      break;
    }
  }
  if (firstAiIdx === -1 || lastAiIdx === -1) {
    return aiWhole;
  }

  const firstLine = aiLines[firstAiIdx];
  const lastLine = aiLines[lastAiIdx];
  const firstIdx = docLines.findIndex((l) => l.trim() === firstLine.trim());
  if (firstIdx === -1) {
    return aiWhole;
  }

  // 先把 AI 代码对齐到首锚点所在行的缩进，后续的缩进比较与最终合并都基于对齐后的代码
  const alignedLines = alignIndentation(aiLines, indentOf(docLines[firstIdx]), style);

  // 尾锚点只在首锚点之后查找。`}`、`end` 这类行在文件里会出现很多次，
  // 先用“相对首行的缩进差”排除内层代码块的闭合行，再选跨度最接近 AI 代码行数的候选
  const candidates: number[] = [];
  for (let i = firstIdx; i < docLines.length; i++) {
    if (docLines[i].trim() === lastLine.trim()) {
      candidates.push(i);
    }
  }
  if (candidates.length === 0) {
    return aiWhole;
  }
  const indentDelta = indentOf(alignedLines[lastAiIdx]) - indentOf(alignedLines[firstAiIdx]);
  const sameIndent = candidates.filter(
    (i) => indentOf(docLines[i]) - indentOf(docLines[firstIdx]) === indentDelta,
  );
  const pool = sameIndent.length > 0 ? sameIndent : candidates;
  const expectedSpan = lastAiIdx - firstAiIdx;
  const distance = (i: number) => Math.abs(i - firstIdx - expectedSpan);
  const lastIdx = pool.reduce((best, i) => (distance(i) < distance(best) ? i : best));

  const before = docLines.slice(0, firstIdx);
  const after = docLines.slice(lastIdx + 1);
  return [...before, ...alignedLines, ...after].join(eol);
}
