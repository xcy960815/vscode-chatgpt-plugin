import * as path from 'node:path';
import * as vscode from 'vscode';
import { i18n } from './i18n';
import { computeReplacement } from './text-replace';

/** Apply Diff 虚拟文档的 scheme 前缀；package.json 中“接受 / 放弃”按钮的 when 子句依赖它 */
export const DIFF_SCHEME_PREFIX = 'chatgpt-diff-';

export interface OpenDiffOptions {
  /** 接受后要写回的目标文档 */
  document: vscode.TextDocument;
  /** Diff 左侧内容；省略时左侧直接使用目标文档本身（全文模式） */
  leftContent?: string;
  leftLabel?: string;
  rightContent: string;
  rightLabel: string;
  title: string;
  /** 接受后目标文档应变成的完整内容 */
  modifiedText: string;
}

interface DiffSession {
  targetUri: vscode.Uri;
  /** 打开 Diff 时目标文档的完整内容，接受前用来检测文件是否已被修改 */
  originalText: string;
  modifiedText: string;
  provider: vscode.Disposable;
  /** Diff 标签是否已打开；打开之前不参与“标签已关闭”的清理 */
  opened: boolean;
}

/**
 * 管理 Apply 打开的 Diff：注册只读虚拟文档、接受时写回目标文件、放弃或关闭标签时清理。
 * 会话的生命周期与 Diff 标签绑定，切换到其他标签不会销毁内容。
 */
export class DiffApplyManager implements vscode.Disposable {
  private readonly sessions = new Map<string, DiffSession>();
  private readonly listeners: vscode.Disposable[];
  private counter = 0;

  constructor() {
    this.listeners = [
      vscode.window.tabGroups.onDidChangeTabs(() => this.cleanupClosedSessions()),
      vscode.window.tabGroups.onDidChangeTabGroups(() => this.cleanupClosedSessions()),
    ];
  }

  public isDiffDocument(uri: vscode.Uri): boolean {
    return uri.scheme.startsWith(DIFF_SCHEME_PREFIX);
  }

  public async open(options: OpenDiffOptions): Promise<void> {
    const { document } = options;
    const scheme = `${DIFF_SCHEME_PREFIX}${Date.now()}-${++this.counter}`;
    // 使用真实文件的扩展名，Diff 两侧才能按文件类型做语法高亮
    const ext = path.extname(document.fileName) || `.${document.languageId}`;
    const contents = new Map<string, string>();
    const toUri = (label: string, content: string) => {
      const uri = vscode.Uri.from({ scheme, path: `/${label}${ext}` });
      contents.set(uri.path, content);
      return uri;
    };

    const rightUri = toUri(options.rightLabel, options.rightContent);
    const leftUri =
      options.leftContent !== undefined
        ? toUri(options.leftLabel || 'Original', options.leftContent)
        : document.uri;
    const provider = vscode.workspace.registerTextDocumentContentProvider(scheme, {
      provideTextDocumentContent: (uri) => contents.get(uri.path) ?? '',
    });

    const session: DiffSession = {
      targetUri: document.uri,
      originalText: document.getText(),
      modifiedText: options.modifiedText,
      provider,
      opened: false,
    };
    this.sessions.set(scheme, session);

    try {
      await vscode.commands.executeCommand('vscode.diff', leftUri, rightUri, options.title, {
        preview: false,
      });
      session.opened = true;
    } catch (error) {
      this.disposeSession(scheme);
      throw error;
    }
  }

  /** 接受：把 AI 修改写回目标文件（不自动保存，可直接撤销） */
  public async accept(uri?: unknown): Promise<void> {
    const found = this.findSession(uri);
    if (!found) {
      vscode.window.showWarningMessage(i18n.t('chatgpt.pageMessage.applyDiff.noActiveDiff'));
      return;
    }
    const [scheme, session] = found;

    try {
      const document = await vscode.workspace.openTextDocument(session.targetUri);
      // 打开 Diff 后文件被改过（包括直接在 Diff 左侧编辑）：拒绝写入，避免覆盖用户的修改
      if (document.getText() !== session.originalText) {
        vscode.window.showWarningMessage(i18n.t('chatgpt.pageMessage.applyDiff.fileChanged'));
        return;
      }

      const { start, end, text } = computeReplacement(session.originalText, session.modifiedText);
      const edit = new vscode.WorkspaceEdit();
      edit.replace(
        document.uri,
        new vscode.Range(document.positionAt(start), document.positionAt(end)),
        text,
      );
      if (!(await vscode.workspace.applyEdit(edit))) {
        vscode.window.showErrorMessage(i18n.t('chatgpt.pageMessage.applyDiff.failed'));
        return;
      }

      await this.closeSession(scheme);
      // 回到目标文件并选中改动区域
      const changed = new vscode.Range(
        document.positionAt(start),
        document.positionAt(start + text.length),
      );
      await vscode.window.showTextDocument(document, { preview: false, selection: changed });
    } catch (error) {
      const detail = error instanceof Error ? error.message : '';
      vscode.window.showErrorMessage(
        `${i18n.t('chatgpt.pageMessage.applyDiff.failed')} ${detail}`.trim(),
      );
    }
  }

  /** 放弃：关闭 Diff，不修改文件 */
  public async reject(uri?: unknown): Promise<void> {
    const found = this.findSession(uri);
    if (found) {
      await this.closeSession(found[0]);
    }
  }

  public dispose(): void {
    for (const scheme of [...this.sessions.keys()]) {
      this.disposeSession(scheme);
    }
    this.listeners.forEach((listener) => listener.dispose());
  }

  /** 标题栏按钮会传入当前编辑器的资源 URI；命令面板调用时退回到当前激活的 Diff 标签 */
  private findSession(uri?: unknown): [string, DiffSession] | undefined {
    const schemes: string[] = [];
    if (uri instanceof vscode.Uri) {
      schemes.push(uri.scheme);
    }
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    if (input instanceof vscode.TabInputTextDiff) {
      schemes.push(input.modified.scheme);
    }
    for (const scheme of schemes) {
      const session = this.sessions.get(scheme);
      if (session) {
        return [scheme, session];
      }
    }
    return undefined;
  }

  private findTabs(scheme: string): vscode.Tab[] {
    return vscode.window.tabGroups.all
      .flatMap((group) => group.tabs)
      .filter(
        (tab) =>
          tab.input instanceof vscode.TabInputTextDiff && tab.input.modified.scheme === scheme,
      );
  }

  private async closeSession(scheme: string): Promise<void> {
    const tabs = this.findTabs(scheme);
    if (tabs.length > 0) {
      await vscode.window.tabGroups.close(tabs);
    }
    this.disposeSession(scheme);
  }

  private cleanupClosedSessions(): void {
    for (const [scheme, session] of this.sessions) {
      if (session.opened && this.findTabs(scheme).length === 0) {
        this.disposeSession(scheme);
      }
    }
  }

  private disposeSession(scheme: string): void {
    this.sessions.get(scheme)?.provider.dispose();
    this.sessions.delete(scheme);
  }
}
