# 项目总览与架构边界

更新时间：2026-12-25

本文件记录 `vscode-chatgpt-plugin` 的实际目录结构、模块职责、构建产物关系与安全边界。

## 真实目录结构

```text
src/
├── extension.ts               # 插件激活入口、命令与配置监听注册
├── commands.ts                # VS Code 命令与右键代码操作注册
├── chatgpt-view-provider.ts   # 侧边栏聊天 Webview Provider：消息流、请求编排、历史联动
├── config.ts                  # 集中配置读取与旧 settings.json 迁移（API Key 走 SecretStorage）
├── i18n.ts                    # 中英文文案辅助
├── openai-service.ts          # OpenAI SDK（^6.42.0）封装与流式响应处理
├── conversation-store.ts      # 会话历史持久化
├── model-catalog.ts           # 从 /models 拉取并按 base URL 缓存模型列表
├── models.ts                  # 【纯逻辑】内置模型表、reasoning 模型判定、/models 过滤
├── diff-apply.ts              # "Apply" Diff 视图预览与一键回写（chatgpt-diff-* scheme）
├── code-merge.ts              # 【纯逻辑】AI 生成代码与原文件合并
├── code-indent.ts             # 【纯逻辑】缩进对齐
├── text-replace.ts            # 【纯逻辑】最小替换区间计算
├── prompt-builder.ts          # 【纯逻辑】提示词拼装
├── pending-message-queue.ts   # 【纯逻辑】Webview 就绪前的待发消息队列
├── webview-security.ts        # Webview 共享 CSP 与 nonce 生成
├── settings/
│   ├── schema.ts              # 设置页字段 schema 与默认值
│   ├── settings-store.ts      # 设置读写与持久化
│   └── settings-panel.ts      # 独立设置页 Webview Panel
├── webview/
│   └── vendor.js              # Webview 第三方依赖打包入口（esbuild -> media/dist/vendor.js）
└── test/
    ├── runTest.ts             # VS Code 集成测试启动脚本
    ├── suite/                 # VS Code 宿主内集成测试
    └── unit/                  # 纯逻辑 Mocha TDD 单元测试（无 VS Code 依赖）

media/
├── web-view.{html,css,js}     # 侧边栏聊天 Webview 静态资源
├── settings.{css,js}          # 设置页 Webview 静态资源
├── code-theme.css             # 代码高亮主题样式
└── dist/vendor.js             # 【生成物】esbuild 打包产物

package.nls.json               # 英文命令/视图文案
package.nls.zh-cn.json         # 中文命令/视图文案
docs/                          # 开发路线图与迁移计划（roadmap.md / migration_plan.md）
```

## 双构建目标（esbuild）

- **扩展宿主端**（`esbuild-base`）：`src/extension.ts` → `out/extension.js`（`--bundle --external:vscode --format=cjs --platform=node`）。
- **Webview 浏览器端**（`esbuild-webview`）：`src/webview/vendor.js` → `media/dist/vendor.js`（`--bundle --format=iife --platform=browser`）。
- 打包依赖（`dompurify`、`marked`、`marked-highlight`、`highlight.js`、`turndown`）仅通过 `vendor.js` 注入 Webview，避免在 `media/*.js` 中手写重复第三方实现。

## 核心架构边界

1. **纯逻辑与宿主解耦**：标注 `【纯逻辑】` 的模块与 `src/settings/schema.ts`、`src/settings/settings-store.ts` 不得引入 `vscode`，确保 `src/test/unit/` 无需启动 VS Code 即可执行。
2. **Webview 安全边界**：所有 Webview HTML 渲染必须复用 `src/webview-security.ts` 的 CSP 与 nonce；渲染 AI 输出的 Markdown 必须经 `dompurify` 净化，禁止直接拼接未转义 HTML。
3. **凭据隔离**：OpenAI API Key 唯一合法持久化位置是 VS Code `SecretStorage`；不得回写 `settings.json`、`globalState` 或日志。
4. **国际化同步**：修改命令、视图或右键菜单标题时，同步更新 `package.nls.json` 与 `package.nls.zh-cn.json`。
5. **模型参数差异**：reasoning 模型（GPT-5+ / o-series 等）使用 `max_completion_tokens` 与 `reasoning_effort`，常规模型使用 `temperature` 与 `max_tokens`；判定集中在 `src/models.ts`。
