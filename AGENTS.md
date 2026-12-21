# Project Rules: Side Panel Agent for Gemini

## Mandatory Screenshot Proof

- Every feature, UI change, or site-adapter bugfix MUST be verified in real Chromium with the built `dist/` extension loaded.
- Capture and visually inspect screenshots of **every** changed functionality as proof before claiming work is done or creating a release tag.
- Link every proof screenshot in the final reply to the user.

## Real Website Verification (No Fake-Fixture-Only Claims)

- Never rely solely on local HTML mock fixtures to verify real-world site adapters (X, LinkedIn, Reddit, Hacker News, GitHub).
- Local fixtures may still be used for fast regression CI, but always probe and verify against the **real live site DOM** before shipping a fix or claiming support.
- For X (`x.com`), remember that modern X (2026) uses plain `<article>` elements with `div[role="group"]`, `data-engagement-action` (`reply`, `retweet`, `like`, `bookmark`), `aria-label` attributes, and `div[dir="auto"][lang]` text nodes rather than legacy `data-testid="tweet"` / `data-testid="tweetText"` selectors. Keep both modern and legacy selectors working.

## Writing Style

- Do not use em dashes anywhere in code, comments, docs, or commit messages.
