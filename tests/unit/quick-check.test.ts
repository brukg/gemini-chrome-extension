// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OVERLAY_ROOT_ID } from '../../src/content/dom-snapshot';
import {
  __resetQuickCheckForTests,
  installQuickCheck,
  scanQuickCheckTargets,
  setQuickCheckConfig,
} from '../../src/content/quick-check';
import { buildQuickCheckPrompt, buildQuickCheckTitle } from '../../src/shared/quick-check-prompts';
import type { QuickCheckTarget } from '../../src/shared/types';

function getShadowRoot(): ShadowRoot {
  const host = document.getElementById(OVERLAY_ROOT_ID);
  expect(host?.shadowRoot).toBeTruthy();
  return host!.shadowRoot!;
}

describe('quick-check prompt builder', () => {
  const sampleTarget: QuickCheckTarget = {
    platform: 'x',
    author: 'Ada Lovelace',
    handle: '@ada',
    timestamp: '2026-12-20T10:00:00Z',
    text: 'Benchmark shows 2x faster inference with quantized weights.',
    quotedText: 'Original thread discussing memory bandwidth limits.',
    url: 'https://x.com/ada/status/123',
    sourceLabel: 'X post',
  };

  it('builds structured prompts for all 5 actions including quoted text', () => {
    expect(buildQuickCheckPrompt('fact_check', sampleTarget)).toContain('Fact-check this post');
    expect(buildQuickCheckPrompt('summarize', sampleTarget)).toContain('key takeaways');
    expect(buildQuickCheckPrompt('explain', sampleTarget)).toContain('Explain this post');
    expect(buildQuickCheckPrompt('reply', sampleTarget)).toContain('Draft 3 natural, concise reply options');
    expect(buildQuickCheckPrompt('ask', sampleTarget, 'Is this realistic?')).toContain('Is this realistic?');

    const full = buildQuickCheckPrompt('fact_check', sampleTarget);
    expect(full).toContain('[Source: X post]');
    expect(full).toContain('Author: Ada Lovelace @ada');
    expect(full).toContain('[Quoted / Embedded post]');
    expect(full).toContain('memory bandwidth limits');

    const title = buildQuickCheckTitle('fact_check', sampleTarget);
    expect(title).toContain('Fact-check: @ada - Benchmark shows 2x faster inference');
    expect(title.length).toBeLessThanOrEqual(68);
  });
});

