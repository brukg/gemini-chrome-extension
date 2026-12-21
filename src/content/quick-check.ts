import { QUICK_CHECK_ACTION_LABELS } from '../shared/quick-check-prompts';
import type {
  QuickCheckAction,
  QuickCheckDisplayMode,
  QuickCheckPlatform,
  QuickCheckTarget,
} from '../shared/types';
import { OVERLAY_ROOT_ID } from './dom-snapshot';
import { openEmbeddedPanel } from './embedded-panel';
import { ensureOverlayRoot } from './overlay';
import { showInlineToast } from './selection-toolbar';

const QC_BTN_ATTR = 'data-gemini-qc-btn';
const QC_POPOVER_ID = 'gemini-qc-popover';
const QC_PILL_ID = 'gemini-universal-qc-pill';
const QC_STYLES_ID = 'gemini-qc-styles';
const MIN_ARTICLE_CHARS = 180;
const MAX_EXTRACT_CHARS = 4000;

let quickCheckEnabled = true;
let universalEnabled = true;
let installed = false;
let observer: MutationObserver | null = null;
let scanTimer: ReturnType<typeof setTimeout> | null = null;
let periodicScanTimer: ReturnType<typeof setInterval> | null = null;
let hoverRafId: number | null = null;
let popoverEl: HTMLElement | null = null;
let pillEl: HTMLElement | null = null;
let activeTarget: QuickCheckTarget | null = null;
let activeAnchorBtn: HTMLElement | null = null;
let activeHoveredBlock: Element | null = null;
let defaultDisplayMode: QuickCheckDisplayMode = 'inline';
let popupModeOverride: boolean | null = null;
let geminiIconSeq = 0;

function createGeminiIconSvg(size = 16): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const gradId = `gemini-qc-grad-${++geminiIconSeq}`;
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.display = 'block';
  svg.style.pointerEvents = 'none';

  const defs = document.createElementNS(ns, 'defs');
  const grad = document.createElementNS(ns, 'linearGradient');
  grad.setAttribute('id', gradId);
  grad.setAttribute('x1', '0');
  grad.setAttribute('y1', '0');
  grad.setAttribute('x2', '24');
  grad.setAttribute('y2', '24');
  grad.setAttribute('gradientUnits', 'userSpaceOnUse');

  const stops: Array<[string, string]> = [
    ['0%', '#1a73e8'],
    ['55%', '#6c5ce7'],
    ['100%', '#a855f7'],
  ];
  for (const [offset, color] of stops) {
    const stop = document.createElementNS(ns, 'stop');
    stop.setAttribute('offset', offset);
    stop.setAttribute('stop-color', color);
    grad.appendChild(stop);
  }
  defs.appendChild(grad);
  svg.appendChild(defs);

  const path = document.createElementNS(ns, 'path');
  path.setAttribute(
    'd',
    'M12 2C12.7 7.1 16.9 11.3 22 12C16.9 12.7 12.7 16.9 12 22C11.3 16.9 7.1 12.7 2 12C7.1 11.3 11.3 7.1 12 2Z'
  );
  path.setAttribute('fill', `url(#${gradId})`);
  svg.appendChild(path);
  return svg;
}

function findSlotInContainer(anchor: Element, boundary: Element): { container: Element; slot: Element } {
  let slot: Element = anchor;
  while (slot.parentElement && slot.parentElement !== boundary) {
    const parent = slot.parentElement;
    if (parent.children.length > 1) {
      return { container: parent, slot };
    }
    slot = parent;
  }
  return { container: boundary, slot };
}

function isPopupModeEffective(): boolean {
  return popupModeOverride !== null ? popupModeOverride : defaultDisplayMode === 'popup';
}

const ORDERED_ACTIONS: QuickCheckAction[] = [
  'fact_check',
  'summarize',
  'explain',
  'reply',
  'ask',
];

function shouldSuppressOnHost(): boolean {
  const host = location.hostname.toLowerCase();
  return (
    host === 'gemini.google.com' ||
    host === 'accounts.google.com' ||
    host === 'chrome.google.com' ||
    host === 'chromewebstore.google.com'
  );
}

function detectPlatform(): QuickCheckPlatform | null {
  const override = document.documentElement
    .getAttribute('data-gemini-test-platform')
    ?.toLowerCase();
  if (
    override === 'x' ||
    override === 'linkedin' ||
    override === 'reddit' ||
    override === 'hackernews' ||
    override === 'github'
  ) {
    return override;
  }

  const host = location.hostname.toLowerCase();
  if (host === 'x.com' || host.endsWith('.x.com') || host === 'twitter.com' || host.endsWith('.twitter.com')) {
    return 'x';
  }
  if (host === 'linkedin.com' || host.endsWith('.linkedin.com')) {
    return 'linkedin';
  }
  if (host === 'reddit.com' || host.endsWith('.reddit.com')) {
    return 'reddit';
  }
  if (host === 'news.ycombinator.com') {
    return 'hackernews';
  }
  if (host === 'github.com' || host.endsWith('.github.com')) {
    return 'github';
  }
  return null;
}

