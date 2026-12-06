# Side Panel Agent for Gemini

An unofficial, open-source Chrome Manifest V3 extension that lets you use **Google Gemini in any browser tab** via Chrome's **Side Panel** — just like Claude in Chrome, **with zero API key required**.

It uses your already signed-in `gemini.google.com` Google session in a dedicated background tab by default (keeping your other Gemini tabs untouched), and also supports Chrome Built-in AI (Gemini Nano) or an optional Gemini API key.

## Highlights

- **Zero API Key Required (Default)**: Connects automatically to your active signed-in `https://gemini.google.com/app` session in an isolated, pinned background tab with separate per-chat threads.
- **Header Model Switcher**:
  - In **Gemini Web** mode: switch live between **Fast**, **Thinking**, and **Pro** (or sync models directly from `gemini.google.com`'s `<bard-mode-switcher>`).
  - Switch in one click between **Gemini Web**, **Chrome Built-in AI (Gemini Nano)**, and **Gemini API Key** (`gemini-3.8-flash`, `gemini-4-carbon`, `gemini-4-neon`, custom models + Thinking Level).
- **Rich `+` Add & Tools Menu**:
  - **Add Files & Media**: Upload images, PDFs, code, CSV, Markdown, or text files; paste images/text from clipboard; or open **Add from Google Drive** in Gemini Web.
  - **Browser Context**: Attach current page text, selected text, full screenshot, **Set-of-Mark annotated screenshot (`[e1]` labels)**, region snip, console warnings & errors, **YouTube video transcript**, or open tabs (`@`).
  - **Gemini Tools & Modes**: Toggle **Deep Research**, **Canvas**, **Create Image**, and **Guided Learning**.
- **23 Browser Automation Tools (Agent Mode)**:
  - `read_page`, `get_page_text`, `take_screenshot`, `get_selected_text`, `find_in_page`, `get_console_logs`, `get_accessibility_tree`, `get_youtube_transcript`, `click_element`, `type_text`, `press_key`, `select_option`, `scroll_page`, `hover_element`, `wait`, `navigate`, `list_tabs`, `open_tab`, `switch_tab`, `close_tab`, `group_tabs`, `evaluate_js`, `request_human_help`.
- **Floating Selection Toolbar**: Highlight text on any webpage to get instant **Ask**, **Explain**, **Summarize**, **Translate**, and **Rewrite** pills (toggleable in Settings).
- **YouTube Video Assistant**: Extract timestamped captions with one click and jump the video player directly by clicking `[MM:SS]` timestamps inside Gemini's replies.
- **Sandboxed Canvas Preview, Generated Images, Voice Input & Read Aloud**: Preview HTML/SVG artifacts inside a sandboxed `<iframe sandbox="">`, download generated images, dictate prompts via `SpeechRecognition`, listen via `speechSynthesis`, or regenerate/edit prompts inline.
- **Persistent Memory, Workflows & Schedules**: Store persistent facts Gemini remembers across tabs, record browser interactions as `/slash` shortcuts, and schedule recurring tasks with `chrome.alarms`.
- **Safety & Human Control**: `ask` / `auto-safe` / `auto` permission modes, high-risk approval gates, optional `debugger` permission, password redaction (`[REDACTED]`), domain blocklists, and CAPTCHA/login human hand-off pausing.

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
   - Click the **Side Panel Agent for Gemini** toolbar icon or press `Alt+G`

## Chrome Web Store Publishing

Everything needed to publish to the Chrome Web Store is included in this repository:
- [PRIVACY.md](PRIVACY.md) — Privacy policy ready to host and link in the CWS Privacy tab
- [docs/CHROME_WEB_STORE.md](docs/CHROME_WEB_STORE.md) — Listing copy, single-purpose statement, per-permission justifications, and release checklist
- [.github/workflows/publish-cws.yml](.github/workflows/publish-cws.yml) — Automated tag-based CWS upload & publish workflow
- `npm run store-assets` — Generates `1280×800` 24-bit RGB screenshots and a `440×280` promo tile in `store-assets/`

## Keyboard Shortcuts & Context Menus

- `Alt+G` — Open the Gemini Side Panel
- `Alt+Shift+G` — Capture a screenshot of the active tab and open Gemini with it attached
- **Right-click context menus**: *Ask Gemini about this page*, *Summarize this page with Gemini*, *Ask Gemini about "\<selection\>"*, *Explain selection with Gemini*

## Development & Testing

```bash
npm run typecheck    # TypeScript strict check
npm test             # Vitest unit test suite
npm run build        # Production Vite + esbuild bundle in dist/
npm run test:e2e     # Real Chromium extension E2E test (under xvfb-run)
npm run store-assets # Generate Chrome Web Store 1280x800 & 440x280 RGB assets
npm run package      # Creates release/side-panel-agent-for-gemini-v1.0.0.zip
```

## License

[MIT](LICENSE)
