# Gemini in Chrome

An open-source Chrome Manifest V3 extension that puts **Google Gemini** inside your Chrome **Side Panel** across every tab — bringing **Claude in Chrome**-style page reading, autonomous multi-step browser control, multi-tab workflows, recorded shortcuts, scheduled tasks, and transparent approval gates to the Gemini API.

## Features

- **Native Chrome Side Panel (`Alt+G`)**: Chat alongside any webpage without losing context. Switch seamlessly between **Ask** mode (Q&A with attached page & tab context) and **Agent** mode (autonomous multi-step browser actions).
- **22 Browser Automation Tools**:
  - **Inspect & Read**: `read_page` (compact `[e1]`, `[e2]` interactive accessibility tree across open Shadow DOM & same-origin iframes), `get_page_text`, `take_screenshot` (with optional numbered Set-of-Mark element badges), `get_selected_text`, `find_in_page`, `get_console_logs`, `get_accessibility_tree`.
  - **Interact**: `click_element`, `type_text` (React/Vue/Angular controlled-input compatible), `press_key`, `select_option`, `scroll_page`, `hover_element`, `wait`.
  - **Multi-Tab & Navigation**: `navigate`, `list_tabs`, `open_tab`, `switch_tab`, `close_tab`, `group_tabs` (organizes tabs into a labeled **Gemini** Chrome tab group).
  - **Developer & Safety**: `evaluate_js` (CDP-backed, always high-risk gated) and `request_human_help`.
- **Visual Grounding & Screenshots**: Capture full visible tabs, snip custom rectangular regions on the page, paste or drag-and-drop images into the composer, and toggle Set-of-Mark badges.
- **On-Page Agent Presence**: When Agent mode runs on a webpage, an isolated Shadow DOM overlay renders a subtle glowing viewport border, target highlights on clicked/typed elements, and a floating **Stop** pill.
- **Safety & Human Control**:
  - Three permission modes: **Ask each** (`ask`), **Auto-safe** (`auto-safe`), and **Full Auto** (`auto`).
  - Automatic risk classification: destructive/financial buttons (`Delete`, `Buy`, `Pay`, `Checkout`, etc.), password/payment fields, `close_tab`, and `evaluate_js` are flagged **High Risk**.
  - Per-site allow overrides (`Allow safe on <host>`) and a domain blocklist.
  - Password field values are always redacted (`[REDACTED]`) in snapshots and workflow recordings.
  - Built-in **CAPTCHA & Login Hand-off**: Gemini pauses and asks you to complete anti-bot or login checks directly in the browser before resuming.
- **Workflows & `/shortcuts`**: Record real browser clicks/typing/selections as reusable workflows or create custom `/slash` prompt commands, accessible right from the composer with `/` autocomplete.
- **Multi-Tab `@` Mentions & Tab Grouping**: Mention `@` in the composer or use the `Tabs` picker to attach multiple open tabs and group them into a Chrome Tab Group.
- **Scheduled Tasks**: Run recurring Gemini checks using `chrome.alarms` with desktop notifications and run logs.
- **Modern Gemini API Support**: Streams SSE responses via `generativelanguage.googleapis.com/v1beta` (with customizable Base URL), supports model sync (`gemini-3.8-flash`, `gemini-4-carbon`, `gemini-4-neon`, `gemini-3.7-flash`, `gemini-3.5-flash-lite`, plus custom model IDs), displays collapsible **Thinking** blocks, and preserves opaque `thoughtSignature` tokens verbatim across multi-turn tool calls.

## Quick Install (Unpacked in Chrome)

1. **Clone and build**:
   ```bash
   git clone <your-repo-url> gemini-chrome-extension
   cd gemini-chrome-extension
   npm install
   npm run build
   ```
2. **Load into Google Chrome**:
   - Open `chrome://extensions`
   - Enable **Developer mode** (top right)
   - Click **Load unpacked**
   - Select the generated `dist/` folder
3. **Connect your Gemini API key**:
   - Click the **Gemini in Chrome** toolbar icon (or press `Alt+G`)
   - Get a key from [Google AI Studio](https://aistudio.google.com/apikey)
   - Paste your API key and click **Verify & Connect**

## Keyboard Shortcuts & Context Menus

- `Alt+G` — Open the Gemini Side Panel
- `Alt+Shift+G` — Capture a screenshot of the active tab and open Gemini with it attached
- **Right-click context menus**:
  - *Ask Gemini about this page*
  - *Summarize this page with Gemini*
  - *Ask Gemini about "\<selection\>"*
  - *Explain selection with Gemini*

Customize Chrome shortcuts anytime at `chrome://extensions/shortcuts`.

## Architecture

```text
src/
├── background/         # MV3 Service Worker: Port hub, CDP wrapper, tab manager,
│                       # 22-tool policy executor, agent loop, alarm scheduler
├── content/            # Self-contained IIFE content script: DOM snapshotter,
│                       # action executor, Shadow DOM overlays, workflow recorder
├── gemini/             # Pure fetch SSE client, tool declarations, history manager
├── shared/             # Types, curated models, safety risk engine, storage, Markdown
├── sidepanel/          # React 19 + Tailwind CSS v4 Side Panel UI
└── options/            # Full-page Extension Options UI
```

## Permissions & Privacy

- `storage` — Stores your API key, settings, chats, shortcuts, and schedules locally in `chrome.storage.local`.
- `sidePanel`, `activeTab`, `tabs`, `tabGroups`, `scripting` — Enables reading/acting on open tabs and organizing Gemini tab groups.
- `contextMenus`, `alarms`, `notifications` — Powers right-click actions and scheduled task runs.
- `debugger` — Optional **Enhanced CDP** mode (disabled by default) for full browser Accessibility Trees, background tab screenshots, network/console capture, and `evaluate_js`. Chrome displays its standard debugging infobar whenever attached.

Your API key is sent only to your configured Gemini API Base URL via the `x-goog-api-key` header and is never logged or transmitted elsewhere.

## Development & Testing

```bash
npm run typecheck   # TypeScript strict check
npm test            # Vitest unit test suite
npm run build       # Production Vite + esbuild bundle in dist/
npm run test:e2e    # Real Chromium extension E2E test (under xvfb-run)
npm run package     # Creates release/gemini-in-chrome-v1.0.0.zip
```

## License

[MIT](LICENSE)