function cleanText(raw: string | null | undefined, maxChars = MAX_EXTRACT_CHARS): string {
  const normalized = (raw || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (normalized.length <= maxChars) return normalized;
  return `${normalized.slice(0, maxChars).trimEnd()}...`;
}

function ensureQuickCheckStyles(): void {
  const root = ensureOverlayRoot();
  if (root.querySelector(`#${QC_STYLES_ID}`)) return;
  const style = document.createElement('style');
  style.id = QC_STYLES_ID;
  style.textContent = `
    .qc-popover {
      position: fixed;
      display: none;
      flex-direction: column;
      width: 220px;
      background: rgba(15, 23, 42, 0.97);
      color: #f8fafc;
      border: 1px solid rgba(129, 140, 248, 0.48);
      border-radius: 12px;
      box-shadow: 0 16px 36px rgba(0, 0, 0, 0.45);
      pointer-events: auto;
      z-index: 2147483647;
      overflow: hidden;
      backdrop-filter: blur(10px);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .qc-popover-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 7px 9px;
      background: rgba(30, 41, 59, 0.92);
      border-bottom: 1px solid rgba(148, 163, 184, 0.2);
      font-size: 11px;
      font-weight: 600;
      color: #e2e8f0;
    }
    .qc-source {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .qc-spark { color: #93c5fd; }
    .qc-popup-toggle {
      background: rgba(51, 65, 85, 0.75);
      border: 1px solid rgba(148, 163, 184, 0.25);
      color: #cbd5e1;
      border-radius: 6px;
      padding: 2px 6px;
      font-size: 10px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }
    .qc-popup-toggle.is-active {
      background: rgba(99, 102, 241, 0.55);
      border-color: rgba(129, 140, 248, 0.9);
      color: #ffffff;
    }
    .qc-list {
      display: flex;
      flex-direction: column;
      padding: 4px;
      gap: 2px;
    }
    .qc-action-btn {
      width: 100%;
      text-align: left;
      background: transparent;
      border: 0;
      border-radius: 8px;
      color: #e2e8f0;
      font-size: 12px;
      font-weight: 500;
      padding: 6px 8px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .qc-action-btn:hover {
      background: rgba(99, 102, 241, 0.35);
      color: #ffffff;
    }
    .qc-pill {
      position: fixed;
      display: none;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      background: rgba(15, 23, 42, 0.92);
      border: 1px solid rgba(129, 140, 248, 0.45);
      border-radius: 9999px;
      padding: 0;
      box-shadow: 0 8px 22px rgba(0, 0, 0, 0.35);
      pointer-events: auto;
      cursor: pointer;
      z-index: 2147483647;
      backdrop-filter: blur(8px);
      transition: background 120ms ease, border-color 120ms ease, transform 120ms ease;
    }
    .qc-pill:hover {
      background: rgba(30, 41, 59, 0.98);
      border-color: #818cf8;
      transform: scale(1.06);
    }
  `;
  root.appendChild(style);
}

function hidePopover(): void {
  if (popoverEl) {
    popoverEl.style.display = 'none';
  }
  activeTarget = null;
  activeAnchorBtn = null;
}

function hideUniversalPill(): void {
  if (pillEl) {
    pillEl.style.display = 'none';
  }
  activeHoveredBlock = null;
}

function positionElementNearRect(el: HTMLElement, rect: DOMRect, width: number, height: number): void {
  const margin = 8;
  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 768;

  let left = rect.left;
  if (left + width > vw - margin) {
    left = vw - width - margin;
  }
  left = Math.max(margin, left);

  let top = rect.bottom + 6;
  if (top + height > vh - margin) {
    top = rect.top - height - 6;
  }
  if (top < margin) {
    top = Math.min(vh - height - margin, margin);
  }
  top = Math.max(margin, top);

  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(top)}px`;
}

function sendQuickCheckAction(
  action: QuickCheckAction,
  target: QuickCheckTarget,
  customQuestion?: string
): void {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;

  const payload: Record<string, unknown> = {
    type: 'QUICK_CHECK_ACTION',
    action,
    target,
  };
  if (customQuestion) {
    payload.customQuestion = customQuestion;
  }
  if (popupModeOverride !== null || defaultDisplayMode === 'popup') {
    payload.displayTarget = isPopupModeEffective() ? 'popup' : 'inline';
  }

  void chrome.runtime
    .sendMessage(payload)
    .then(
      (
        res:
          | {
              ok?: boolean;
              delivered?: boolean;
              queued?: boolean;
              openEmbedded?: boolean;
              openedPopup?: boolean;
            }
          | undefined
      ) => {
        if (!res) return;
        if (res.openEmbedded) {
          openEmbeddedPanel();
          return;
        }
        if (res.delivered === false && res.queued === true) {
          showInlineToast('Queued for Gemini - open Side Panel (Alt+G) to view');
        }
      }
    )
    .catch(() => {
      showInlineToast('Extension updated - refresh this tab to reconnect');
    });
}

function ensurePopover(): HTMLElement {
  ensureQuickCheckStyles();
  const root = ensureOverlayRoot();
  if (popoverEl && popoverEl.isConnected) return popoverEl;

  const pop = document.createElement('div');
  pop.id = QC_POPOVER_ID;
  pop.className = 'qc-popover';
  pop.setAttribute('data-testid', 'gemini-qc-popover');

  const header = document.createElement('div');
  header.className = 'qc-popover-header';

  const source = document.createElement('span');
  source.className = 'qc-source';
  source.setAttribute('data-testid', 'qc-popover-source');
  header.appendChild(source);

  const popupToggle = document.createElement('button');
  popupToggle.type = 'button';
  popupToggle.className = 'qc-popup-toggle';
  popupToggle.setAttribute('data-testid', 'qc-popup-toggle');
  popupToggle.textContent = isPopupModeEffective() ? 'Popup: On' : 'Popup: Off';
  popupToggle.title = 'Open result in a detached popup window';
  popupToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    popupModeOverride = !isPopupModeEffective();
    const active = isPopupModeEffective();
    popupToggle.classList.toggle('is-active', active);
    popupToggle.textContent = active ? 'Popup: On' : 'Popup: Off';
  });
  header.appendChild(popupToggle);

  const list = document.createElement('div');
  list.className = 'qc-list';

  for (const action of ORDERED_ACTIONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'qc-action-btn';
    btn.setAttribute('data-testid', `qc-action-${action}`);
    btn.textContent =
      action === 'ask' ? 'Ask...' : QUICK_CHECK_ACTION_LABELS[action];
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const target = activeTarget;
      hidePopover();
      hideUniversalPill();
      if (!target) return;
      sendQuickCheckAction(action, target);
    });
    list.appendChild(btn);
  }

  pop.appendChild(header);
  pop.appendChild(list);
  root.appendChild(pop);
  popoverEl = pop;
  return pop;
}

function openPopoverForTarget(target: QuickCheckTarget, anchor: HTMLElement): void {
  if (!target.text.trim()) {
    showInlineToast('Could not read text from this item.');
    return;
  }

  if (popoverEl && popoverEl.style.display === 'flex' && activeAnchorBtn === anchor) {
    hidePopover();
    return;
  }

  const pop = ensurePopover();
  activeTarget = target;
  activeAnchorBtn = anchor;

  const sourceEl = pop.querySelector('[data-testid="qc-popover-source"]');
  if (sourceEl) {
    sourceEl.textContent = '';
    const spark = document.createElement('span');
    spark.className = 'qc-spark';
    spark.textContent = '✦';
    sourceEl.appendChild(spark);
    sourceEl.appendChild(document.createTextNode(target.sourceLabel));
  }

  const popupToggle = pop.querySelector('[data-testid="qc-popup-toggle"]');
  if (popupToggle) {
    const active = isPopupModeEffective();
    popupToggle.classList.toggle('is-active', active);
    popupToggle.textContent = active ? 'Popup: On' : 'Popup: Off';
  }

  pop.style.display = 'flex';
  positionElementNearRect(pop, anchor.getBoundingClientRect(), 220, 210);
}

function createInlineTriggerButton(
  platform: QuickCheckPlatform,
  onClick: (btn: HTMLButtonElement) => void
): HTMLButtonElement {
  const isCompact = platform === 'hackernews' || platform === 'github';
  const size = isCompact ? 22 : 32;
  const iconSize = isCompact ? 13 : 18;

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute(QC_BTN_ATTR, platform);
  btn.setAttribute('aria-label', 'Ask Gemini');
  btn.title = 'Ask Gemini';
  btn.appendChild(createGeminiIconSvg(iconSize));
  btn.style.cssText = [
    'display:inline-flex',
    'align-items:center',
    'justify-content:center',
    'flex-shrink:0',
    `width:${size}px`,
    `height:${size}px`,
    'background:transparent',
    'border:0',
    'border-radius:9999px',
    'padding:0',
    'margin:0 2px',
    'cursor:pointer',
    'vertical-align:middle',
    'transition:background 120ms ease, transform 120ms ease',
    'z-index:1',
  ].join(';');

  btn.addEventListener('pointerenter', () => {
    btn.style.background = 'rgba(99,102,241,0.16)';
  });
  btn.addEventListener('pointerleave', () => {
    btn.style.background = 'transparent';
  });
  btn.addEventListener('mousedown', (e) => {
    e.stopPropagation();
  });
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick(btn);
  });
  return btn;
}

function extractXTweet(article: Element): QuickCheckTarget | null {
  const userNameEl = article.querySelector('[data-testid="User-Name"]');
  let author: string | undefined;
  let handle: string | undefined;

  if (userNameEl) {
    const userParts = cleanText(userNameEl.textContent, 160)
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    author = userParts[0] || undefined;
    const handleMatch = userNameEl.textContent?.match(/@[A-Za-z0-9_]+/);
    handle = handleMatch?.[0] || undefined;
  }

  if (!handle) {
    const ltrSpans = Array.from(article.querySelectorAll('a[href^="/"] span[dir="ltr"]'));
    const handleSpan = ltrSpans.find((s) => /^@[A-Za-z0-9_]+$/.test((s.textContent || '').trim()));
    if (handleSpan) {
      handle = (handleSpan.textContent || '').trim();
    } else {
      const avatarImg = article.querySelector('img[alt^="@"]');
      const alt = (avatarImg?.getAttribute('alt') || '').trim();
      if (/^@[A-Za-z0-9_]+$/.test(alt)) {
        handle = alt;
      }
    }
  }

  if (!author) {
    if (handle) {
      const handleNoAt = handle.slice(1);
      const authorDiv = article.querySelector(`a[href="/${handleNoAt}"] div[dir="auto"]`);
      author = cleanText(authorDiv?.textContent, 80) || undefined;
    }
    if (!author) {
      const links = Array.from(article.querySelectorAll('a[href^="/"]'));
      for (const link of links) {
        const href = link.getAttribute('href') || '';
        if (href.includes('/status/') || href.includes('/photo/') || href.includes('/video/')) {
          continue;
        }
        const txt = cleanText(link.textContent, 80);
        if (txt && !txt.startsWith('@')) {
          author = txt;
          break;
        }
      }
    }
  }

  const timeEl = article.querySelector('time');
  let timestamp =
    timeEl?.getAttribute('datetime') || cleanText(timeEl?.textContent, 40) || undefined;
  if (!timestamp) {
    const statusLink = article.querySelector('a[href*="/status/"]');
    const linkText = cleanText(statusLink?.textContent, 40);
    if (linkText) timestamp = linkText;
  }

  const tweetTextEls = Array.from(article.querySelectorAll('[data-testid="tweetText"]')).filter(
    (el) => el.closest('article') === article
  );
  let mainText = '';
  let quotedText: string | undefined;

  if (tweetTextEls.length > 0) {
    mainText =
      cleanText(tweetTextEls[0]?.textContent) ||
      cleanText(
        article.querySelector('[data-testid="card.wrapper"], [data-testid="cardPoll"]')?.textContent
      );
    quotedText = tweetTextEls[1] ? cleanText(tweetTextEls[1].textContent, 1500) : undefined;
  } else {
    const modernTextEls = Array.from(article.querySelectorAll('div[dir="auto"][lang]')).filter(
      (el) =>
        el.closest('article') === article &&
        !el.closest('[role="group"]') &&
        !el.closest('button')
    );
    if (modernTextEls.length > 0) {
      mainText = cleanText(modernTextEls[0]?.textContent);
      quotedText = modernTextEls[1] ? cleanText(modernTextEls[1].textContent, 1500) : undefined;
    } else {
      const clone = article.cloneNode(true) as Element;
      clone
        .querySelectorAll('[role="group"], [data-post-avatar], button, svg')
        .forEach((n) => n.remove());
      mainText = cleanText(clone.textContent);
    }
  }

  const altTexts = Array.from(article.querySelectorAll('img[alt]'))
    .map((img) => (img.getAttribute('alt') || '').trim())
    .filter(
      (alt) =>
        alt.length > 0 &&
        !alt.startsWith('@') &&
        alt.toLowerCase() !== 'image' &&
        !alt.toLowerCase().includes('avatar')
    );

  const combinedText = [mainText, altTexts.length > 0 ? `Image descriptions: ${altTexts.join(' | ')}` : '']
    .filter(Boolean)
    .join('\n');

  if (!combinedText) return null;

  const permalinkEl = article.querySelector('a[href*="/status/"]') as HTMLAnchorElement | null;
  let url = location.href;
  if (permalinkEl?.getAttribute('href')) {
    try {
      url = new URL(permalinkEl.getAttribute('href')!, location.origin).href;
    } catch {
      url = location.href;
    }
  }

  return {
    platform: 'x',
    author,
    handle,
    timestamp,
    text: combinedText,
    quotedText,
    url,
    sourceLabel: 'X post',
  };
}

function scanX(): void {
  const grokSelector =
    'button[aria-label*="Grok" i], button[aria-label*="Explain this post" i], [data-engagement-action*="grok" i] button, [data-engagement-action*="grok" i]';
  const bookmarkSelector =
    '[data-testid="bookmark"], [data-testid="removeBookmark"], [data-engagement-action="bookmark"], button[aria-label*="Bookmark" i], button[aria-label*="Save" i]';
  const engagementSelector =
    '[data-testid="reply"], [data-testid="retweet"], [data-testid="unretweet"], [data-testid="like"], [data-testid="unlike"], [data-engagement-action="reply"], [data-engagement-action="retweet"], [data-engagement-action="like"], [data-engagement-action="bookmark"], button[aria-label*="Reply" i], button[aria-label*="Repost" i], button[aria-label*="Like" i], button[aria-label*="Bookmark" i]';
  const articles = document.querySelectorAll('article');
  for (const article of articles) {
    if (article.querySelector(`[${QC_BTN_ATTR}="x"]`)) continue;
    const groups = Array.from(article.querySelectorAll('div[role="group"]')).filter(
      (g) => g.closest('article') === article
    );
    const actionBar = groups.find(
      (g) => g.querySelector(`${engagementSelector}, ${bookmarkSelector}, ${grokSelector}`) !== null
    );

    const makeBtn = () =>
      createInlineTriggerButton('x', (buttonEl) => {
        const target = extractXTweet(article);
        if (!target) {
          showInlineToast('No readable text found in this post.');
          return;
        }
        openPopoverForTarget(target, buttonEl);
      });

    if (actionBar) {
      const grokBtn = actionBar.querySelector(grokSelector);
      if (grokBtn) {
        const { container, slot } = findSlotInContainer(grokBtn, actionBar);
        container.insertBefore(makeBtn(), slot.nextSibling);
        continue;
      }
      const bookmarkBtn = actionBar.querySelector(bookmarkSelector);
      if (bookmarkBtn) {
        const { container, slot } = findSlotInContainer(bookmarkBtn, actionBar);
        container.insertBefore(makeBtn(), slot);
        continue;
      }
      actionBar.appendChild(makeBtn());
      continue;
    }

    const articleGrokBtn = article.querySelector(grokSelector);
    if (articleGrokBtn?.parentElement) {
      articleGrokBtn.parentElement.insertBefore(makeBtn(), articleGrokBtn.nextSibling);
      continue;
    }

    const caretBtn = article.querySelector('[data-testid="caret"]');
    if (caretBtn?.parentElement) {
      caretBtn.parentElement.insertBefore(makeBtn(), caretBtn);
    }
  }
}

function extractLinkedInPost(card: Element): QuickCheckTarget | null {
  const author =
    cleanText(
      card.querySelector(
        '.update-components-actor__name, .update-components-actor__title, .feed-shared-actor__name'
      )?.textContent,
      120
    ) || undefined;
  const headline =
    cleanText(
      card.querySelector(
        '.update-components-actor__description, .feed-shared-actor__description'
      )?.textContent,
      120
    ) || undefined;
  const bodyEl = card.querySelector(
    '.feed-shared-update-v2__description, .update-components-text, .attributed-text-segment-list__content, .feed-shared-text'
  );

  let text = cleanText(bodyEl?.textContent);
  if (!text) {
    const clone = card.cloneNode(true) as Element;
    clone
      .querySelectorAll(
        '.feed-shared-social-action-bar, .social-details-social-actions, .feed-shared-social-actions, [class*="social-action-bar"], button'
      )
      .forEach((n) => n.remove());
    text = cleanText(clone.textContent);
  }

  if (!text) return null;

  return {
    platform: 'linkedin',
    author,
    handle: headline,
    text,
    url: location.href,
    sourceLabel: 'LinkedIn post',
  };
}

function scanLinkedIn(): void {
  const selector =
    '.feed-shared-update-v2, div[data-urn^="urn:li:activity"], div[data-urn^="urn:li:ugcPost"], div[role="article"]';
  const cards = Array.from(document.querySelectorAll(selector));
  for (const card of cards) {
    if (card.parentElement?.closest(selector)) continue;
    const actionBar = card.querySelector(
      '.feed-shared-social-action-bar, .social-details-social-actions, .feed-shared-social-actions, [class*="social-action-bar"]'
    );
    if (!actionBar || actionBar.querySelector(`[${QC_BTN_ATTR}="linkedin"]`)) continue;

    const btn = createInlineTriggerButton('linkedin', (buttonEl) => {
      const target = extractLinkedInPost(card);
      if (!target) {
        showInlineToast('No readable text found in this post.');
        return;
      }
      openPopoverForTarget(target, buttonEl);
    });
    actionBar.appendChild(btn);
  }

  // Semantic fallback for modern obfuscated LinkedIn feeds without .feed-shared-* classes
  const actionLabelRe = /^(react\s+)?like\b|^comment\b|^repost\b|^send\b/i;
  const seedLabelRe = /^(react\s+)?like\b|^comment\b/i;
  const seedButtons = document.querySelectorAll('button[aria-label]');
  for (const seed of seedButtons) {
    const label = (seed.getAttribute('aria-label') || '').trim();
    if (!seedLabelRe.test(label)) continue;

    let actionBar: HTMLElement | null = null;
    let cur: HTMLElement | null = seed.parentElement;
    for (let depth = 0; depth < 3 && cur; depth++, cur = cur.parentElement) {
      const buttons = Array.from(cur.querySelectorAll('button'));
      if (buttons.length > 8) break;
      const matchingActions = new Set<string>();
      for (const b of buttons) {
        const bLabel = (b.getAttribute('aria-label') || '').trim();
        const match = bLabel.match(actionLabelRe);
        if (match) {
          matchingActions.add(match[0].toLowerCase().replace(/^react\s+/, ''));
        }
      }
      if (matchingActions.size >= 2) {
        actionBar = cur;
        break;
      }
    }

    if (!actionBar || actionBar.querySelector(`[${QC_BTN_ATTR}="linkedin"]`)) continue;

    let card: Element | null = actionBar.closest(
      '[data-view-name="feed-full-update"], [role="listitem"], [data-urn], .feed-shared-update-v2, article'
    );
    if (!card) {
      let walker: Element | null = actionBar.parentElement;
      for (let depth = 0; depth < 6 && walker; depth++, walker = walker.parentElement) {
        if (cleanText(walker.textContent, 500).length >= 40) {
          card = walker;
          break;
        }
      }
    }
    if (!card || card.querySelector(`[${QC_BTN_ATTR}="linkedin"]`)) continue;

    const btn = createInlineTriggerButton('linkedin', (buttonEl) => {
      const target = extractLinkedInPost(card!);
      if (!target) {
        showInlineToast('No readable text found in this post.');
        return;
      }
      openPopoverForTarget(target, buttonEl);
    });
    actionBar.appendChild(btn);
  }
}

function extractRedditPost(post: Element): QuickCheckTarget | null {
  const title =
    cleanText(
      post.getAttribute('post-title') ||
        post.querySelector('h1, h2, h3, a.title, [slot="title"]')?.textContent,
      240
    ) || undefined;
  const author =
    cleanText(post.getAttribute('author') || post.querySelector('a.author')?.textContent, 80) ||
    undefined;
  const subreddit =
    cleanText(post.getAttribute('subreddit-prefixed-name') || '', 80) || undefined;
  const body = cleanText(
    post.querySelector('[slot="text-body"], [data-click-id="text"], .md, .expando')?.textContent
  );
  const text = body || title || '';
  if (!text) return null;

  return {
    platform: 'reddit',
    author,
    handle: subreddit,
    title,
    text,
    url: location.href,
    sourceLabel: subreddit ? `Reddit (${subreddit})` : 'Reddit post',
  };
}

function scanReddit(): void {
  const posts = document.querySelectorAll(
    'shreddit-post, div[data-testid="post-container"], .thing.link'
  );
  for (const post of posts) {
    const actionBar =
      post.querySelector('.flat-list.buttons, [data-testid="post-bottom-bar"]') || post;
    if (actionBar.querySelector(`[${QC_BTN_ATTR}="reddit"]`)) continue;

    const btn = createInlineTriggerButton('reddit', (buttonEl) => {
      const target = extractRedditPost(post);
      if (!target) return;
      openPopoverForTarget(target, buttonEl);
    });
    actionBar.appendChild(btn);
  }
}

function scanHackerNews(): void {
  const stories = document.querySelectorAll('tr.athing');
  for (const story of stories) {
    const nextRow = story.nextElementSibling;
    const subline = nextRow?.querySelector('.subline');
    if (!subline || subline.querySelector(`[${QC_BTN_ATTR}="hackernews"]`)) continue;

    const btn = createInlineTriggerButton('hackernews', (buttonEl) => {
      const titleEl = story.querySelector('.titleline a') as HTMLAnchorElement | null;
      const title = cleanText(titleEl?.textContent, 240);
      if (!title) return;
      openPopoverForTarget(
        {
          platform: 'hackernews',
          title,
          text: `${title}${titleEl?.href ? `\n${titleEl.href}` : ''}`,
          url: titleEl?.href || location.href,
          sourceLabel: 'Hacker News',
        },
        buttonEl
      );
    });
    subline.appendChild(btn);
  }

  const comments = document.querySelectorAll('tr.comtr');
  for (const comment of comments) {
    const head = comment.querySelector('.comhead');
    if (!head || head.querySelector(`[${QC_BTN_ATTR}="hackernews"]`)) continue;

    const btn = createInlineTriggerButton('hackernews', (buttonEl) => {
      const author = cleanText(comment.querySelector('.hnuser')?.textContent, 80) || undefined;
      const body = cleanText(comment.querySelector('.commtext')?.textContent);
      if (!body) return;
      openPopoverForTarget(
        {
          platform: 'hackernews',
          author,
          text: body,
          url: location.href,
          sourceLabel: 'HN comment',
        },
        buttonEl
      );
    });
    head.appendChild(btn);
  }
}

function scanGitHub(): void {
  const comments = document.querySelectorAll('.timeline-comment');
  for (const comment of comments) {
    const actions = comment.querySelector('.timeline-comment-actions');
    if (!actions || actions.querySelector(`[${QC_BTN_ATTR}="github"]`)) continue;

    const btn = createInlineTriggerButton('github', (buttonEl) => {
      const author = cleanText(comment.querySelector('.author')?.textContent, 80) || undefined;
      const body = cleanText(comment.querySelector('.comment-body')?.textContent);
      if (!body) return;
      openPopoverForTarget(
        {
          platform: 'github',
          author,
          text: body,
          url: location.href,
          sourceLabel: 'GitHub comment',
        },
        buttonEl
      );
    });
    actions.appendChild(btn);
  }
}

export function scanQuickCheckTargets(): void {
  if (shouldSuppressOnHost() || !quickCheckEnabled) return;
  const platform = detectPlatform();
  if (!platform) return;

  if (platform === 'x') scanX();
  else if (platform === 'linkedin') scanLinkedIn();
  else if (platform === 'reddit') scanReddit();
  else if (platform === 'hackernews') scanHackerNews();
  else if (platform === 'github') scanGitHub();
}

function removeInjectedButtons(): void {
  document.querySelectorAll(`[${QC_BTN_ATTR}]`).forEach((el) => el.remove());
  hidePopover();
  hideUniversalPill();
}

function isOwnOverlayNode(node: Node): boolean {
  if (!(node instanceof Element)) return false;
  return node.id === OVERLAY_ROOT_ID || node.hasAttribute(QC_BTN_ATTR);
}

function scheduleScan(): void {
  if (scanTimer) return;
  scanTimer = setTimeout(() => {
    scanTimer = null;
    scanQuickCheckTargets();
  }, 250);
}

function ensureObserver(): void {
  const platform = detectPlatform();
  if (!platform) return;

  if (!observer && document.body) {
    observer = new MutationObserver((mutations) => {
      if (!quickCheckEnabled) return;
      const hasExternalChange = mutations.some((m) => {
        const touched = [...Array.from(m.addedNodes), ...Array.from(m.removedNodes)];
        return touched.length === 0 || touched.some((n) => !isOwnOverlayNode(n));
      });
      if (hasExternalChange) {
        scheduleScan();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  if (!periodicScanTimer) {
    periodicScanTimer = setInterval(() => {
      if (quickCheckEnabled && document.visibilityState !== 'hidden') {
        scanQuickCheckTargets();
      }
    }, 1500);
  }
}

function extractArticleBlock(block: Element): QuickCheckTarget | null {
  const title =
    cleanText(
      block.querySelector('h1, h2, h3')?.textContent || document.title,
      240
    ) || undefined;
  const text = cleanText(block.textContent);
  if (text.length < MIN_ARTICLE_CHARS) return null;

  return {
    platform: 'article',
    title,
    text,
    url: location.href,
    sourceLabel: location.hostname || 'Article',
  };
}

function ensureUniversalPill(): HTMLElement {
  ensureQuickCheckStyles();
  const root = ensureOverlayRoot();
  if (pillEl && pillEl.isConnected) return pillEl;

  const pill = document.createElement('button');
  pill.id = QC_PILL_ID;
  pill.type = 'button';
  pill.className = 'qc-pill';
  pill.setAttribute('data-testid', 'gemini-universal-qc-pill');
  pill.setAttribute('aria-label', 'Ask Gemini');
  pill.setAttribute('data-tip', 'Ask Gemini');
  pill.title = 'Ask Gemini';
  pill.appendChild(createGeminiIconSvg(16));
  pill.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const block = activeHoveredBlock;
    if (!block) return;
    const target = extractArticleBlock(block);
    if (!target) {
      showInlineToast('Not enough readable text in this section.');
      return;
    }
    openPopoverForTarget(target, pill);
  });

  root.appendChild(pill);
  pillEl = pill;
  return pill;
}

function showUniversalPillForBlock(block: Element): void {
  const rect = block.getBoundingClientRect();
  if (rect.width < 260 || rect.height < 80) {
    hideUniversalPill();
    return;
  }
  const textLen = (block.textContent || '').trim().length;
  if (textLen < MIN_ARTICLE_CHARS) {
    hideUniversalPill();
    return;
  }

  activeHoveredBlock = block;
  const pill = ensureUniversalPill();
  pill.style.display = 'inline-flex';
  const margin = 10;
  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 768;
  const pillW = 34;
  const left = Math.max(margin, Math.min(vw - pillW - margin, rect.right - pillW - 8));
  const top = Math.max(margin, Math.min(vh - 36, rect.top + 8));
  pill.style.left = `${Math.round(left)}px`;
  pill.style.top = `${Math.round(top)}px`;
}

function handlePointerMove(e: Event): void {
  if (!universalEnabled || shouldSuppressOnHost()) return;
  if (detectPlatform() !== null) return;
  if (popoverEl && popoverEl.style.display === 'flex') return;

  const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
  if (path.some((n) => n instanceof Element && (n.id === OVERLAY_ROOT_ID || n.id === QC_PILL_ID))) {
    return;
  }

  const target = e.target instanceof Element ? e.target : null;
  if (!target || target.closest(`#${OVERLAY_ROOT_ID}`)) return;

  if (hoverRafId !== null) return;
  hoverRafId = requestAnimationFrame(() => {
    hoverRafId = null;
    const block = target.closest(
      'article, [role="article"], main, .post, .entry-content, .article-content'
    );
    if (!block) {
      hideUniversalPill();
      return;
    }
    showUniversalPillForBlock(block);
  });
}

