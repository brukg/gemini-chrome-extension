import { ensureOverlayRoot } from './overlay';

const EMB_STYLES_ID = 'gemini-embedded-panel-styles';

const ICON_EXPAND =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
const ICON_COMPACT =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
const ICON_CLOSE =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
const ICON_GRIP =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" opacity="0.55"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>';

let shellEl: HTMLElement | null = null;
let iframeEl: HTMLIFrameElement | null = null;
let expandBtnEl: HTMLButtonElement | null = null;
let isExpanded = false;
let escapeInstalled = false;

function ensureEmbeddedStyles(): void {
  const root = ensureOverlayRoot();
  if (root.querySelector(`#${EMB_STYLES_ID}`)) return;
  const style = document.createElement('style');
  style.id = EMB_STYLES_ID;
  style.textContent = `
    .emb-shell {
      position: fixed;
      bottom: 64px;
      right: 20px;
      width: min(440px, calc(100vw - 32px));
      height: min(580px, calc(100vh - 96px));
      display: none;
      flex-direction: column;
      background: #0f172a;
      color: #f8fafc;
      border: 1px solid rgba(148, 163, 184, 0.24);
      border-radius: 16px;
      box-shadow: 0 24px 56px -12px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.06);
      pointer-events: auto;
      z-index: 2147483647;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      transition: width 160ms ease, height 160ms ease;
    }
    .emb-shell.is-expanded {
      width: min(720px, calc(100vw - 40px));
      height: min(88vh, calc(100vh - 48px));
    }
    .emb-shell.is-dragging {
      transition: none;
    }
    .emb-shell.is-dragging iframe {
      pointer-events: none;
    }
    .emb-bar {
      height: 30px;
      min-height: 30px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 0 6px 0 10px;
      background: #0b1220;
      border-bottom: 1px solid rgba(148, 163, 184, 0.14);
      cursor: move;
      user-select: none;
    }
    .emb-title {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11.5px;
      font-weight: 600;
      color: #cbd5e1;
      letter-spacing: 0.01em;
    }
    .emb-spark {
      color: #93c5fd;
      font-size: 12px;
      line-height: 1;
    }
    .emb-actions {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      flex-shrink: 0;
    }
    .emb-icon-btn {
      position: relative;
      width: 22px;
      height: 22px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: transparent;
      border: 0;
      color: #94a3b8;
      border-radius: 6px;
      padding: 0;
      cursor: pointer;
      transition: background 120ms ease, color 120ms ease;
    }
    .emb-icon-btn:hover {
      background: rgba(148, 163, 184, 0.16);
      color: #f8fafc;
    }
    .emb-icon-btn[data-tip]::after {
      content: attr(data-tip);
      position: absolute;
      top: calc(100% + 5px);
      right: 0;
      background: #020617;
      color: #f1f5f9;
      border: 1px solid rgba(148, 163, 184, 0.25);
      border-radius: 6px;
      padding: 2px 6px;
      font-size: 10.5px;
      font-weight: 500;
      line-height: 1.3;
      white-space: nowrap;
      pointer-events: none;
      opacity: 0;
      transform: translateY(-2px);
      transition: opacity 100ms ease, transform 100ms ease;
      z-index: 20;
    }
    .emb-icon-btn[data-tip]:hover::after,
    .emb-icon-btn[data-tip]:focus-visible::after {
      opacity: 1;
      transform: translateY(0);
    }
    .emb-frame {
      flex: 1;
      width: 100%;
      height: 100%;
      border: 0;
      background: #0f172a;
      display: block;
    }
  `;
  root.appendChild(style);
}

function clampShellToViewport(shell: HTMLElement): void {
  if (!shell.style.left && !shell.style.top) return;
  const margin = 8;
  const vw = window.innerWidth || 1024;
  const vh = window.innerHeight || 768;
  const rect = shell.getBoundingClientRect();
  const width = shell.offsetWidth || rect.width || 440;
  const height = shell.offsetHeight || rect.height || 580;
  const curLeft = Number.parseFloat(shell.style.left) || rect.left;
  const curTop = Number.parseFloat(shell.style.top) || rect.top;
  const nextLeft = Math.max(margin, Math.min(vw - width - margin, curLeft));
  const nextTop = Math.max(margin, Math.min(vh - Math.min(height, vh - margin * 2) - margin, curTop));
  shell.style.left = `${Math.round(nextLeft)}px`;
  shell.style.top = `${Math.round(nextTop)}px`;
}

function makeBarDraggable(bar: HTMLElement, shell: HTMLElement): void {
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if ((e.target as Element | null)?.closest('button')) return;
    const rect = shell.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const origLeft = rect.left;
    const origTop = rect.top;

    shell.classList.add('is-dragging');
    shell.style.right = 'auto';
    shell.style.bottom = 'auto';
    shell.style.left = `${Math.round(origLeft)}px`;
    shell.style.top = `${Math.round(origTop)}px`;

    const onMove = (moveEvent: PointerEvent) => {
      const margin = 8;
      const vw = window.innerWidth || 1024;
      const vh = window.innerHeight || 768;
      const width = shell.offsetWidth || rect.width || 440;
      const height = shell.offsetHeight || rect.height || 580;
      const nextLeft = Math.max(margin, Math.min(vw - width - margin, origLeft + (moveEvent.clientX - startX)));
      const nextTop = Math.max(margin, Math.min(vh - Math.min(height, vh - margin * 2) - margin, origTop + (moveEvent.clientY - startY)));
      shell.style.left = `${Math.round(nextLeft)}px`;
      shell.style.top = `${Math.round(nextTop)}px`;
    };

    const onUp = () => {
      shell.classList.remove('is-dragging');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });
}

