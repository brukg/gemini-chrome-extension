# Gemini in Chrome

An open-source Chrome Manifest V3 extension that lets you use **Google Gemini in any browser tab** via Chrome's **Side Panel** — just like Claude in Chrome, **with zero API key required**.

It uses your already signed-in `gemini.google.com` Google session in Chrome by default (and also supports Chrome Built-in AI / Gemini Nano or an optional Gemini API key).

## Highlights

- **Zero API Key Required (Default)**: Connects automatically using your existing signed-in Google Gemini Chrome session (`https://gemini.google.com/app`) in a quiet background tab. No API keys or extra billing setup needed.
- **Native Chrome Side Panel (`Alt+G`)**: Chat alongside any webpage in **Ask** mode (page & tab Q&A) or **Agent** mode (autonomous multi-step browser actions).
- **22 Browser Automation Tools**:
  - **Inspect & Read**: `read_page` (compact `[e1]`, `[e2]` interactive accessibility tree across open Shadow DOM & same-origin iframes), `get_page_text`, `take_screenshot` (with optional numbered Set-of-Mark element badges), `get_selected_text`, `find_in_page`, `get_console_logs`, `get_accessibility_tree`.
  - **Interact**: `click_element`, `type_text` (React/Vue/Angular controlled-input compatible), `press_key`, `select_option`, `scroll_page`, `hover_element`, `wait`.
  - **Multi-Tab & Navigation**: `navigate`, `list_tabs`, `open_tab`, `switch_tab`, `close_tab`, `group_tabs` (organizes tabs into a labeled **Gemini** Chrome tab group).
  - **Developer & Safety**: `evaluate_js` (CDP-backed, always high-risk gated) and `request_human_help`.
- **Visual Grounding & Screenshots**: Capture full visible tabs, drag-snip custom regions on the page, or paste/drop images right into the composer.
- **On-Page Agent Presence**: An isolated Shadow DOM overlay renders a subtle viewport glow, element highlights, and a floating **Stop** button whenever Agent mode acts on a page.
- **Safety & Human Control**:
  - Permission modes: **Ask each** (`ask`), **Auto-safe** (`auto-safe`), and **Full Auto** (`auto`).
  - Destructive/financial buttons (`Delete`, `Buy`, `Pay`, `Checkout`), password/card fields, `close_tab`, and `evaluate_js` are flagged **High Risk**.
  - Password values are always redacted (`[REDACTED]`) in snapshots and workflow recordings.
  - Built-in **CAPTCHA & Login Hand-off** pauses and returns control to you instead of attempting to bypass challenges.
- **Workflows, `/shortcuts`, `@` Tab Mentions & Scheduled Tasks**: Record browser interactions as reusable `/slash` commands, mention `@` tabs to attach multi-tab context, and schedule recurring runs via `chrome.alarms`.
- **3 Connection Modes in Settings**:
  1. **Signed-in Gemini Web** (default — uses your active Chrome login, no API key)
  2. **Chrome Built-in AI (Gemini Nano)** (local on-device Chrome Prompt API, no API key)
  3. **Gemini API Key** (optional direct REST streaming with Thinking & native tool schemas)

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
3. **Start using Gemini in any tab**:
   - Make sure you are signed into [gemini.google.com](https://gemini.google.com) in Chrome
   - Click the **Gemini in Chrome** toolbar icon or press `Alt+G`
   - Ask about the current page or switch to **Agent** mode to automate actions!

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
├── background/         # MV3 Service Worker: Port hub, Gemini Web bridge controller,
│                       # CDP wrapper, tab manager, 22-tool executor, agent loop, scheduler
├── content/            # Classic IIFE scripts: page automation (content.js) and
│                       # signed-in Gemini Web bridge (gemini-web-bridge.js)
├── gemini/             # Web tool protocol, Built-in AI (Nano) adapter, REST SSE client,
│                       # 22 tool definitions, history manager
├── shared/             # Types, models, safety risk engine, storage, Markdown sanitizer
├── sidepanel/          # React 19 + Tailwind CSS v4 Side Panel UI
└── options/            # Full-page Extension Options UI
```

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