function handleDocumentClick(e: MouseEvent): void {
  if (!popoverEl || popoverEl.style.display !== 'flex') return;
  const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
  const insidePopover = path.some((n) => n === popoverEl || (n instanceof Element && n.id === QC_POPOVER_ID));
  const insideAnchor = activeAnchorBtn ? path.some((n) => n === activeAnchorBtn) : false;
  if (!insidePopover && !insideAnchor) {
    hidePopover();
  }
}

function handleKeyDown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    hidePopover();
  }
}

function handleScroll(): void {
  if (!popoverEl || popoverEl.style.display !== 'flex') {
    hideUniversalPill();
  }
}

export function setQuickCheckConfig(config: {
  enabled?: boolean;
  universalEnabled?: boolean;
  displayMode?: QuickCheckDisplayMode;
}): void {
  if (typeof config.enabled === 'boolean') {
    quickCheckEnabled = config.enabled;
  }
  if (typeof config.universalEnabled === 'boolean') {
    universalEnabled = config.universalEnabled;
  }
  if (config.displayMode === 'inline' || config.displayMode === 'popup') {
    defaultDisplayMode = config.displayMode;
    popupModeOverride = null;
  }

  if (!quickCheckEnabled) {
    document.querySelectorAll(`[${QC_BTN_ATTR}]`).forEach((el) => el.remove());
    if (periodicScanTimer) {
      clearInterval(periodicScanTimer);
      periodicScanTimer = null;
    }
    hidePopover();
  } else {
    scanQuickCheckTargets();
    ensureObserver();
  }

  if (!universalEnabled) {
    hideUniversalPill();
  }
}