function handleDocumentKeyDown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && isEmbeddedPanelOpen()) {
    hideEmbeddedPanel();
  }
}

function ensureEscapeListener(): void {
  if (escapeInstalled || typeof document === 'undefined') return;
  escapeInstalled = true;
  document.addEventListener('keydown', handleDocumentKeyDown);
}

function syncExpandButton(): void {
  if (!expandBtnEl || !shellEl) return;
  shellEl.classList.toggle('is-expanded', isExpanded);
  const label = isExpanded ? 'Compact' : 'Expand';
  expandBtnEl.innerHTML = isExpanded ? ICON_COMPACT : ICON_EXPAND;
  expandBtnEl.setAttribute('aria-label', label);
  expandBtnEl.setAttribute('data-tip', label);
  expandBtnEl.setAttribute('title', label);
}

function ensureShell(): HTMLElement {
  ensureEmbeddedStyles();
  ensureEscapeListener();
  const root = ensureOverlayRoot();
  if (shellEl && shellEl.isConnected) return shellEl;

  const shell = document.createElement('div');
  shell.className = 'emb-shell';
  shell.setAttribute('data-testid', 'gemini-embedded-panel');

  const bar = document.createElement('div');
  bar.className = 'emb-bar';
  bar.setAttribute('data-testid', 'gemini-embedded-bar');

  const title = document.createElement('span');
  title.className = 'emb-title';
  title.innerHTML = `${ICON_GRIP}<span class="emb-spark">✦</span><span>Gemini</span>`;
  bar.appendChild(title);

  const actions = document.createElement('div');
  actions.className = 'emb-actions';

  const expandBtn = document.createElement('button');
  expandBtn.type = 'button';
  expandBtn.className = 'emb-icon-btn';
  expandBtn.setAttribute('data-testid', 'gemini-embedded-expand');
  expandBtn.setAttribute('aria-label', 'Expand');
  expandBtn.setAttribute('data-tip', 'Expand');
  expandBtn.setAttribute('title', 'Expand');
  expandBtn.innerHTML = ICON_EXPAND;
  expandBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    isExpanded = !isExpanded;
    syncExpandButton();
    clampShellToViewport(shell);
  });

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'emb-icon-btn';
  closeBtn.setAttribute('data-testid', 'gemini-embedded-close');
  closeBtn.setAttribute('aria-label', 'Close');
  closeBtn.setAttribute('data-tip', 'Close');
  closeBtn.setAttribute('title', 'Close (Esc)');
  closeBtn.innerHTML = ICON_CLOSE;
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    hideEmbeddedPanel();
  });

  actions.appendChild(expandBtn);
  actions.appendChild(closeBtn);
  bar.appendChild(actions);

  shell.appendChild(bar);
  root.appendChild(shell);

  makeBarDraggable(bar, shell);

  shellEl = shell;
  expandBtnEl = expandBtn;
  syncExpandButton();
  return shell;
}

function getEmbeddedUrl(): string {
  if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
    return chrome.runtime.getURL('embedded.html?embedded=1');
  }
  return 'embedded.html?embedded=1';
}

export function openEmbeddedPanel(): void {
  const shell = ensureShell();
  if (!iframeEl || !iframeEl.isConnected) {
    const iframe = document.createElement('iframe');
    iframe.className = 'emb-frame';
    iframe.setAttribute('data-testid', 'gemini-embedded-iframe');
    iframe.setAttribute('title', 'Side Panel Agent for Gemini');
    iframe.setAttribute('allow', 'microphone; clipboard-write; clipboard-read');
    iframe.src = getEmbeddedUrl();
    shell.appendChild(iframe);
    iframeEl = iframe;
  }
  shell.style.display = 'flex';
  clampShellToViewport(shell);
}

export function hideEmbeddedPanel(): void {
  if (iframeEl) {
    iframeEl.remove();
    iframeEl = null;
  }
  if (shellEl) {
    shellEl.style.display = 'none';
  }
}

export function isEmbeddedPanelOpen(): boolean {
  return Boolean(shellEl && shellEl.isConnected && shellEl.style.display === 'flex' && iframeEl);
}

export function resetEmbeddedPanelForTest(): void {
  hideEmbeddedPanel();
  shellEl?.remove();
  shellEl = null;
  iframeEl = null;
  expandBtnEl = null;
  isExpanded = false;
  if (escapeInstalled && typeof document !== 'undefined') {
    document.removeEventListener('keydown', handleDocumentKeyDown);
    escapeInstalled = false;
  }
}
