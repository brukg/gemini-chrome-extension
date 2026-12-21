import { OVERLAY_ROOT_ID } from './dom-snapshot';
import { openEmbeddedPanel } from './embedded-panel';
import { ensureOverlayRoot } from './overlay';

export type SelectionToolbarAction = 'ask' | 'explain' | 'summarize' | 'translate' | 'rewrite';

let toolbarEnabled = true;
let installed = false;
let toolbarEl: HTMLElement | null = null;
let toastEl: HTMLElement | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let currentSelectionText = '';

function isEditableElement(node: Node | null): boolean {
  const el = node instanceof Element ? node : node?.parentElement;
  if (!el) return false;
  if (el.closest(`#${OVERLAY_ROOT_ID}`)) return true;
  if (el.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) {
    return true;
  }
  return false;
}

function shouldSuppressOnHost(): boolean {
  const host = location.hostname.toLowerCase();
  return host === 'gemini.google.com' || host === 'accounts.google.com';
}

function hideToolbar(): void {
  if (toolbarEl) {
    toolbarEl.style.display = 'none';
  }
}

function ensureInlineStyles(): void {
  const root = ensureOverlayRoot();
  if (root.querySelector('#gemini-selection-styles')) return;
  const style = document.createElement('style');
  style.id = 'gemini-selection-styles';
  style.textContent = `
    .sel-bar {
      position: fixed;
      display: none;
      align-items: center;
      gap: 2px;
      background: rgba(15, 23, 42, 0.96);
      color: #f8fafc;
      border: 1px solid rgba(148, 163, 184, 0.3);
      border-radius: 9999px;
      padding: 4px 6px;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
      pointer-events: auto;
      z-index: 2147483647;
      backdrop-filter: blur(8px);
    }
    .sel-btn {
      background: transparent;
      border: 0;
      color: #e2e8f0;
      font-size: 11.5px;
      font-weight: 500;
      padding: 4px 8px;
      border-radius: 9999px;
      cursor: pointer;
      white-space: nowrap;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .sel-btn:hover {
      background: rgba(99, 102, 241, 0.35);
      color: #ffffff;
    }
    .sel-spark { color: #93c5fd; font-size: 12px; }
    .sel-toast {
      position: fixed;
      bottom: 20px;
      right: 20px;
      display: none;
      align-items: center;
      gap: 6px;
      background: rgba(15, 23, 42, 0.96);
      color: #f8fafc;
      border: 1px solid rgba(96, 165, 250, 0.5);
      border-radius: 10px;
      padding: 8px 12px;
      font-size: 12px;
      font-weight: 500;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
      pointer-events: auto;
      z-index: 2147483647;
    }
  `;
  root.appendChild(style);
}

function sendSelectionAction(action: SelectionToolbarAction, text: string): void {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
  const payload: Record<string, unknown> = {
    type: 'SELECTION_TOOLBAR_ACTION',
    action,
    text,
    url: location.href,
    title: document.title,
  };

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
            }
          | undefined
      ) => {
        if (!res) return;
        if (res.openEmbedded) {
          openEmbeddedPanel();
          return;
        }
        if (res.delivered === false && res.queued === true) {
          showToast('Queued for Gemini - open Side Panel (Alt+G) to view');
        }
      }
    )
    .catch(() => {
      showToast('Extension updated - refresh this tab to reconnect');
    });
}

export function showInlineToast(message: string): void {
  showToast(message);
}

function showToast(message: string): void {
  ensureInlineStyles();
  const root = ensureOverlayRoot();
  if (!toastEl || !toastEl.isConnected) {
    toastEl = document.createElement('div');
    toastEl.className = 'sel-toast';
    toastEl.setAttribute('data-testid', 'gemini-selection-toast');
    root.appendChild(toastEl);
  }
  toastEl.textContent = message;
  toastEl.style.display = 'inline-flex';
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (toastEl) toastEl.style.display = 'none';
  }, 3500);
}

