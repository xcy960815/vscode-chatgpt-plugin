<h1 align="center">
  <img src="./images/ai-logo.jpg" alt="VS Code ChatGPT Plugin" width="80" />
  <br />
  VS Code ChatGPT 插件
</h1>

<p align="center">
  在编辑器中与 GPT 对话、生成代码、获取 AI 智能建议。
</p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=xcy960815.vscode-chatgpt-plugin">
    <img src="https://img.shields.io/visual-studio-marketplace/v/xcy960815.vscode-chatgpt-plugin?label=VS%20Code%20%E5%95%86%E5%BA%97&color=blue" alt="VS Code 商店" />
  </a>
  <a href="https://github.com/xcy960815/vscode-chatgpt-plugin/blob/main/LICENSE.md">
    <img src="https://img.shields.io/github/license/xcy960815/vscode-chatgpt-plugin" alt="开源协议" />
  </a>
  <a href="https://conventionalcommits.org">
    <img src="https://img.shields.io/badge/Conventional%20Commits-1.0.0-yellow.svg" alt="约定式提交" />
  </a>
</p>

<p align="center">
  <a href="./README.md">English</a> | <a href="./README.zh-CN.md">中文</a>
</p>

---

## 功能特性

- **对话式 AI** — 在侧边栏面板中与 GPT 模型实时对话，支持流式响应和 Markdown 渲染。
- **代码操作** — 选中代码后右键，可添加测试、查找 Bug、优化代码、解释代码、添加注释或补全代码。
- **现代化 UI** — 纯 CSS 设计，完全跟随 VS Code 主题，支持深色/浅色模式、消息气泡和平滑动画。
- **开发者友好默认值** — `temperature: 0.2` 确保代码输出稳定确定，`maxTokens: 4096` 支持长文本生成。
- **最新模型** — 支持 GPT-6 和 GPT-5.x 推理模型，可配置推理力度。
- **国际化** — 内置中文和英文支持。

## 支持的模型

| 系列  | 模型                                                                  |
| ----- | --------------------------------------------------------------------- |
| GPT-6 | `gpt-6.2-astra`、`gpt-6.2-sol`、`gpt-6.1-terra`、`gpt-6-luna`（默认） |
| GPT-5 | `gpt-5.6-sol`、`gpt-5.6-terra`、`gpt-5.6-luna`、`gpt-5.5`             |

以上是内置的推荐模型。设置页还会从当前 API 地址的 `/models` 接口获取账号可用的模型（已隐藏非对话模型），所以兼容 OpenAI 接口的服务的模型也会出现在列表里。列表按 API 地址缓存，可以手动刷新；获取失败时使用内置列表。列表里没有的模型可以填到“自定义模型名”。

GPT-5 及之后和 o 系列按推理模型发送（`max_completion_tokens`、`reasoning_effort`），其他模型使用 Temperature 和最大 Token 数。判断错了时，可以在设置页的“推理参数”中手动指定。

## 前提条件

