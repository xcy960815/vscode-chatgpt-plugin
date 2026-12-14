import * as fs from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';

class I18n {
  private _languageDict: Record<string, string> = {};

  public init(context: vscode.ExtensionContext): void {
    const zh = path.join(context.extensionPath, 'package.nls.zh-cn.json');
    const languageFilePath =
      vscode.env.language === 'zh-cn' && fs.existsSync(zh)
        ? zh
        : path.join(context.extensionPath, 'package.nls.json');

    try {
      const json = fs.readFileSync(languageFilePath, 'utf-8');
      this._languageDict = JSON.parse(json);
    } catch (error) {
      console.error(`Failed to load language file from ${languageFilePath}`, error);
      this._languageDict = {};
    }
  }

  public t(key: string): string {
    return this._languageDict[key] || key;
  }

  public get dict(): Record<string, string> {
    return this._languageDict;
  }
}

export const i18n = new I18n();