export function installQuickCheck(): void {
  if (installed || shouldSuppressOnHost()) return;
  installed = true;

  // Clear stale buttons left by a previous extension version before attaching fresh listeners
  document.querySelectorAll(`[${QC_BTN_ATTR}]`).forEach((el) => el.remove());

  scanQuickCheckTargets();
  ensureObserver();

  document.addEventListener('pointermove', handlePointerMove, { passive: true });
  document.addEventListener('click', handleDocumentClick, true);
  document.addEventListener('keydown', handleKeyDown, true);
  window.addEventListener('scroll', handleScroll, { passive: true });
}

export function __resetQuickCheckForTests(): void {
  removeInjectedButtons();
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  if (scanTimer) {
    clearTimeout(scanTimer);
    scanTimer = null;
  }
  if (periodicScanTimer) {
    clearInterval(periodicScanTimer);
    periodicScanTimer = null;
  }
  if (hoverRafId !== null) {
    cancelAnimationFrame(hoverRafId);
    hoverRafId = null;
  }
  popoverEl?.remove();
  pillEl?.remove();
  popoverEl = null;
  pillEl = null;
  activeTarget = null;
  activeAnchorBtn = null;
  activeHoveredBlock = null;
  defaultDisplayMode = 'inline';
  popupModeOverride = null;
  quickCheckEnabled = true;
  universalEnabled = true;
  if (installed) {
    document.removeEventListener('pointermove', handlePointerMove);
    document.removeEventListener('click', handleDocumentClick, true);
    document.removeEventListener('keydown', handleKeyDown, true);
    window.removeEventListener('scroll', handleScroll);
  }
  installed = false;
}