- **VS Code** `>= 1.90.0`（内置 Node.js 20，`openai` SDK 需要）
- **OpenAI API 密钥** — [点击获取](https://platform.openai.com/account/api-keys)
- 网络可访问 `https://api.openai.com`（或自定义 API 地址）

## 安装

1. 打开 VS Code，进入扩展面板（`Ctrl+Shift+X` / `Cmd+Shift+X`）。
2. 搜索 **vscode-chatgpt-plugin**。
3. 点击 **安装**。

## 配置项

所有配置都在插件自己的设置页里：点击聊天面板标题栏的**齿轮**图标，或在命令面板运行 **ChatGPT: 打开设置**。修改后立即保存。

| 分类 | 包含的设置 |
| --- | --- |
| 通用 | 自动滚动、回复完成时通知、设置同步 |
| 账号与 API | API Key（保存在系统钥匙串）、API 地址、组织 ID |
| 模型 | 模型（列表从 API 获取）、自定义模型名、推理参数、Temperature、最大 Token 数、推理力度、推理最大 Token 数 |
| 提示词 | 系统提示词 |
| 右键菜单 | 各右键命令是否显示，以及各自的 Prompt |
| 对话历史 | 已保存的对话数量、清空全部历史 |
| 关于 | 版本信息和相关链接 |

> 从旧版本升级时，`settings.json` 中的 `chatgpt.*` 配置会在首次启动时自动迁移一次，之后不再读取。迁移完成后可以把它们从 `settings.json` 中删除，尤其是明文保存的 `chatgpt.gpt.apiKey`。

## 使用方法

### 自由对话

在聊天面板底部的输入框中输入任意内容，按 **Enter** 即可开始对话。

<p align="center">
  <img src="./imgs/any-question.jpg" alt="对话界面" width="500" />
</p>

### 代码操作

在编辑器中选中代码，右键点击，从上下文菜单中选择操作：

- **添加测试** — 为选中代码生成单元测试
- **查找错误** — 识别潜在问题
- **优化代码** — 提供性能和可读性改进建议
- **解释代码** — 获取通俗易懂的代码解释
- **添加注释** — 插入有意义的注释
- **补全代码** — 自动补全选中的代码片段
- **临时提示** — 将选中代码与自定义 Prompt 一起发送

<p align="center">
  <img src="./imgs/right-menu.png" alt="右键菜单" width="500" />
</p>

### API 密钥配置

打开设置页（聊天面板标题栏的齿轮图标）→「账号与 API」，在输入框里粘贴 Key 后点击 **保存**。没有 Key 时发送消息，聊天面板会给出提示并自动打开这个页面，不会再弹出输入框。密钥保存在 VS Code 的 SecretStorage（系统钥匙串）中，不会写入 `settings.json`；旧版本存放在全局状态中的明文密钥会在启动时自动迁移。

<p align="center">
  <img src="./imgs/setting.jpg" alt="设置" width="500" />
</p>

## 开发

### 环境要求

- **Node.js** `>= 20`（通过 [Volta](https://volta.sh) 管理）
- **npm**（随 Node.js 一起安装）

### 快速开始

```bash
git clone https://github.com/xcy960815/vscode-chatgpt-plugin.git
cd vscode-chatgpt-plugin
npm install
```

### 脚本命令

| 命令                       | 说明                                                      |
| -------------------------- | --------------------------------------------------------- |
| `npm run build`            | 使用 esbuild 构建扩展和 WebView 依赖（含 sourcemap）      |
| `npm run watch`            | 监听模式构建，用于开发                                    |
| `npm run lint`             | 对源文件运行 ESLint 检查                                  |
| `npm run lint:fix`         | 自动修复 ESLint 问题                                      |
| `npm run format`           | 使用 Prettier 格式化代码                                  |
| `npm run format:check`     | 仅检查格式，不修改文件                                    |
| `npm run test`             | 运行 ESLint、TypeScript 类型检查和单元测试                |
| `npm run test:unit`        | 只运行单元测试（无需启动 VS Code）                        |
| `npm run test:integration` | 打包扩展并在 VS Code 中运行集成测试（首次会下载 VS Code） |

### Git Hooks

本项目使用 [Husky](https://typicode.github.io/husky/) 配合 [lint-staged](https://github.com/okonet/lint-staged) 和 [commitlint](https://commitlint.js.org/)：

- **pre-commit** — 对暂存文件运行 ESLint 自动修复和 Prettier 格式化。
- **commit-msg** — 校验 commit message 是否符合 [约定式提交](https://www.conventionalcommits.org/) 规范（如 `feat:`、`fix:`、`docs:`、`chore:`）。

### 项目结构

```
src/
├── extension.ts               # 入口文件 — 激活、配置监听
├── chatgpt-view-provider.ts   # WebView 面板：消息收发、请求流程、历史记录
├── commands.ts                # 命令注册
├── config.ts                  # 统一配置管理（API Key 存于 SecretStorage）
├── i18n.ts                    # 国际化工具
├── openai-service.ts          # OpenAI SDK 封装
├── conversation-store.ts      # 对话历史持久化
├── settings/                  # 插件自己的设置页：设置项定义、存储、页面
├── webview-security.ts        # webview 共用的 CSP / nonce
├── models.ts                  # 模型列表、推理模型判断、/models 结果过滤（纯逻辑）
├── model-catalog.ts           # 从 API 获取并缓存模型列表
├── diff-apply.ts              # Apply 的 Diff 视图与一键写回
├── code-merge.ts              # 把 AI 代码合并进文件（纯逻辑）
├── code-indent.ts             # 缩进对齐（纯逻辑）
├── text-replace.ts            # 计算最小替换区域（纯逻辑）
├── prompt-builder.ts          # Prompt 拼接（纯逻辑）
├── pending-message-queue.ts   # WebView 就绪前的消息队列（纯逻辑）
└── test/
    ├── unit/                  # 纯逻辑单元测试（mocha，无需启动 VS Code）
    └── suite/                 # VS Code 集成测试
```

## 开发路线图

查看 [docs/roadmap.md](./docs/roadmap.md) 了解完整的开发路线图和当前进度。

## 参与贡献

欢迎贡献代码！请遵循 [约定式提交](https://www.conventionalcommits.org/) 规范编写 commit message。

## 开源协议

本项目基于 [MIT 协议](./LICENSE.md) 开源。
