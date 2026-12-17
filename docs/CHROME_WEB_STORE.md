# Chrome Web Store Publishing Guide

This document contains everything required to submit **Side Panel Agent for Gemini** to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).

---

## 1. Prerequisites

1. Register a Chrome Web Store Developer account at `https://chrome.google.com/webstore/devconsole` (one-time **$5 USD** registration fee, 2-Step Verification required).
2. Verify your contact email in the **Account** tab of the Developer Dashboard.
3. Host `PRIVACY.md` at a public URL (`https://raw.githubusercontent.com/brukg/gemini-chrome-extension/main/PRIVACY.md`) and paste that URL into the **Privacy Policy** field.

---

## 2. Build the Upload Package & Store Graphics

```bash
npm run typecheck
npm test
npm run package:cws    # Outputs release/side-panel-agent-for-gemini-cws.zip (strips "key" for CWS)
npm run store-assets   # Outputs 24-bit RGB screenshots & promo tile in store-assets/
```

Upload:
- **Package ZIP**: `release/side-panel-agent-for-gemini-cws.zip` (note: `"key"` is stripped from `manifest.json` as required by the Chrome Web Store; use `release/side-panel-agent-for-gemini.zip` for direct GitHub Release sideloading)
- **Icon**: `public/icons/icon-128.png` (`128×128`)
- **Screenshots (`1280×800`, 24-bit RGB PNG)**:
  - `store-assets/screenshot-1-sidepanel-1280x800.png`
  - `store-assets/screenshot-2-agent-approvals-1280x800.png`
  - `store-assets/screenshot-3-canvas-and-tools-1280x800.png`
- **Small Promo Tile (`440×280`, 24-bit RGB PNG)**:
  - `store-assets/promo-small-440x280.png`

---

## 3. Store Listing Copy (Ready to Paste)

- **Extension Name**: `Side Panel Agent for Gemini`
- **Short Summary** (121 chars — within 132-char limit):
  `Unofficial Chrome Side Panel assistant and browser agent for Google Gemini — chat, inspect, and automate across any tab.`
- **Category**: `Productivity`
- **Detailed Description**:
  > Side Panel Agent for Gemini is an independent, unofficial Chrome extension (not affiliated with or endorsed by Google LLC) that brings Google Gemini into your Chrome Side Panel across every tab.
  >
  > **Key Features:**
  > - **Works Out of the Box (No API Key Required)**: Uses your active signed-in Chrome `gemini.google.com` session directly in the background with zero extra tabs opened, or switch in one click to Chrome Built-in AI (Gemini Nano) or your own Gemini API key.
  > - **Header Model Switcher**: Switch between Fast, Thinking, and Pro (or API models) right from the Side Panel.
  > - **Rich `+` Context & Tools Menu**: Upload images, PDFs, code, and text files; attach page text, selected text, console logs, full/annotated screenshots, region snips, or YouTube transcripts; and toggle Deep Research, Canvas, Create Image, or Guided Learning.
  > - **Autonomous Browser Agent with Safety Gates**: Read page elements, fill forms, click controls, navigate, and organize multi-tab Gemini Tab Groups with step-by-step confirmation prompts (`Ask`, `Auto-safe`, `Full Auto`), domain blocklists, automatic password redaction (`[REDACTED]`), and CAPTCHA human hand-offs.
  > - **Productivity Extras**: Floating selection toolbar (`Ask`, `Explain`, `Summarize`, `Translate`, `Rewrite`), YouTube timestamp jumping, sandboxed Canvas HTML/SVG preview, voice dictation, persistent memory, `/slash` workflow recording, and scheduled tasks.

---

## 4. Privacy Practices & Permission Justifications (Ready to Paste)

### Single Purpose Description
> Provides an interactive AI assistant and user-controlled browser automation workspace inside the Chrome Side Panel so users can summarize, inspect, and automate tasks on web pages they are actively viewing.

### Permission Justifications

| Permission | Justification |
| :--- | :--- |
| `sidePanel` | Renders the primary assistant UI beside any open webpage inside Chrome's native Side Panel. |
| `activeTab` | Reads visible content, selections, and screenshots from the tab the user actively invokes the extension on. |
| `tabs` | Lists open tabs for `@tab` multi-tab context attachment and switches/navigates tabs during user-requested agent tasks. |
| `declarativeNetRequestWithHostAccess` | Sets `Origin` and `Referer` headers on background extension `fetch` requests to `gemini.google.com` and `content-push.googleapis.com` / `push.clients6.google.com` so signed-in requests work without opening any extra Gemini tabs. |
| `cookies` | Reads `SAPISID` / `__Secure-3PAPISID` strictly for `https://gemini.google.com` to sign background session requests with `SAPISIDHASH`. |
| `tabGroups` | Organizes related research or workflow tabs into a labeled `Gemini` Chrome tab group when requested by the user. |
| `scripting` | Dynamically injects the page-inspection content script or user-approved helper scripts when needed after page load. |
| `storage` | Persists user settings, chat history, custom `/slash` workflows, persistent memory, site permission rules, and scheduled tasks locally in `chrome.storage.local` / `chrome.storage.session`. |
| `contextMenus` | Adds right-click menu shortcuts (*Ask Gemini about this page*, *Summarize this page*, *Explain selection*) to send context straight to the Side Panel. |
| `alarms` | Runs user-configured recurring browser workflows on the schedule interval chosen by the user. |
| `notifications` | Displays a summary desktop notification when a user-created scheduled task completes. |
| `debugger` *(Optional)* | Optional permission requested only if the user enables **Enhanced CDP Debugger** in Settings for full accessibility trees, background tab screenshots, and network/console diagnostics. |
| `<all_urls>` *(Host Permissions)* | Allows the user to chat with, summarize, capture screenshots of, and automate tasks on any website they choose to open in Chrome. Users can block specific domains anytime in Settings. |

### Data Usage Declarations
- **Website Content**: Yes — only read and sent to the user's chosen AI provider (`gemini.google.com` or `generativelanguage.googleapis.com`) when the user submits a prompt or attaches page context.
- **User Activity / Personal Communications / Financial / Health / Location**: No data is collected by the extension developer; password inputs are redacted (`[REDACTED]`).
- **Certify Limited Use disclosures**: Check all three Chrome Web Store User Data Policy certifications (no sale, no unrelated use, no creditworthiness/lending use).

---

## 5. Automated Publishing via GitHub Actions

[`.github/workflows/publish-cws.yml`](../.github/workflows/publish-cws.yml) builds, tests, packages, and optionally publishes to the Chrome Web Store whenever you push a `v*` tag (e.g. `git tag v1.0.1 && git push origin v1.0.1`).

Configure these repository secrets in GitHub Settings -> Secrets and variables -> Actions:
- `CWS_EXTENSION_ID` — 32-character extension ID from the Chrome Web Store Developer Dashboard
- `CWS_CLIENT_ID` — Google Cloud OAuth 2.0 Client ID (with Chrome Web Store API enabled)
- `CWS_CLIENT_SECRET` — OAuth Client Secret
- `CWS_REFRESH_TOKEN` — OAuth Refresh Token authorized for `https://www.googleapis.com/auth/chromewebstore`