describe('quick-check content adapters', () => {
  let sendMessageMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    __resetQuickCheckForTests();
    document.documentElement.removeAttribute('data-gemini-test-platform');
    document.body.innerHTML = '';

    sendMessageMock = vi.fn().mockImplementation(async (msg: { type: string }) => {
      if (msg.type === 'QUICK_CHECK_ACTION') {
        return {
          ok: true,
          delivered: true,
          openEmbedded: true,
        };
      }
      if (msg.type === 'OPEN_DETACHED_POPUP') {
        return { ok: true, windowId: 77 };
      }
      return { ok: true };
    });

    vi.stubGlobal('chrome', {
      runtime: {
        sendMessage: sendMessageMock,
        getURL: (p: string) => `chrome-extension://test-ext-id/${p}`,
      },
    });
  });

  afterEach(() => {
    __resetQuickCheckForTests();
    document.documentElement.removeAttribute('data-gemini-test-platform');
    vi.unstubAllGlobals();
  });

  it('injects X button idempotently, extracts tweet + quote, runs Fact-check, and pops out to popup', async () => {
    document.documentElement.setAttribute('data-gemini-test-platform', 'x');
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="User-Name"><span>Ada</span><span>@ada</span></div>
        <a href="/ada/status/999"><time datetime="2026-12-20T12:00:00Z">2m</time></a>
        <div data-testid="tweetText">Solar capacity doubled in 3 years.</div>
        <div data-testid="tweetText">Quoted report on grid storage costs.</div>
        <div role="group">
          <button data-testid="reply">Reply</button>
          <button data-testid="like">Like</button>
        </div>
      </article>
    `;

    installQuickCheck();
    scanQuickCheckTargets();

    const buttons = document.querySelectorAll('[data-gemini-qc-btn="x"]');
    expect(buttons.length).toBe(1);

    (buttons[0] as HTMLButtonElement).click();
    const shadow = getShadowRoot();
    const popover = shadow.querySelector('[data-testid="gemini-qc-popover"]') as HTMLElement;
    expect(popover.style.display).toBe('flex');

    (shadow.querySelector('[data-testid="qc-action-fact_check"]') as HTMLButtonElement).click();
    await Promise.resolve();
    await Promise.resolve();

    expect(sendMessageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'QUICK_CHECK_ACTION',
        action: 'fact_check',
        target: expect.objectContaining({
          platform: 'x',
          handle: '@ada',
          text: 'Solar capacity doubled in 3 years.',
          quotedText: 'Quoted report on grid storage costs.',
        }),
      })
    );

    const shell = shadow.querySelector('[data-testid="gemini-embedded-panel"]') as HTMLElement;
    const iframe = shadow.querySelector('[data-testid="gemini-embedded-iframe"]') as HTMLIFrameElement;
    expect(shell.style.display).toBe('flex');
    expect(iframe).not.toBeNull();
    expect(iframe.src).toBe('chrome-extension://test-ext-id/embedded.html?embedded=1');
  });

  it('injects LinkedIn Check button and extracts post text', async () => {
    document.documentElement.setAttribute('data-gemini-test-platform', 'linkedin');
    document.body.innerHTML = `
      <div class="feed-shared-update-v2">
        <span class="update-components-actor__name">Grace Hopper</span>
        <div class="feed-shared-update-v2__description">
          Shipping our new compiler diagnostics engine to all engineering teams today.
        </div>
        <div class="feed-shared-social-action-bar">
          <button>Like</button>
          <button>Comment</button>
        </div>
      </div>
    `;

    installQuickCheck();
    const btn = document.querySelector('[data-gemini-qc-btn="linkedin"]') as HTMLButtonElement;
    expect(btn).toBeTruthy();

    btn.click();
    const shadow = getShadowRoot();
    (shadow.querySelector('[data-testid="qc-action-summarize"]') as HTMLButtonElement).click();
    await Promise.resolve();

    expect(sendMessageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'QUICK_CHECK_ACTION',
        action: 'summarize',
        target: expect.objectContaining({
          platform: 'linkedin',
          author: 'Grace Hopper',
        }),
      })
    );
  });

  it('removes injected buttons when disabled via setQuickCheckConfig', () => {
    document.documentElement.setAttribute('data-gemini-test-platform', 'x');
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="tweetText">Test tweet</div>
        <div role="group"><button data-testid="reply">Reply</button></div>
      </article>
    `;

    installQuickCheck();
    expect(document.querySelectorAll('[data-gemini-qc-btn="x"]').length).toBe(1);

    setQuickCheckConfig({ enabled: false, universalEnabled: false });
    expect(document.querySelectorAll('[data-gemini-qc-btn="x"]').length).toBe(0);
  });

  it('supports X unlike/unretweet action bars and falls back to caret header when role=group is missing', () => {
    document.documentElement.setAttribute('data-gemini-test-platform', 'x');
    document.body.innerHTML = `
      <article data-testid="tweet" id="t-liked">
        <div data-testid="tweetText">Already liked and reposted tweet</div>
        <div role="group">
          <button data-testid="unretweet">Undo repost</button>
          <button data-testid="unlike">Unlike</button>
        </div>
      </article>
      <article data-testid="tweet" id="t-caret">
        <div class="header-row"><button data-testid="caret">More</button></div>
        <div data-testid="tweetText">Compact tweet without group bar</div>
      </article>
    `;

    installQuickCheck();
    expect(document.querySelectorAll('#t-liked [data-gemini-qc-btn="x"]').length).toBe(1);
    expect(document.querySelectorAll('#t-caret [data-gemini-qc-btn="x"]').length).toBe(1);
  });

  it('detects modern obfuscated LinkedIn posts using semantic aria-label action buttons', async () => {
    document.documentElement.setAttribute('data-gemini-test-platform', 'linkedin');
    document.body.innerHTML = `
      <div role="listitem" class="x1a2b3">
        <div class="y4c5d6">
          New engineering post discussing distributed consensus and tail latency improvements across global regions.
        </div>
        <div class="z7e8f9">
          <button aria-label="React Like">Like</button>
          <button aria-label="Comment">Comment</button>
          <button aria-label="Repost">Repost</button>
        </div>
      </div>
    `;

    installQuickCheck();
    const btn = document.querySelector('[data-gemini-qc-btn="linkedin"]') as HTMLButtonElement;
    expect(btn).toBeTruthy();

    btn.click();
    const shadow = getShadowRoot();
    (shadow.querySelector('[data-testid="qc-action-explain"]') as HTMLButtonElement).click();
    await Promise.resolve();

    expect(sendMessageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'QUICK_CHECK_ACTION',
        action: 'explain',
        target: expect.objectContaining({
          platform: 'linkedin',
          text: expect.stringContaining('distributed consensus'),
        }),
      })
    );
  });

  it('removes stale pre-existing buttons on installQuickCheck and throttles scans without starving', async () => {
    vi.useFakeTimers();
    try {
      document.documentElement.setAttribute('data-gemini-test-platform', 'x');
      document.body.innerHTML = `
        <article data-testid="tweet">
          <div data-testid="tweetText">First tweet</div>
          <div role="group">
            <button data-testid="reply">Reply</button>
            <button data-gemini-qc-btn="x" id="stale-btn">Old</button>
          </div>
        </article>
      `;

      installQuickCheck();
      expect(document.getElementById('stale-btn')).toBeNull();
      expect(document.querySelectorAll('[data-gemini-qc-btn="x"]').length).toBe(1);

      // Inject a new tweet and fire repeated mutations faster than 250ms
      const next = document.createElement('article');
      next.setAttribute('data-testid', 'tweet');
      next.innerHTML = `<div data-testid="tweetText">Second tweet</div><div role="group"><button data-testid="like">Like</button></div>`;
      document.body.appendChild(next);

      for (let i = 0; i < 4; i++) {
        const noise = document.createElement('span');
        document.body.appendChild(noise);
        await vi.advanceTimersByTimeAsync(100);
      }

      expect(document.querySelectorAll('[data-gemini-qc-btn="x"]').length).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('syncs popup toggle with displayMode setting and allows overriding back to inline', async () => {
    document.documentElement.setAttribute('data-gemini-test-platform', 'x');
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="tweetText">Popup sync test tweet</div>
        <div role="group"><button data-testid="reply">Reply</button></div>
      </article>
    `;

    installQuickCheck();
    setQuickCheckConfig({ displayMode: 'popup' });

    const trigger = document.querySelector('[data-gemini-qc-btn="x"]') as HTMLButtonElement;
    trigger.click();

    const shadow = getShadowRoot();
    const toggle = shadow.querySelector('[data-testid="qc-popup-toggle"]') as HTMLButtonElement;
    expect(toggle.classList.contains('is-active')).toBe(true);
    expect(toggle.textContent).toBe('Popup: On');

    // Override back to inline for this click
    toggle.click();
    expect(toggle.classList.contains('is-active')).toBe(false);
    expect(toggle.textContent).toBe('Popup: Off');

    (shadow.querySelector('[data-testid="qc-action-summarize"]') as HTMLButtonElement).click();
    await Promise.resolve();

    expect(sendMessageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'QUICK_CHECK_ACTION',
        action: 'summarize',
        displayTarget: 'inline',
      })
    );
  });

  it('places X Gemini SVG icon button next to Grok and Bookmark without text labels', () => {
    document.documentElement.setAttribute('data-gemini-test-platform', 'x');
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="tweetText">Testing X placement near Grok and Save</div>
        <div role="group">
          <button data-testid="reply">Reply</button>
          <button data-testid="like">Like</button>
          <div class="right-cluster">
            <div class="slot-grok"><button aria-label="Grok actions">G</button></div>
            <div class="slot-bookmark"><button data-testid="bookmark">Save</button></div>
            <div class="slot-share"><button aria-label="Share post">Share</button></div>
          </div>
        </div>
      </article>
    `;

    installQuickCheck();
    const btn = document.querySelector('[data-gemini-qc-btn="x"]') as HTMLButtonElement;
    expect(btn).toBeTruthy();
    expect(btn.querySelector('svg')).toBeTruthy();
    expect(btn.textContent).toBe('');
    expect(btn.getAttribute('aria-label')).toBe('Ask Gemini');

    const cluster = document.querySelector('.right-cluster')!;
    expect(btn.parentElement).toBe(cluster);
    const children = Array.from(cluster.children);
    expect(children[0].className).toBe('slot-grok');
    expect(children[1]).toBe(btn);
    expect(children[2].className).toBe('slot-bookmark');
  });

  it('places X Gemini icon button right before Bookmark when Grok button is absent', () => {
    document.documentElement.setAttribute('data-gemini-test-platform', 'x');
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="tweetText">Testing X placement near Save without Grok</div>
        <div role="group">
          <button data-testid="reply">Reply</button>
          <div class="right-cluster">
            <div class="slot-bookmark"><button data-testid="bookmark">Save</button></div>
            <div class="slot-share"><button aria-label="Share post">Share</button></div>
          </div>
        </div>
      </article>
    `;

    installQuickCheck();
    const btn = document.querySelector('[data-gemini-qc-btn="x"]') as HTMLButtonElement;
    expect(btn).toBeTruthy();
    const cluster = document.querySelector('.right-cluster')!;
    expect(btn.parentElement).toBe(cluster);
    const children = Array.from(cluster.children);
    expect(children[0]).toBe(btn);
    expect(children[1].className).toBe('slot-bookmark');
  });

  it('never shows the Universal Hover Pill on supported platforms like X', async () => {
    document.documentElement.setAttribute('data-gemini-test-platform', 'x');
    document.body.innerHTML = `
      <article data-testid="tweet">
        <div data-testid="tweetText">${'Long tweet text '.repeat(25)}</div>
      </article>
    `;

    installQuickCheck();
    const article = document.querySelector('article')!;
    article.dispatchEvent(new Event('pointermove', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 40));

    const host = document.getElementById(OVERLAY_ROOT_ID);
    const pill = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-universal-qc-pill"]'
    ) as HTMLElement | null;
    expect(pill === null || pill.style.display === 'none').toBe(true);
  });

  it('detects modern 2026 X plain <article> DOM without data-testid and extracts post cleanly', async () => {
    document.documentElement.setAttribute('data-gemini-test-platform', 'x');
    document.body.innerHTML = `
      <article class="flex flex-col gap-1">
        <div>
          <a href="/jack"><img alt="@jack" src="avatar.jpg" /></a>
          <a href="/jack"><div dir="auto">jack</div></a>
          <a href="/jack"><span dir="ltr">@jack</span></a>
        </div>
        <div dir="auto" lang="en">just setting up my twttr</div>
        <a href="/jack/status/20">9:50 PM · Mar 21, 2006</a>
        <div role="group">
          <div data-engagement-action="reply"><button aria-label="19258 Replies. Reply">19K</button></div>
          <div data-engagement-action="retweet"><button aria-label="133289 reposts. Repost">133K</button></div>
          <div data-engagement-action="like"><button aria-label="325042 Likes. Like">325K</button></div>
          <div class="flex shrink-0 items-center" id="modern-x-right">
            <div class="bookmark-wrap"><div data-engagement-action="bookmark"><button aria-label="25473 Bookmarks. Bookmark">25K</button></div></div>
            <div class="share-wrap"><button aria-label="Share">S</button></div>
          </div>
        </div>
      </article>
    `;

    installQuickCheck();
    const btn = document.querySelector('[data-gemini-qc-btn="x"]') as HTMLButtonElement;
    expect(btn).toBeTruthy();
    expect(btn.querySelector('svg')).toBeTruthy();
    expect(btn.textContent).toBe('');

    const rightCluster = document.getElementById('modern-x-right')!;
    expect(btn.parentElement).toBe(rightCluster);
    expect(rightCluster.children[0]).toBe(btn);
    expect(rightCluster.children[1].className).toBe('bookmark-wrap');

    btn.click();
    const shadow = getShadowRoot();
    (shadow.querySelector('[data-testid="qc-action-fact_check"]') as HTMLButtonElement).click();
    await Promise.resolve();

    expect(sendMessageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'QUICK_CHECK_ACTION',
        action: 'fact_check',
        target: expect.objectContaining({
          platform: 'x',
          author: 'jack',
          handle: '@jack',
          text: 'just setting up my twttr',
          url: expect.stringContaining('/jack/status/20'),
        }),
      })
    );
  });
});
