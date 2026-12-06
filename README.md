# Gemini in Chrome

An open-source Chrome Manifest V3 extension that lets you use **Google Gemini in any browser tab** via Chrome's **Side Panel** — just like Claude in Chrome, **with zero API key required**.

It uses your already signed-in `gemini.google.com` Google session in Chrome by default, and also supports Chrome Built-in AI (Gemini Nano) or an optional Gemini API key.

## Highlights

- **Zero API Key Required (Default)**: Connects automatically to your active signed-in `https://gemini.google.com/app` session in a quiet background tab.
- **Header Model Switcher**:
  - In **Gemini Web** mode: switch live between **Fast**, **Thinking**, and **Pro** (or sync models directly from `gemini.google.com`'s `<bard-mode-switcher>`).
  - Switch in one click between **Gemini Web**, **Chrome Built-in AI (Gemini Nano)**, and **Gemini API Key** (`gemini-3.8-flash`, `gemini-4-carbon`, `gemini-4-neon`, custom models + Thinking Level).
- **Rich `+` Add & Tools Menu**:
  - **Add Files & Media**: Upload images, PDFs, code, CSV, Markdown, or text files; paste from clipboard; or open **Add from Google Drive** in Gemini Web.
  - **Browser Context**: Attach current page text, selected text, full screenshot, **Set-of-Mark annotated screenshot (`[e1]` labels)**, region snip, console warnings & errors, **YouTube video transcript**, or open tabs (`@`).
  - **Gemini Tools & Modes**: Toggle **Deep Research**, **Canvas**, **Create Image**, and **Guided Learning**.
- **23 Browser Automation Tools (Agent Mode)**:
  - `read_page`, `get_page_text`, `take_screenshot`, `get_selected_text`, `find_in_page`, `get_console_logs`, `get_accessibility_tree`, `get_youtube_transcript`, `click_element`, `type_text`, `press_key`, `select_option`, `scroll_page`, `hover_element`, `wait`, `navigate`, `list_tabs`, `open_tab`, `switch_tab`, `close_tab`, `group_tabs`, `evaluate_js`, `request_human_help`.
- **Floating Selection Toolbar**: Highlight text on any webpage to get instant **Ask**, **Explain**, **Summarize**, **Translate**, and **Rewrite** pills (can be toggled in Settings).
- **YouTube Video Assistant**: Extract timestamped captions with one click and jump the video player directly by clicking `[MM:SS]` timestamps inside Gemini's replies.
- **Sandboxed Canvas Preview, Voice Input & Read Aloud**: Preview generated HTML/SVG artifacts inside a sandboxed `<iframe sandbox="">`, dictate prompts with microphone voice input, listen to responses via speech synthesis, or regenerate/edit prompts inline.
- **Persistent Memory, Workflows & Schedules**: Store persistent facts Gemini remembers across tabs, record browser interactions as `/slash` shortcuts, and schedule recurring tasks with `chrome.alarms`.
- **Safety & Human Control**: `ask` / `auto-safe` / `auto` permission modes, high-risk approval gates, password redaction (`[REDACTED]`), domain blocklists, and CAPTCHA/login human hand-off pausing.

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
   - Ensure you are signed into [gemini.google.com](https://gemini.google.com) in Chrome
   - Click the **Gemini in Chrome** toolbar icon or press `Alt+G`

## Keyboard Shortcuts & Context Menus

- `Alt+G` — Open the Gemini Side Panel
- `Alt+Shift+G` — Capture a screenshot of the active tab and open Gemini with it attached
- **Right-click context menus**: *Ask Gemini about this page*, *Summarize this page with Gemini*, *Ask Gemini about "\<selection\>"*, *Explain selection with Gemini*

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
