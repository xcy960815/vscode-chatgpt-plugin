# 决策门槛

更新时间：2026-12-25

本文件是横切规则，适用于修 bug、新功能、Webview 调整、重构、文档维护和 review。

## 可以直接做

确认真实调用链后，通常可以直接完成：

- 小范围 bug 修复，不改变命令 ID、Webview 消息协议、设置 schema 或密钥存储策略。
- 在纯逻辑模块中修复边界错误，并补充或修正 `src/test/unit/` 单元测试。
- 修复 ESLint / Prettier 问题或删除明显未使用的局部变量。
- 同步修正 `package.nls.json` / `package.nls.zh-cn.json` 或 README 中的文字错误。
- 调整 `.agents/` 中已确认的规则措辞，不扩大规则边界。

## 必须先提示用户确认

用户未明确授权时，遇到以下情况先说明影响与方案并等待确认：

### 贡献点与公开契约

- 新增、删除或重命名 `package.json` 中的 `commands`、`menus`、`views`、`viewsContainers`、`activationEvents` 或 `chatgpt-diff-*` URI scheme。
- 改变聊天面板或设置页的 Webview `postMessage` 消息类型、载荷结构或默认交互行为。
- 改变 `src/settings/schema.ts` 的字段名、默认值或旧版 `chatgpt.*` 迁移逻辑。

### 模型、安全与外部调用

- 改变 OpenAI API Key 的 `SecretStorage` 键名、迁移策略或持久化位置。
- 放宽 `src/webview-security.ts` 的 CSP、移除 `dompurify` 净化或新增外部脚本来源。
- 改变 `src/models.ts` 的默认模型、reasoning 模型判定规则或 `/models` 过滤规则。

### 依赖、构建与发布

- 升级 `typescript`、`esbuild`、`openai` 或 `@types/vscode` 等核心依赖（注意当前 TS 4.9 / esbuild 0.15 / ESLint 8 的版本组合）。
- 修改 `tsconfig*.json`、`.eslintrc.json`、`.husky/`、`commitlint.config.js` 或 `.vscodeignore`。
- 打包 `.vsix`、发布 Marketplace 或调整 GitHub Actions 工作流。

### 大范围删除与重构

- 拆分或合并 `src/chatgpt-view-provider.ts` 等核心文件，或批量移动 `src/` 目录结构。
- 存在多个合理方案且取舍影响维护成本、兼容性或安全性时。

### 规则沉淀

发现值得沉淀的新规则时，按以下格式提出建议；实际写入前需要用户确认：

```text
发现一个可能值得沉淀的新规则：
- 场景：
- 风险：
- 建议规则：
- 建议放入哪个 .agents 文件：
```

## 精简优先规则

### 项目协作偏好

- **防过度防御**：几乎不会发生的边界或并发问题，先讲清概率并经用户确认后再加，严禁为“理论上更稳”私自膨胀代码。
- **入口单次校验**：外部数据（Webview 消息、API 响应、配置迁移值、用户输入与选区）只在边界校验一次，内部靠类型系统流转，禁止层层重复判断。
- **拒绝提前抽象**：单次使用的逻辑就近内联（至少 2 个长期真实调用方或隔离明确复杂性才抽公共模块），禁止无边界价值的换名/透传包装。
- **控制复杂度**：非必要不用 `try/catch`（禁止 `throw` + 紧邻 `catch` 当局部控制流），能单函数清晰搞定的别硬拆；语义不同路径保持分开，不硬合带开关的函数。
- 保持纯逻辑模块（`models.ts`、`code-merge.ts`、`code-indent.ts`、`text-replace.ts`、`prompt-builder.ts`、`pending-message-queue.ts`）无 VS Code 依赖，不要为了省文件把宿主 API 混进去。
- 严格类型：TS/JS 禁写 `any`（外部响应与错误边界先收窄类型再消费）；不绕过 `strict: true`。
- 未获用户明确授权不提交、不推送、不合并代码。

### 极简代码洁癖规则

- 新增代码或发现疑似冗余时，评估能否删除、内联、复用或合并。
- 在功能、安全与可读性不下降的前提下，默认追求改动后的代码总量减少；新增代码必须承担明确的新业务行为或边界职责。
- 写新代码前先用 `rg` 查重，确认 `src/` 现有模块是否已有相同或可扩展实现，不新建同义平行文件。
- 优先删除死代码、过期兼容分支、无效默认值、重复校验与只调用一次的私有包装。
- 发现方法放错层级时（例如纯算法塞进 `chatgpt-view-provider.ts`、VS Code API 混入纯逻辑模块），在可控边界内迁移并同步更新引用和测试，不留空壳转发文件。
- 公共函数、消息协议与非显然边界（如缩进对齐、最小 diff 替换、CSP nonce、reasoning 参数切换）写清楚业务语义注释；简单局部函数不机械堆砌注释。
- 不为了少几行代码写出难读的嵌套表达式、隐式副作用或过宽类型。
