<h1 align="center">
  <img src="./images/ai-logo.jpg" alt="VS Code ChatGPT Plugin" width="80" />
  <br />
  ChatGPT Plugin for VS Code
</h1>

<p align="center">
  Chat with GPT, generate code, and get AI-powered suggestions — all inside your editor.
</p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=xcy960815.vscode-chatgpt-plugin">
    <img src="https://img.shields.io/visual-studio-marketplace/v/xcy960815.vscode-chatgpt-plugin?label=VS%20Code%20Marketplace&color=blue" alt="VS Code Marketplace" />
  </a>
  <a href="https://github.com/xcy960815/vscode-chatgpt-plugin/blob/main/LICENSE.md">
    <img src="https://img.shields.io/github/license/xcy960815/vscode-chatgpt-plugin" alt="License" />
  </a>
  <a href="https://conventionalcommits.org">
    <img src="https://img.shields.io/badge/Conventional%20Commits-1.0.0-yellow.svg" alt="Conventional Commits" />
  </a>
</p>

<p align="center">
  <a href="./README.md">English</a> | <a href="./README.zh-CN.md">中文</a>
</p>

---

## Features

- **Conversational AI** — Chat with GPT models directly in a sidebar panel, with streaming responses and markdown rendering.
- **Code Actions** — Select code, right-click to add tests, find bugs, optimize, explain, add comments, or complete code.
- **Modern UI** — Pure CSS design that follows VS Code theming, with dark/light mode support, message bubbles, and smooth animations.
- **Smart Defaults** — Tuned for developers: `temperature: 0.2` for deterministic output, `maxTokens: 4096` for long responses.
- **Current Models** — GPT-6 and GPT-5.x reasoning models with configurable reasoning effort.
- **Internationalization** — Built-in support for English and 中文.

## Supported Models

| Family | Models                                                                  |
| ------ | ----------------------------------------------------------------------- |
| GPT-6  | `gpt-6.2-astra`, `gpt-6.2-sol`, `gpt-6.1-terra`, `gpt-6-luna` (default) |
| GPT-5  | `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna`, `gpt-5.5`               |

These are the built-in recommendations. The settings page also fetches the models available to your account from the `/models` endpoint of the configured API base URL (non-chat models are hidden), so models from OpenAI-compatible services show up too. The list is cached per base URL and can be refreshed manually; if fetching fails, the built-in list is used. Models not in the list can be entered as **Custom model name**.

GPT-5 and later and o-series models are sent as reasoning models (`max_completion_tokens`, `reasoning_effort`); other models use **Temperature** and **Max tokens**. If a model is detected incorrectly, set **Reasoning parameters** on the settings page.

## Prerequisites

