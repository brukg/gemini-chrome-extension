# Privacy Policy — Side Panel Agent for Gemini

**Last Updated:** December 6, 2026

**Side Panel Agent for Gemini** ("the Extension") is an independent, open-source Chrome extension. We take your privacy seriously and designed the Extension so **your data stays on your device and is sent only to the AI backend you choose**.

---

## 1. Data We Do NOT Collect

- We do **not** operate any backend servers, analytics, telemetry, crash trackers, or advertising SDKs.
- We do **not** collect, sell, rent, or transfer your browsing history, page contents, prompts, files, or API keys to any developer or third party.

---

## 2. Data Stored Locally on Your Device

The Extension stores the following strictly inside Chrome's local extension storage (`chrome.storage.local` and ephemeral `chrome.storage.session`):

- Your chosen connection provider (`Signed-in Gemini Web`, `Chrome Built-in AI`, or `Gemini API Key`).
- Optional Gemini API key and custom endpoint URL (if you select API Key mode).
- Preferences (theme, permission mode, site allow/block overrides, custom instructions, and persistent memory facts you enter).
- Chat history, recorded workflow `/shortcuts`, and scheduled task configurations.
- Ephemeral bridge tab state (`chrome.storage.session`, cleared when the browser closes).

You can delete individual conversations, memories, shortcuts, or all extension data at any time from the Extension UI or by removing the Extension in `chrome://extensions`.

---

## 3. Data Sent to External Services (Only at Your Request)

When you submit a message, attach context, or run a workflow/schedule:

- **Signed-in Gemini Web mode (default)**: Your prompt, attached files, and page context you choose to share are sent inside your own browser session to `https://gemini.google.com` under your Google account and Google's Privacy Policy.
- **Chrome Built-in AI mode**: Inference runs locally on your device via Chrome's Prompt API; no prompt data leaves your browser.
- **Gemini API Key mode (optional)**: Requests are sent directly from your browser to `https://generativelanguage.googleapis.com` (or your configured Base URL) authenticated with the `x-goog-api-key` header.

---

## 4. Safeguards on Sensitive Web Data

- **Password Redaction**: Values inside `<input type="password">` fields are always redacted as `[REDACTED]` in DOM snapshots and workflow recordings.
- **Permission Gates & Blocklists**: You can require explicit approval before any page click/type action, block domains in Settings, and prevent modifications on restricted browser pages (`chrome://`, Chrome Web Store, etc.).
- **Human Hand-off**: The Extension never attempts to bypass CAPTCHAs or anti-bot checks and pauses for your direct interaction.

---

## 5. Chrome Web Store Limited Use Compliance

The use of information received from Google Chrome APIs adheres to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq/), including the Limited Use requirements.

---

## 6. Contact

For privacy questions or security reports, open an issue in the project repository or contact the repository maintainer listed in your Chrome Web Store developer profile.
