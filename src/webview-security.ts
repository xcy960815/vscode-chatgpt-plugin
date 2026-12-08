/** webview 共用的安全工具：聊天面板和设置页使用同一套 CSP */

export function getNonce(): string {
  const possible = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let text = '';
  for (let i = 0; i < 32; i++) {
    text += possible.charAt(Math.floor(Math.random() * possible.length));
  }
  return text;
}

/** 内容安全策略：禁止内联脚本、事件处理器和外部连接，只允许扩展目录下的资源与带 nonce 的脚本 */
export function buildCsp(cspSource: string, nonce: string): string {
  return [
    "default-src 'none'",
    `img-src ${cspSource} https: data:`,
    `style-src ${cspSource} 'unsafe-inline'`,
    `font-src ${cspSource}`,
    `script-src ${cspSource} 'nonce-${nonce}'`,
  ].join('; ');
}
