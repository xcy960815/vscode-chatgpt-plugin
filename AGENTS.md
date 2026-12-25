# vscode-chatgpt-plugin AI 协作入口

更新时间：2026-12-25

本文件是 `vscode-chatgpt-plugin` 的 AI 协作入口与规则索引。长期执行规则、架构边界与验证标准放在 `.agents/`；产品路线图与迁移计划保留在 `docs/`。

## 项目定位与技术栈

- **定位**：基于 VS Code Extension API 的 ChatGPT 对话与代码操作插件（侧边栏 Webview + 编辑器右键代码操作 + 独立设置页 + Diff 应用）。
- **核心技术栈**：VS Code `^1.90.0`、Node `>= 20`（Volta `20.18.0`）、TypeScript `4.9`（`strict: true`，`ES2020` / `commonjs`）、`openai` SDK（`^6.42.0`）。
- **构建与 Webview**：**esbuild** 双目标打包——扩展主入口 `src/extension.ts` → `out/extension.js`（`cjs` / `node`），Webview 依赖 `src/webview/vendor.js` → `media/dist/vendor.js`（`iife` / `browser`，含 `dompurify`、`marked`、`marked-highlight`、`highlight.js`、`turndown`）；原生静态页面位于 `media/`。
- **测试与规范**：Mocha TDD 单元测试（`src/test/unit/`，不依赖 VS Code 实例）、VS Code 集成测试（`src/test/suite/`）、ESLint 8、Prettier、Husky + `lint-staged` + `commitlint`。
- **安全与密钥**：OpenAI API Key 仅存本机 VS Code `SecretStorage`，严禁写入 `settings.json` 或明文提交；Webview 统一使用 `src/webview-security.ts` 的 CSP / nonce。

## 先读什么

开始实现或排障前，按任务范围按需读取：

1. 先读本文件确认红线与索引，再读与任务相关的 `.agents/core/` 与 `.agents/standards/` 文档。
2. 涉及目录职责、调用链或纯逻辑模块边界时读 `.agents/core/project-overview.md`。
3. 运行命令或选验证路径前读 `.agents/core/verification.md` 并核对 `package.json`。
4. 涉及项目功能说明或对外文档时读 `README.md` / `README.zh-CN.md`；需要了解规划背景时读 `docs/roadmap.md`。

## 规则索引

- [project-overview.md](.agents/core/project-overview.md)：项目结构、核心链路、纯逻辑模块边界与 Webview/安全设计。
- [decision-gates.md](.agents/core/decision-gates.md)：可直接做 vs 必须先确认、规则沉淀模板、精简优先与极简代码洁癖规则。
- [documentation-policy.md](.agents/core/documentation-policy.md)：`.agents/` 长期规则与 `docs/`（含 `roadmap.md` / `migration_plan.md`）的归属边界。
- [verification.md](.agents/core/verification.md)：真实 `package.json` 脚本、分级最小验证要求与交付清单。
- [git-contribution-hygiene.md](.agents/standards/git-contribution-hygiene.md)：`master` 默认分支、固定提交身份、禁止 AI 协作者尾注、Merge commit、Husky 钩子与推送回退通道。

## 默认工作方式

1. 定位任务所属功能域（对话面板、设置页、模型目录、OpenAI 请求、Diff 应用、右键命令或国际化）与最终用户可见行为。
2. 查真实调用链（`src/extension.ts`、`src/commands.ts`、`src/chatgpt-view-provider.ts`、`src/settings/`、`media/*.js`、`package.nls*.json`），不只按文件名猜。
3. 核对上下游边界：Webview postMessage 协议、VS Code `SecretStorage` / `globalState`、OpenAI SDK 参数差异（常规模型 vs reasoning 模型）。
4. 新增工具或纯逻辑函数前，先用 `rg` 查重（特别是 `models.ts`、`code-merge.ts`、`code-indent.ts`、`text-replace.ts`、`prompt-builder.ts`、`pending-message-queue.ts`）。
5. 对照 `.agents/core/decision-gates.md` 判断是否需要先提示用户确认。
6. 保持现有分层：纯逻辑与 VS Code API 解耦，便于 `src/test/unit/` 在无宿主环境下直接测。
7. 做最小必要修改，不顺手重构无关模块。
8. 完成后按 `.agents/core/verification.md` 执行最小充分验证，并说明未验证风险。
9. 未获用户明确授权，不执行 `git commit`、`git push`、`git merge` 或改写历史；授权后遵守 `.agents/standards/git-contribution-hygiene.md`。

## 代码取舍

- **防过度防御**：几乎不会发生的边界或并发问题，先讲清概率并经用户确认后再加，严禁为“理论上更稳”私自膨胀代码。
- **入口单次校验**：外部数据（Webview `postMessage` 载荷、OpenAI `/models` 与流式响应、旧配置迁移 JSON、用户输入与编辑器选区）只在边界校验一次，内部靠类型系统流转，禁止层层重复判断。
- **拒绝提前抽象**：单次使用的逻辑就近内联（至少 2 个长期真实调用方或隔离明确复杂性才抽公共模块），禁止无边界价值的换名/透传包装。
- **控制复杂度**：非必要不用 `try/catch`（禁止 `throw` + 紧邻 `catch` 当局部控制流），能单函数清晰搞定的别硬拆；语义不同路径保持分开，不硬合带开关的函数。
- **严格类型与减法优先**：TS/JS 禁写 `any`（外部/错误边界先收窄类型再消费）；保持 `tsconfig.json` `strict: true` 零错误。改完默认追求相关代码变少，变多时必须是新的真实业务行为。

## 不要碰的内容

默认不要编辑以下生成物、缓存或产物目录：

- `node_modules/`
- `.pnpm-store/`
- `out/`
- `out-unit/`
- `out-test/`
- `media/dist/`
- `.vscode-test/`
- `*.vsix`

凭据保护红线：严禁将真实 OpenAI API Key 或第三方接口密钥写入源码、`settings.json`、测试夹具、文档或提交记录；API Key 仅存 VS Code `SecretStorage`。

## 交付要求

每次交付至少说明：

- **改了什么**：涉及的文件、命令/消息协议或 Webview 行为变化。
- **为什么这么改**：对应需求、根因或规则依据。
- **做了哪些验证**：实际执行的脚本命令与结果。
- **没有验证什么或还依赖哪些外部环境**：例如未跑 VS Code 集成测试、未连接真实 OpenAI/兼容 API、未在暗/亮主题下手工核查 Webview 等。

新规则建议按 `.agents/core/decision-gates.md` 的「规则沉淀」模板提出。