- **VS Code** `>= 1.90.0` (bundles Node.js 20, required by the `openai` SDK)
- An **OpenAI API key** — [get one here](https://platform.openai.com/account/api-keys)
- Network access to `https://api.openai.com` (or a custom API base URL)

## Installation

1. Open VS Code and go to the Extensions panel (`Ctrl+Shift+X` / `Cmd+Shift+X`).
2. Search for **vscode-chatgpt-plugin**.
3. Click **Install**.

## Configuration

All options live on the extension's own settings page: click the **gear** icon in the chat panel title bar, or run **ChatGPT: Open Settings** from the Command Palette. Changes are saved immediately.

| Category | Settings |
| --- | --- |
| General | Auto-scroll, notify when a response is ready, settings sync |
| Account & API | API Key (stored in the OS keychain), API base URL, organization ID |
| Models | Model (list fetched from the API), custom model name, reasoning parameters, temperature, max tokens, reasoning effort, reasoning max tokens |
| Prompts | System prompt |
| Context Menu | Show/hide each context-menu command and edit its prompt |
| Conversation History | Number of saved conversations, clear all history |
| About | Version information and links |

> Upgrading from an older version: `chatgpt.*` values in `settings.json` are migrated once on first launch and are no longer read afterwards. You can then delete them from `settings.json` — especially a plain-text `chatgpt.gpt.apiKey`.

## Usage

### Free-form Chat

Type anything in the input box at the bottom of the chat panel and press **Enter** to start a conversation.

<p align="center">
  <img src="./imgs/any-question.jpg" alt="Chat interface" width="500" />
</p>

### Code Actions

Select code in the editor, right-click, and choose an action from the context menu:

- **Add Tests** — Generate unit tests for selected code
- **Find Bugs** — Identify potential issues
- **Optimize** — Suggest performance and readability improvements
- **Explain** — Get a plain-language explanation
- **Add Comments** — Insert meaningful comments
- **Complete Code** — Auto-complete the selected snippet
- **Ad-hoc Prompt** — Send selected code with your own custom prompt

<p align="center">
  <img src="./imgs/right-menu.png" alt="Context menu" width="500" />
</p>

### API Key Setup

Open the settings page (gear icon in the chat panel title bar) → **Account & API**, paste your key into the input box and click **Save**. If you send a message without a key, the chat panel shows a hint and opens this page for you — there are no pop-up dialogs. The key is stored in VS Code's SecretStorage (your OS keychain) and never written to `settings.json`. Keys saved by older versions in global state are migrated automatically on startup.

<p align="center">
  <img src="./imgs/setting.jpg" alt="Settings" width="500" />
</p>

## Development

### Prerequisites

- **Node.js** `>= 20` (managed via [Volta](https://volta.sh))
- **npm** (comes with Node.js)

### Setup

```bash
git clone https://github.com/xcy960815/vscode-chatgpt-plugin.git
cd vscode-chatgpt-plugin
npm install
```

### Scripts

| Command | Description |
| --- | --- |
| `npm run build` | Build the extension and WebView dependencies with esbuild (with sourcemaps) |
| `npm run watch` | Build in watch mode for development |
| `npm run lint` | Run ESLint on source files |
| `npm run lint:fix` | Auto-fix ESLint issues |
| `npm run format` | Format source code with Prettier |
| `npm run format:check` | Check formatting without modifying files |
| `npm run test` | Run ESLint, TypeScript type check and unit tests |
| `npm run test:unit` | Run unit tests only (no VS Code instance needed) |
| `npm run test:integration` | Build the extension and run integration tests inside VS Code (downloads VS Code on first run) |

### Git Hooks

This project uses [Husky](https://typicode.github.io/husky/) with [lint-staged](https://github.com/okonet/lint-staged) and [commitlint](https://commitlint.js.org/):

- **pre-commit** — Runs ESLint auto-fix and Prettier formatting on staged files.
- **commit-msg** — Validates commit messages against [Conventional Commits](https://www.conventionalcommits.org/) (e.g. `feat:`, `fix:`, `docs:`, `chore:`).

### Project Structure

```
src/
├── extension.ts               # Entry point — activation, config listeners
├── chatgpt-view-provider.ts   # WebView panel: messaging, request flow, history
├── commands.ts                # Command registration
├── config.ts                  # Centralized config (API key in SecretStorage)
├── i18n.ts                    # Internationalization helper
├── openai-service.ts          # OpenAI SDK wrapper
├── conversation-store.ts      # Conversation history persistence
├── settings/                  # Own settings page: schema, store, webview panel
├── webview-security.ts        # Shared CSP / nonce for webviews
├── models.ts                  # Model list, reasoning detection, /models filtering (pure logic)
├── model-catalog.ts           # Fetch and cache the model list from the API
├── diff-apply.ts              # "Apply" diff view and one-click write-back
├── code-merge.ts              # Merge AI code into the file (pure logic)
├── code-indent.ts             # Indentation alignment (pure logic)
├── text-replace.ts            # Minimal replacement range (pure logic)
├── prompt-builder.ts          # Prompt assembly (pure logic)
├── pending-message-queue.ts   # Message queue until the WebView is ready (pure logic)
└── test/
    ├── unit/                  # Pure-logic unit tests (mocha, no VS Code instance)
    └── suite/                 # VS Code integration tests
```

## Roadmap

See [docs/roadmap.md](./docs/roadmap.md) for the full development roadmap and current progress.

## Contributing

Contributions are welcome! Please follow [Conventional Commits](https://www.conventionalcommits.org/) for your commit messages.

## License

This project is licensed under the [MIT License](./LICENSE.md).
