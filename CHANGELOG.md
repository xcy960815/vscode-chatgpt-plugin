# Changelog

All notable changes to the "vscode-chatgpt-plugin" extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/), and this project adheres to [Conventional Commits](https://www.conventionalcommits.org/).

## [Unreleased]

### Added

- **One-click Apply** — the "Apply" diff now has **Accept** (✓) and **Discard** buttons in the editor title bar (also available in the Command Palette). Accepting writes only the changed region back to the file (cursor, breakpoints and folding elsewhere are kept), leaves the file unsaved so it can be undone with Ctrl/Cmd+Z, and selects the changed code. If the file was modified after the diff was opened, the write is refused.

- **Code operations (roadmap 3.2)**
  - "Apply" button on AI code blocks to intelligently merge AI code into the active editor using a native Diff view (`TextDocumentContentProvider`).
  - "Ask ChatGPT" right-click context menu command to quickly attach the selected code as context and focus the chat input.
- **Context awareness (roadmap 3.1)** — the extension now understands your editing context.
  - "Attach current file" button (📎) next to the input box — one-click to include the active editor's full file content in the prompt, displayed as a removable chip above the textarea.
  - Right-click commands (Explain, Optimize, Find Bugs, etc.) now automatically embed the file language and filename into the prompt for better AI responses.
  - Token usage progress bar — a thin bar below the input box estimates token count (chars / 4) and turns orange when exceeding 80% of the model context window.
- `get-current-file` / `current-file-data` message types for frontend-backend file attachment communication.
- `handleGetCurrentFile()` method in `ChatgptViewProvider` to read the active editor's file info.
- `buildQuestion()` now wraps code in fenced code blocks and prepends `[language, file]` context metadata.
- i18n key: `attachFileButtonTitle` (EN + ZH-CN).
- **Conversation history persistence** — conversations are now saved to `globalState` and survive window close/reopen.
  - `conversation-store.ts` — new module managing history CRUD (save/load/delete/clear, max 20 conversations).
  - History panel in the webview with click-to-restore and delete buttons.
  - Auto-generated titles from the first user message (first 30 chars).
  - "History" button in the more-actions menu to toggle the panel.
  - `load-history`, `load-conversation`, `delete-conversation` message types for frontend-backend communication.
- `OpenAIService.getConversationMessages()` — expose user/assistant messages for persistence.
- `OpenAIService.loadConversation()` — restore API context from saved messages.
- i18n keys: `historyTitle`, `historyEmpty`, `historyButtonName`, `historyButtonTitle` (EN + ZH-CN).
- History panel CSS with hover highlights, active state, and delete buttons.

### Changed

- Textarea layout restructured: action buttons and token bar are now embedded inside the textarea wrapper (ChatGPT/Claude-style), using a flex-column wrapper with grid-based auto-height inner and negative-margin footer overlay.
- `sendApiRequest` now creates a single conversation ID per session (not per question) and saves to history after each response.
- `clearSession` now also wipes all persisted conversation history.
- `clear-conversation` resets `currentConversationId` so the next question starts a fresh conversation.
- `resolveWebviewView` sends history list to the frontend on panel open.
- Support for `reasoningEffort` config (`low` / `medium` / `high`) for reasoning models.
- Model list updated to current OpenAI models: `gpt-6.2-astra`, `gpt-6.2-sol`, `gpt-6.1-terra`, `gpt-6-luna` (new default, the cheapest model), `gpt-5.6-sol`, `gpt-5.6-terra`, `gpt-5.6-luna`, `gpt-5.5`.
- Husky v9 + lint-staged for pre-commit ESLint and Prettier checks.
- commitlint for Conventional Commits enforcement on commit messages.
- `.editorconfig` for consistent editor settings across contributors.
- `.prettierignore` to exclude build artifacts from formatting.
- New npm scripts: `lint`, `lint:fix`, `format`, `format:check`.
- Bilingual README: English (`README.md`) and Chinese (`README.zh-CN.md`).
- Migrated `maxTokens` default from `1024` → `4096` (package.json and config.ts aligned).
- Migrated `temperature` default from `1` → `0.2` (package.json and config.ts aligned).
- Upgraded Husky from v1 to v9, using `.husky/` directory instead of package.json config.
- Replaced `pretty-quick` with `lint-staged` for more granular pre-commit checks.
- Replaced `vcm-cli` with `commitlint` + `@commitlint/config-conventional`.
- Upgraded Volta Node version from `16.20.0` to `20.18.0` (required by new toolchain).
- Formatted all source files with Prettier.

### Removed

- `top_p` config — redundant when used alongside `temperature`; removed from package.json, config.ts, extension.ts, and NLS files.
- `withContent` config — no longer used after the OpenAI SDK migration; removed from package.json, config.ts, and extension.ts.
- Conflicting `.prettierrc.js` (kept `.prettierrc` as single source of truth).
- Boilerplate `vsc-extension-quickstart.md`.
- `delay` dependency (replaced by the webview-ready handshake).

### Fixed

- The default API base URL `https://api.openai.com` was passed to the `openai` SDK as-is, which expects the `/v1` path (`https://api.openai.com/v1`), so requests went to the wrong URL. The default is now empty (SDK default), and the old default is not migrated.
- API Key input boxes showed the raw i18n key as placeholder (`placeHolder` vs `placeholder` key mismatch); the key is now also entered in a password field.
- Missing English text for the send button tooltip.

- DOM overwrite bug: all `add-answer` messages used `currentConversationId` as DOM element ID, causing every answer in a conversation to overwrite the first answer bubble. Each request now generates a unique `currentMessageId`.
- Frontend prompt concatenation leaked file content into the user bubble; `attachedContent` is now sent as a separate field and only concatenated on the backend.
- Token progress bar did not include history messages in its estimate; now counts all `.msg-content` elements.
- `clearSession()` did not send `clear-conversation` to the webview, leaving stale messages on screen.
- Token bar showed "~1 tokens" on empty input due to history characters; label now only appears when the user has typed content.
- o-series reasoning models no longer receive `temperature` parameter (API would reject it); `reasoning_effort` is sent instead.
- Changing model / temperature / maxTokens / reasoningEffort mid-conversation no longer resets the context and overwrites the saved conversation history.
- Updating the API key, `apiBaseUrl` or `organization` now takes effect on the next request without reloading the window.
- o-series reasoning models now send `max_completion_tokens` instead of `max_tokens` (which the API rejects).
- `temperature: 0` was silently replaced by `0.2`; it is now respected.
- "Apply" diff: the end anchor is searched after the start anchor and matched by relative indentation, so common closing lines like `}` no longer pick the wrong range. CRLF line endings are preserved.
- "Apply" diff now re-indents AI code to the target position (full-file mode: the start anchor line; selection mode: the first selected line). Relative indentation is preserved, 2/4-space indent units are converted to the editor's `tabSize`, and tabs/spaces follow the editor's `insertSpaces`. Selections that start inside leading whitespace are expanded to the line start so both diff sides carry full indentation.
- "Apply" diff contents are now tied to the diff tab: the old implementation disposed the virtual document provider when the diff became invisible and force-disposed it after 5 minutes. Diff documents also use the real file extension instead of the language ID, so both sides get syntax highlighting.
- Messages sent before the webview finished loading are now queued and delivered in order after the webview reports `webview-ready`. Previously only the last pending message was kept, and the first open relied on a fixed 250 ms delay.
- The model name in the panel footer always showed "ChatGPT" because the extension never sent `set-chatgpt-config`; it is now sent when the panel loads and whenever `model` / `customModel` changes.
- Integration tests could not run: esbuild only bundles `src/extension.ts`, so `out/test/suite/index.js` referenced by the "Extension Tests" launch config was never produced. Tests are now compiled with `tsconfig.test.json` into `out-test/` (excluded from the VSIX), the launch config builds both before running, and `npm run test:integration` runs them headlessly. The placeholder test was replaced with activation, command-registration and `DiffApplyManager` accept / reject / conflict tests.
- `vscode:prepublish` called `rimraf`, which was not a declared dependency (it was only installed transitively). It now uses Node's built-in `fs.rmSync`.
- "Stop generating" no longer shows an extra `Request was aborted` error bubble; the partial answer is kept in context and saved to history.
- "Insert code" now escapes `}` and `\` (not just `$`), so code containing snippet syntax is inserted verbatim.

### Security

- Webview now enforces a Content Security Policy (nonce-based scripts, no inline handlers, no remote connections), and all Markdown rendered from model output is sanitized with DOMPurify to prevent XSS.
- API key is now stored in VS Code SecretStorage instead of plain-text `globalState`; existing keys are migrated on startup and are no longer written back to `settings.json`.

### Changed

- WebView third-party libraries (highlight.js, marked, DOMPurify, turndown) are now npm dependencies bundled by esbuild into `media/dist/vendor.js` (entry: `src/webview/vendor.js`), replacing the hand-copied files in `media/`. This makes them visible to `npm audit` / Dependabot. Upgrades: marked 4.2.12 → 18 (code highlighting moved to `marked-highlight`; headings no longer get auto-generated `id`s), highlight.js 11.7 → 11.12 (only the ~37 "common" languages are bundled; others render as plain text), turndown 7.1.1 → 7.2. Code blocks with a known language tag are now highlighted as that language instead of auto-detected. The project's own code color theme was renamed from `media/highlight.min.css` to `media/code-theme.css`.
- Minimum VS Code version raised from `1.73.0` to `1.90.0` (Node.js 20, required by `openai` v6).
- **Own settings page** — all options moved out of VS Code Settings into a dedicated settings tab (gear icon in the chat panel title bar, or **ChatGPT: Open Settings**). Categories: General, Account & API, Models, Prompts, Context Menu, Conversation History, About. Changes save immediately with inline validation and per-item "Reset to default". `contributes.configuration` was removed from `package.json`, so nothing shows up when searching `chatgpt` in VS Code Settings, and per-workspace overrides are no longer possible.
- Settings are stored in the extension's `globalState` (only changed values are kept, so built-in prompts follow the UI language). A new **Sync settings** switch (on by default) adds them to VS Code Settings Sync; the API Key and conversation history are never synced.
- Existing `chatgpt.*` values in `settings.json` are migrated once on first launch (user-level first, then workspace). A model that has been shut down or announced for shutdown is dropped in favor of the default model; any other model that is not in the list (e.g. one from an OpenAI-compatible service) becomes the custom model name. A plain-text `chatgpt.gpt.apiKey` is moved to SecretStorage and the user is asked to delete it from `settings.json`.
- Temperature is validated to `0–2`, max tokens to `>= 1`.
- Conversation history is now ordered and trimmed by **last activity** instead of creation time: continuing **or opening** an old conversation moves it to the top, and when the 20-conversation limit is exceeded the least recently used one is removed. Conversations get a new `updatedAt` field; data saved by older versions falls back to `createdAt`. The history list shows the last activity time.
- New **Reasoning max tokens** setting (default `16384`) for reasoning models, sent as `max_completion_tokens`. Hidden reasoning tokens count toward this limit, so the 4096 `maxTokens` default was often exhausted before any answer was produced.
- Removed all previous models from the list, as OpenAI has shut them down or announced their shutdown: `gpt-3.5-turbo`, `gpt-4`, `gpt-4-turbo`, `o1`, `o3-mini`, `o4-mini` (shut down 2026-10-23), `o3` (2026-12-11), `gpt-4o`, `gpt-4o-mini`, `gpt-4o-2024-11-20` (2027-01-14). A saved model that is no longer in the list falls back to the default model.
- GPT-5 and later models are now treated as reasoning models (previously only `o*`): they get `max_completion_tokens` and `reasoning_effort` instead of `max_tokens` and `temperature`, which these models reject. Temperature and Max tokens now only apply to non-reasoning custom models.
- The token usage bar in the chat panel now uses the selected model's context window (1,050,000 for listed models) instead of a fixed 128K.
- **Model list from the API** — the settings page fetches the models available to your account from `GET /models` of the configured API base URL (using the same base URL, API key and organization as chat requests), so models from OpenAI-compatible services can be picked directly. Non-chat models (embeddings, audio, transcription, images, moderation, …) are filtered out by name; models with a `shutdown_date` are labelled. The list is cached per base URL on this machine (not synced), refreshed automatically when the settings page opens and the cache is older than a day or the API key / base URL / organization changed, and can be refreshed manually. On failure the previous result and the built-in recommended models are kept. The model field is now a searchable combobox, and a saved model that is neither built-in nor in the fetched list falls back to the default model.
- New **Reasoning parameters** setting: Auto (by model name, the previous behavior) / Reasoning model / Non-reasoning model, for OpenAI-compatible models whose names are detected incorrectly.
- The API Key is now entered directly on the settings page (**Account & API**: password field with show/hide, Save, and a two-click Clear) instead of VS Code input boxes. All API Key pop-ups were removed: activation no longer prompts when no key is set, sending a message without a key shows a hint in the chat panel and opens the settings page, and the chat panel no longer has its own API Key button. Viewing saved conversations no longer requires a key.
- The gear icon in the chat panel title bar (or **ChatGPT: Open Settings**) is now the only way into settings: the "Settings | Context menu prompts" links on the welcome screen and the Settings / API Key buttons in the chat panel's ⋯ menu were removed.
- When a reasoning model exhausts its token limit without producing an answer, a clear error is shown instead of an empty bubble.
- Internal refactor (no behavior change): `customPrompt1` / `customPrompt2` / `adhoc` / built-in context-menu commands share one selection + prompt helper; pure logic moved out of `ChatgptViewProvider` into `code-merge.ts`, `prompt-builder.ts` and `pending-message-queue.ts`.
- Added mocha unit tests for `code-indent`, `text-replace`, `code-merge`, `prompt-builder`, `pending-message-queue` and `ConversationStore` (`npm run test:unit`, no VS Code instance needed). `npm test` now also runs them.

---

## [0.1.4] — Previous Releases

### Added

- Custom model name input field in settings.
- Reordered config items to surface frequently used settings.
- "Update API Key" button for managing keys stored in global state.
- Support for `gpt-4-0613`, `gpt-4-32k`, `gpt-4-32k-0613` models.
- Support for `gpt-3.5-turbo-16k`, `gpt-3.5-turbo-0613`, `gpt-3.5-turbo-16k-0613` models.
- Internationalization support (English and Chinese).

### Fixed

- Error messages for HTTP 400/401/403/404/429/500 were being swallowed by overly long context error dialogs.
- Input box height not restoring after losing focus.
- "Update settings" and "Update prompts" button titles displaying incorrectly.

### Changed

- Removed legacy webview.js file.
- Removed unused i18n config entries from settings.
- Refactored code structure for better readability and maintainability.
- Consolidated duplicated type declarations with unified inheritance.
- Optimized prompt construction logic for text models.
