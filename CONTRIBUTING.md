# Contributing to Gemini in Chrome

Thank you for helping improve **Gemini in Chrome**!

## Prerequisites

- Node.js 22+ and npm
- Google Chrome or Chromium (for manual unpacked testing and E2E tests)

## Getting Started

```bash
npm install
npm run dev       # Rebuild dist/ automatically when src/ or public/ changes
```

After rebuilding `dist/`, click the refresh icon for **Gemini in Chrome** on `chrome://extensions`.

## Project Scripts

- `npm run typecheck` — Run `tsc --noEmit` across `src/` and `tests/`
- `npm test` — Run all Vitest unit tests under `tests/unit/`
- `npm run build` — Build clean production output into `dist/`
- `npm run test:e2e` — Launch Chromium with `--load-extension=./dist` under `xvfb-run` and run `tests/e2e/run-e2e.mjs` against a deterministic mock Gemini SSE server
- `npm run package` — Build and package a release archive under `release/`

## Guidelines

1. Keep `dist/content.js` and `dist/gemini-web-bridge.js` self-contained (IIFE, no runtime module imports) so Chrome injects them reliably on any webpage.
2. Preserve `thoughtSignature` and `functionCall.id` verbatim in Gemini conversation turns.
3. Never expose or persist `input[type="password"]` values in snapshots, tool outputs, or workflow recordings.
4. Keep safety checks (`src/shared/safety.ts`) strict and covered by unit tests whenever adding new tools.
5. Run `npm run typecheck && npm test && npm run build` before opening a pull request.
