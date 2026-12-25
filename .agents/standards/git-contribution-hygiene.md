# Git 贡献与合并规则

更新时间：2026-12-25

本文件约束 AI 和开发者在 `vscode-chatgpt-plugin` 中的提交身份、commit message、分支合入、Husky 钩子和推送通道。

未获用户明确授权时，不主动执行 `git commit`、`git push`、`git merge` 或改写历史。授权提交不等于授权推送、合并或历史重写。

## 分支与 PR 合并

- 本仓库默认分支为 **`master`**。
- 后续分支合入 `master` 统一使用 **Merge commit**，保留源分支原始提交和合并节点：
  - GitHub PR 选择 **Create a merge commit / Merge pull request**（`gh pr merge --merge`），不使用 Squash 或 Rebase。
  - 本地合并使用 `git merge --no-ff <分支名>`。
- 历史提交保持原状，不为补提交图连线重写已发布历史。

## 固定提交身份

本仓库提交身份统一使用：

```text
xcy960815 <18763006837@163.com>
```

提交前核查：

```bash
git config user.name
git config user.email
git var GIT_AUTHOR_IDENT
git var GIT_COMMITTER_IDENT
```

若发现本机临时身份，在本仓库修正：

```bash
git config user.name xcy960815
git config user.email 18763006837@163.com
```

## 禁止 AI 协作者尾注

commit 只能归属于项目维护者本人。严禁在 commit message 中出现任何 AI 协作者、生成器或工具尾注：

```text
Co-Authored-By: ...
Co-authored-by: ...
Generated with ...
noreply@anthropic.com
cursoragent@cursor.com
```

## 本地 Hook

项目使用 Husky（`prepare: husky`），当前包含两个钩子：

- `.husky/pre-commit`：`npx lint-staged`
  - `*.ts` 执行 `eslint --fix`、`prettier --write`。
  - `*.{json,md,yml,yaml}` 执行 `prettier --write`。
- `.husky/commit-msg`：`npx --no -- commitlint --edit ${1}`
  - 读取 `commitlint.config.js`：继承 `@commitlint/config-conventional`，`scope-case` 关闭（允许中英文），`subject-max-length` 为 100（warning）。

执行 `git commit` 时确保 `PATH` 包含 Node / `npx`（如 `export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"`）。不要删除或绕过 Husky 钩子。

## 推送前检查

涉及 AI 协作、历史整理或异常身份时，推送前检查：

```bash
git log origin/master..HEAD --format='%an <%ae>%n%cn <%ce>%n%B' \
  | rg -n 'Claude|claude|anthropic|Cursor|cursoragent|Co-Authored-By|Co-authored-by|Generated with'
```

无输出后再推送。

## 推送通道与网络回退

当前 `origin` 使用 HTTPS：

```text
https://github.com/xcy960815/vscode-chatgpt-plugin.git
```

默认推送：

```bash
git push origin HEAD
```

若 HTTPS 出现 `HTTP2 framing layer`、`Failed to connect to github.com port 443` 或超时等网络错误，回退 HTTP/1.1 重试：

```bash
git -c http.version=HTTP/1.1 push origin HEAD
```

若本机网络持续阻断 GitHub HTTPS 443 且用户已切换/配置 SSH 通道，可通过 SSH over 443 回退（需确认仓库已配置 deploy key 或 SSH key，不擅自修改 `~/.ssh/config` 与 `origin`）：

```bash
GIT_SSH_COMMAND="ssh -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new -o HostName=ssh.github.com -o Port=443" git push origin HEAD
```
