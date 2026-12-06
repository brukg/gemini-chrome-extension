import { describe, expect, it } from 'vitest';
import {
  captureDomSnapshot,
  detectPageHazards,
  extractPageText,
  OVERLAY_ROOT_ID,
} from '../../src/content/dom-snapshot';

describe('dom-snapshot', () => {
  it('assigns refs, redacts passwords, traverses shadow DOM, and skips overlay', () => {
    document.body.innerHTML = `
      <main>
        <label for="email-input">Email Address</label>
        <input id="email-input" type="email" value="alice@example.com" />
        <input id="pw-input" type="password" aria-label="Password" value="supersecret123" />
        <button id="submit-btn">Sign In</button>
        <div id="shadow-host"></div>
      </main>
      <div id="${OVERLAY_ROOT_ID}">
        <button>Stop Overlay Button</button>
      </div>
    `;

    const shadowHost = document.getElementById('shadow-host')!;
    const shadow = shadowHost.attachShadow({ mode: 'open' });
    shadow.innerHTML = `<button id="shadow-btn">Shadow Action</button>`;

    const snap = captureDomSnapshot();

    expect(snap.tree).toContain('Email Address');
    expect(snap.tree).toContain('alice@example.com');
    expect(snap.tree).toContain('[REDACTED]');
    expect(snap.tree).not.toContain('supersecret123');
    expect(snap.tree).toContain('Sign In');
    expect(snap.tree).toContain('Shadow Action');
    expect(snap.tree).not.toContain('Stop Overlay Button');
    expect(snap.hazards.hasPasswordField).toBe(true);
  });

  it('extracts clean page text while skipping scripts, styles, and supporting pagination', () => {
    document.body.innerHTML = `
      <style>.hidden { color: red; }</style>
      <script>window.__secret = "skip me";</script>
      <article id="main-article">
        <h1>Quarterly Report</h1>
        <p>Revenue grew 25% year over year.</p>
      </article>
      <div id="${OVERLAY_ROOT_ID}">Overlay text should be ignored</div>
    `;

    const full = extractPageText();
    expect(full.text).toContain('Quarterly Report');
    expect(full.text).toContain('Revenue grew 25% year over year.');
    expect(full.text).not.toContain('skip me');
    expect(full.text).not.toContain('Overlay text');

    const paged = extractPageText({ selector: '#main-article', offset: 0, limit: 120 });
    expect(paged.text).toContain('Quarterly Report');
    expect(paged.hasMore).toBe(false);
  });

  it('detects CAPTCHA iframes and turnstile widgets', () => {
    document.body.innerHTML = `
      <iframe src="https://challenges.cloudflare.com/turnstile/v0/api.js"></iframe>
    `;
    const hazards = detectPageHazards(document);
    expect(hazards.hasCaptcha).toBe(true);
    expect(hazards.captchaType).toBe('Cloudflare Turnstile');
  });
});
