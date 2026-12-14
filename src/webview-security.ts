import { randomBytes } from 'node:crypto';

export function getNonce(): string {
  return randomBytes(16).toString('hex');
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
