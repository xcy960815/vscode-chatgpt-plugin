import * as assert from 'assert';
import * as vscode from 'vscode';
import { DIFF_SCHEME_PREFIX, DiffApplyManager } from '../../diff-apply';

const EXTENSION_ID = 'xcy960815.vscode-chatgpt-plugin';

/** 当前打开的 AI Diff 标签 */
function aiDiffTabs(): vscode.Tab[] {
  return vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .filter(
      (tab) =>
        tab.input instanceof vscode.TabInputTextDiff &&
        tab.input.modified.scheme.startsWith(DIFF_SCHEME_PREFIX),
    );
}

/** Diff 右侧（AI 一侧）的 URI，等同于标题栏按钮传给命令的参数 */
function activeAiDiffUri(): vscode.Uri {
  const tabs = aiDiffTabs();
  assert.strictEqual(tabs.length, 1, '应恰好打开一个 AI Diff');
  return (tabs[0].input as vscode.TabInputTextDiff).modified;
}

async function openUntitled(content: string): Promise<vscode.TextDocument> {
  const document = await vscode.workspace.openTextDocument({ content, language: 'typescript' });
  await vscode.window.showTextDocument(document);
  return document;
}

/** 逐个撤销修改并关闭标签，避免未保存的 untitled 文档弹出“是否保存”对话框卡住测试 */
async function closeAllWithoutSaving(): Promise<void> {
  for (let i = 0; i < 20 && vscode.window.tabGroups.all.some((g) => g.tabs.length > 0); i++) {
    await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
  }
}

suite('Extension', () => {
  test('能够激活', async () => {
    const extension = vscode.extensions.getExtension(EXTENSION_ID);
    assert.ok(extension, `找不到扩展 ${EXTENSION_ID}`);
    await extension.activate();
    assert.strictEqual(extension.isActive, true);
  });

  test('package.json 中声明的命令都已注册', async () => {
    const extension = vscode.extensions.getExtension(EXTENSION_ID);
    assert.ok(extension);
    await extension.activate();
    const registered = new Set(await vscode.commands.getCommands(true));
    const contributed: string[] = extension.packageJSON.contributes.commands.map(
      (c: { command: string }) => c.command,
    );
    assert.deepStrictEqual(
      contributed.filter((command) => !registered.has(command)),
      [],
    );
  });
});

suite('DiffApplyManager', () => {
  let manager: DiffApplyManager;

  setup(() => {
    manager = new DiffApplyManager();
  });

  teardown(async () => {
    manager.dispose();
    await closeAllWithoutSaving();
  });

  test('全文模式：接受后写回文件、关闭 Diff，且不自动保存', async () => {
    const original = 'const a = 1;\nconst b = 2;\n';
    const modified = 'const a = 1;\nconst b = 3;\n';
    const document = await openUntitled(original);

    await manager.open({
      document,
      rightContent: modified,
      rightLabel: 'AI Modified',
      title: 'test',
      modifiedText: modified,
    });
    await manager.accept(activeAiDiffUri());

    assert.strictEqual(document.getText(), modified);
    assert.strictEqual(aiDiffTabs().length, 0, '接受后应关闭 Diff');
    assert.strictEqual(document.isDirty, true, '不应自动保存');
  });

  test('选区模式：只替换选区对应的内容', async () => {
    const document = await openUntitled('a\nb\nc\n');

    await manager.open({
      document,
      leftContent: 'b',
      leftLabel: 'Original Selection',
      rightContent: 'B',
      rightLabel: 'AI Code',
      title: 'test',
      modifiedText: 'a\nB\nc\n',
    });
    await manager.accept(activeAiDiffUri());

    assert.strictEqual(document.getText(), 'a\nB\nc\n');
  });

  test('打开 Diff 后文件被修改时拒绝写入', async () => {
    const document = await openUntitled('x = 1\n');
    await manager.open({
      document,
      rightContent: 'x = 2\n',
      rightLabel: 'AI Modified',
      title: 'test',
      modifiedText: 'x = 2\n',
    });
    const diffUri = activeAiDiffUri();

    const edit = new vscode.WorkspaceEdit();
    edit.insert(document.uri, new vscode.Position(0, 0), '// user edit\n');
    assert.ok(await vscode.workspace.applyEdit(edit));

    await manager.accept(diffUri);

    assert.strictEqual(
      document.getText(),
      '// user edit\nx = 1\n',
      '用户的修改应保留，AI 修改不写入',
    );
  });

  test('放弃：关闭 Diff，文件不变', async () => {
    const document = await openUntitled('keep\n');
    await manager.open({
      document,
      rightContent: 'changed\n',
      rightLabel: 'AI Modified',
      title: 'test',
      modifiedText: 'changed\n',
    });

    await manager.reject(activeAiDiffUri());

    assert.strictEqual(document.getText(), 'keep\n');
    assert.strictEqual(aiDiffTabs().length, 0);
  });
});
