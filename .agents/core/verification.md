# 验证规则

更新时间：2026-12-25

按改动风险选择最小充分验证。以下命令均来自仓库真实的 `package.json`（`README.md` 约定使用 `npm`，仓库同时存在 `pnpm-lock.yaml`；若使用 `pnpm`，请确认与本地依赖安装方式一致）。

## 可用脚本（均来自 `package.json`）

| 命令 | 实际执行 | 适用场景 |
| --- | --- | --- |
| `npm run lint` | `eslint src --ext ts` | TS 代码风格与规则检查 |
| `npm run lint:fix` | `eslint src --ext ts --fix` | 自动修复 ESLint 问题 |
| `npm run format:check` | `prettier --check "src/**/*.ts"` | 检查源码格式 |
| `npm run format` | `prettier --write "src/**/*.ts"` | 格式化 `src/**/*.ts`（小改慎用避免 churn） |
| `npm run test` | `eslint src --ext ts && tsc --noEmit && npm run test:unit` | **默认完整检查**：Lint + 类型 + 单测 |
| `npm run test:unit` | 清理 `out-unit` → `tsc -p tsconfig.unit.json` → `mocha --ui tdd "out-unit/test/unit/**/*.test.js"` | 纯逻辑改动快速验证（无需 VS Code 实例） |
| `npm run build` | `esbuild-webview --sourcemap && esbuild-base --sourcemap` | 构建插件入口与 Webview vendor 包 |
| `npm run watch` | 监听模式构建 Webview 与扩展入口 | 本地开发调试 |
| `npm run compile-tests` | 清理 `out-test` → `tsc -p tsconfig.test.json` | 编译 VS Code 集成测试 |
| `npm run test:integration` | `npm run build && npm run compile-tests && node ./out-test/test/runTest.js` | 宿主集成测试（首次会下载 VS Code） |

## 分级最小验证

- **纯文档改动**（`AGENTS.md`、`.agents/`、`docs/`、`README*.md`）：核对相对链接有效性、`git status --short`，不需要跑构建或测试。
- **纯逻辑模块改动**（`models.ts`、`code-merge.ts`、`code-indent.ts`、`text-replace.ts`、`prompt-builder.ts`、`pending-message-queue.ts`、`settings/schema.ts`、`settings/settings-store.ts`）：运行 `npm run test`（涵盖 lint、typecheck 与 Mocha 单元测试）。
- **扩展入口、命令或 OpenAI 服务改动**：运行 `npm run test` 与 `npm run build`（验证 esbuild 打包不出错）；涉及宿主行为时说明是否跑了 `npm run test:integration`。
- **Webview 资源改动**（`src/webview/vendor.js`、`media/*`）：涉及 `vendor.js` 时运行 `npm run build`；说明暗/亮主题、流式 Markdown 渲染、XSS 净化及设置页交互的人工检查结果。

## 关键静态核对项

- Webview 输出 HTML 是否继续经过 `src/webview-security.ts` 的 CSP/nonce 与 `dompurify` 净化。
- API Key 是否仅经 `SecretStorage` 读写，无明文落盘或日志输出。
- 命令或视图文案变化是否同步了 `package.nls.json` 与 `package.nls.zh-cn.json`。
- `tsconfig.json` `strict: true` 与 ESLint 检查通过。

## 交付说明清单

最终回复至少说明：

- 改了什么。
- 为什么这么改。
- 验证了什么（实际执行的命令与结果）。
- 没有验证什么或还依赖哪些外部环境（如真实 OpenAI / 兼容 API Key、VS Code 集成测试宿主、手工 Webview 主题检查）。
