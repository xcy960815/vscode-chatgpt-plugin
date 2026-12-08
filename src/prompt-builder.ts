/**
 * 拼接发送给模型的问题：附带代码时，用带语言标记的代码块包裹，并在前面注明语言和文件名。
 * 纯函数，不依赖 vscode API，便于单元测试。
 */
export function buildQuestion(
  question: string,
  code?: string,
  language?: string,
  fileName?: string,
): string {
  if (!!code) {
    const contextParts: string[] = [];
    if (language) {
      contextParts.push(`language: ${language}`);
    }
    if (fileName) {
      contextParts.push(`file: ${fileName}`);
    }
    const contextPrefix = contextParts.length > 0 ? `[${contextParts.join(', ')}] ` : '';
    question = `${question}\n\n${contextPrefix}\`\`\`${language || ''}\n${code}\n\`\`\``;
  }
  return question;
}

/** ``` 的数量为奇数说明最后一个代码块没有闭合（回答被截断） */
export function hasUnclosedCodeFence(text: string): boolean {
  return text.split('```').length % 2 === 0;
}