function ensureToolbar(): HTMLElement {
  ensureInlineStyles();
  const root = ensureOverlayRoot();
  if (toolbarEl && toolbarEl.isConnected) return toolbarEl;

  const bar = document.createElement('div');
  bar.className = 'sel-bar';
  bar.setAttribute('data-testid', 'gemini-selection-toolbar');

  const actions: Array<{ id: SelectionToolbarAction; label: string; spark?: boolean }> = [
    { id: 'ask', label: 'Ask', spark: true },
    { id: 'explain', label: 'Explain' },
    { id: 'summarize', label: 'Summarize' },
    { id: 'translate', label: 'Translate' },
    { id: 'rewrite', label: 'Rewrite' },
  ];

  for (const act of actions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sel-btn';
    btn.dataset.action = act.id;
    if (act.spark) {
      const sp = document.createElement('span');
      sp.className = 'sel-spark';
      sp.textContent = '✦';
      btn.appendChild(sp);
    }
    btn.appendChild(document.createTextNode(act.label));
    btn.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    btn.addEventListener('mouseup', (e) => {
      e.stopPropagation();
    });
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const textToSend = currentSelectionText || window.getSelection()?.toString().trim() || '';
      hideToolbar();
      if (!textToSend) return;
      sendSelectionAction(act.id, textToSend);
    });
    bar.appendChild(btn);
  }

  root.appendChild(bar);
  toolbarEl = bar;
  return bar;
}

function updateToolbarFromSelection(): void {
  if (!toolbarEnabled || shouldSuppressOnHost()) {
    hideToolbar();
    return;
  }

  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) {
    hideToolbar();
    return;
  }

  const text = sel.toString().trim();
  if (text.length < 3 || text.length > 5000) {
    hideToolbar();
    return;
  }

  if (isEditableElement(sel.anchorNode) || isEditableElement(sel.focusNode)) {
    hideToolbar();
    return;
  }

  const range = sel.getRangeAt(0);
  const rect = range.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) {
    hideToolbar();
    return;
  }

  currentSelectionText = text;
  const bar = ensureToolbar();
  bar.style.display = 'inline-flex';

  const barRect = bar.getBoundingClientRect();
  const top = rect.top > 48 ? rect.top - 40 : Math.min(window.innerHeight - 44, rect.bottom + 8);
  const left = Math.max(
    8,
    Math.min(window.innerWidth - (barRect.width || 300) - 8, rect.left + rect.width / 2 - (barRect.width || 300) / 2)
  );
  bar.style.top = `${Math.round(top)}px`;
  bar.style.left = `${Math.round(left)}px`;
}

export function setSelectionToolbarEnabled(enabled: boolean): void {
  toolbarEnabled = enabled;
  if (!enabled) hideToolbar();
}

export function resetSelectionToolbarForTest(): void {
  toolbarEnabled = true;
  toolbarEl?.remove();
  toastEl?.remove();
  toolbarEl = null;
  toastEl = null;
  currentSelectionText = '';
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
}

export function installSelectionToolbar(): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;

  document.addEventListener('mouseup', (e) => {
    const target = e.target as Node | null;
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const insideOverlay =
      (target instanceof Element && Boolean(target.closest(`#${OVERLAY_ROOT_ID}`))) ||
      path.some((node) => node instanceof Element && node.id === OVERLAY_ROOT_ID);
    if (insideOverlay) return;
    setTimeout(updateToolbarFromSelection, 20);
  });
  document.addEventListener('keyup', (e) => {
    if (e.key === 'Escape') {
      hideToolbar();
      return;
    }
    if (e.shiftKey) {
      setTimeout(updateToolbarFromSelection, 20);
    }
  });
  document.addEventListener('mousedown', (e) => {
    const target = e.target as Node | null;
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    const insideOverlay =
      (target instanceof Element && Boolean(target.closest(`#${OVERLAY_ROOT_ID}`))) ||
      path.some((node) => node instanceof Element && node.id === OVERLAY_ROOT_ID);
    if (insideOverlay) {
      return;
    }
    setTimeout(() => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) hideToolbar();
    }, 10);
  });
  window.addEventListener('scroll', hideToolbar, { passive: true });
}
