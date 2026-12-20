import { copyTextSafely } from '../shared/messaging';
import { OVERLAY_ROOT_ID } from './dom-snapshot';
import { ensureOverlayRoot } from './overlay';

export type SelectionToolbarAction = 'ask' | 'explain' | 'summarize' | 'translate' | 'rewrite';

export interface SelectionInlineUpdatePayload {
  runId: string;
  conversationId?: string;
  status: 'streaming' | 'done' | 'error';
  text: string;
  error?: string;
}

const ACTION_LABELS: Record<SelectionToolbarAction, string> = {
  ask: 'Ask Gemini',
  explain: 'Explain',
  summarize: 'Summarize',
  translate: 'Translate',
  rewrite: 'Rewrite',
};

let toolbarEnabled = true;
let installed = false;
let toolbarEl: HTMLElement | null = null;
let toastEl: HTMLElement | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let askBoxEl: HTMLElement | null = null;
let resultCardEl: HTMLElement | null = null;
let resultBodyEl: HTMLElement | null = null;
let resultTitleEl: HTMLElement | null = null;
let activeInlineRunId: string | null = null;
let activeInlineConversationId: string | null = null;
let activeInlineText = '';
let activeAskSubmitHandler: ((question: string) => void) | null = null;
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

function hideAskBox(): void {
  if (askBoxEl) {
    askBoxEl.style.display = 'none';
  }
}

function hideResultCard(): void {
  if (resultCardEl) {
    resultCardEl.style.display = 'none';
  }
  activeInlineRunId = null;
  activeInlineConversationId = null;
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
    .sel-card {
      position: fixed;
      bottom: 20px;
      right: 20px;
      width: min(380px, calc(100vw - 32px));
      max-height: min(440px, calc(100vh - 80px));
      display: none;
      flex-direction: column;
      background: rgba(15, 23, 42, 0.97);
      color: #f8fafc;
      border: 1px solid rgba(129, 140, 248, 0.45);
      border-radius: 14px;
      box-shadow: 0 18px 42px rgba(0, 0, 0, 0.45);
      pointer-events: auto;
      z-index: 2147483647;
      overflow: hidden;
      backdrop-filter: blur(10px);
      font-size: 12.5px;
      line-height: 1.5;
    }
    .sel-card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 9px 12px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.2);
      background: rgba(30, 41, 59, 0.9);
      font-weight: 600;
      font-size: 12px;
    }
    .sel-card-title {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: #e2e8f0;
    }
    .sel-card-actions {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .sel-icon-btn {
      background: rgba(51, 65, 85, 0.7);
      border: 1px solid rgba(148, 163, 184, 0.25);
      color: #e2e8f0;
      border-radius: 6px;
      padding: 2px 7px;
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
    }
    .sel-icon-btn:hover {
      background: rgba(99, 102, 241, 0.45);
      color: #fff;
    }
    .sel-card-body {
      padding: 10px 12px;
      overflow-y: auto;
      white-space: pre-wrap;
      word-break: break-word;
      color: #f1f5f9;
      flex: 1;
    }
    .sel-card-body.is-error {
      color: #fca5a5;
    }
    .sel-card-footer {
      padding: 7px 12px;
      border-top: 1px solid rgba(148, 163, 184, 0.16);
      font-size: 10.5px;
      color: #94a3b8;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .sel-ask-quote {
      font-size: 11px;
      color: #cbd5e1;
      border-left: 2px solid #818cf8;
      padding-left: 8px;
      margin-bottom: 8px;
      max-height: 54px;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .sel-ask-row {
      display: flex;
      gap: 6px;
      align-items: center;
    }
    .sel-ask-input {
      flex: 1;
      min-width: 0;
      background: rgba(30, 41, 59, 0.95);
      color: #f8fafc;
      border: 1px solid rgba(148, 163, 184, 0.35);
      border-radius: 8px;
      padding: 7px 10px;
      font-size: 12px;
      outline: none;
    }
    .sel-ask-input:focus {
      border-color: #818cf8;
    }
    .sel-ask-send {
      background: linear-gradient(135deg, #2563eb, #6366f1);
      color: #fff;
      border: 0;
      border-radius: 8px;
      padding: 7px 12px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .sel-ask-send:hover { opacity: 0.92; }
  `;
  root.appendChild(style);
}

function showResultCard(title: string, runId: string, conversationId?: string): void {
  ensureInlineStyles();
  const root = ensureOverlayRoot();
  if (!resultCardEl || !resultCardEl.isConnected) {
    const card = document.createElement('div');
    card.className = 'sel-card';
    card.setAttribute('data-testid', 'gemini-selection-result');

    const header = document.createElement('div');
    header.className = 'sel-card-header';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'sel-card-title';
    header.appendChild(titleSpan);

    const actions = document.createElement('div');
    actions.className = 'sel-card-actions';

    const popoutBtn = document.createElement('button');
    popoutBtn.type = 'button';
    popoutBtn.className = 'sel-icon-btn';
    popoutBtn.setAttribute('data-testid', 'gemini-selection-popout');
    popoutBtn.textContent = 'Pop out';
    popoutBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const targetConvId = activeInlineConversationId || undefined;
      if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        void chrome.runtime
          .sendMessage({
            type: 'OPEN_DETACHED_POPUP',
            conversationId: targetConvId,
          })
          .catch(() => {});
      }
      hideResultCard();
    });

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'sel-icon-btn';
    copyBtn.setAttribute('data-testid', 'gemini-selection-copy');
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!activeInlineText) return;
      void copyTextSafely(activeInlineText).then((ok) => {
        if (!ok) return;
        copyBtn.textContent = 'Copied';
        setTimeout(() => {
          copyBtn.textContent = 'Copy';
        }, 1400);
      });
    });

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'sel-icon-btn';
    closeBtn.setAttribute('data-testid', 'gemini-selection-close');
    closeBtn.textContent = 'Close';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      hideResultCard();
    });

    actions.appendChild(popoutBtn);
    actions.appendChild(copyBtn);
    actions.appendChild(closeBtn);
    header.appendChild(actions);

    const body = document.createElement('div');
    body.className = 'sel-card-body';
    body.setAttribute('data-testid', 'gemini-selection-result-body');

    const footer = document.createElement('div');
    footer.className = 'sel-card-footer';
    footer.textContent = 'Saved to Gemini chat history (Alt+G)';

    card.appendChild(header);
    card.appendChild(body);
    card.appendChild(footer);
    root.appendChild(card);

    resultCardEl = card;
    resultTitleEl = titleSpan;
    resultBodyEl = body;
  }

  activeInlineRunId = runId;
  activeInlineConversationId = conversationId ?? null;
  activeInlineText = '';
  if (resultTitleEl) {
    resultTitleEl.textContent = '';
    const spark = document.createElement('span');
    spark.className = 'sel-spark';
    spark.textContent = '✦';
    resultTitleEl.appendChild(spark);
    resultTitleEl.appendChild(document.createTextNode(title));
  }
  if (resultBodyEl) {
    resultBodyEl.classList.remove('is-error');
    resultBodyEl.textContent = 'Thinking...';
  }
  resultCardEl.style.display = 'flex';
}

function sendSelectionAction(
  action: SelectionToolbarAction,
  text: string,
  customQuestion?: string
): void {
  if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
  const payload: Record<string, unknown> = {
    type: 'SELECTION_TOOLBAR_ACTION',
    action,
    text,
    url: location.href,
    title: document.title,
  };
  if (customQuestion) {
    payload.customQuestion = customQuestion;
  }

  void chrome.runtime
    .sendMessage(payload)
    .then(
      (
        res:
          | {
              delivered?: boolean;
              queued?: boolean;
              inlineAsk?: boolean;
              inlineRunId?: string;
              conversationId?: string;
            }
          | undefined
      ) => {
        if (!res) return;
        if (res.inlineRunId) {
          hideAskBox();
          showResultCard(ACTION_LABELS[action] || 'Gemini', res.inlineRunId, res.conversationId);
          return;
        }
        if (res.inlineAsk) {
          showAskBox(text);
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

function showAskBox(
  selectedText: string,
  onSubmit?: (question: string) => void,
  placeholder = 'Ask Gemini about this selection...'
): void {
  ensureInlineStyles();
  const root = ensureOverlayRoot();
  activeAskSubmitHandler = onSubmit ?? null;
  if (!askBoxEl || !askBoxEl.isConnected) {
    const box = document.createElement('div');
    box.className = 'sel-card';
    box.setAttribute('data-testid', 'gemini-selection-ask-box');

    const header = document.createElement('div');
    header.className = 'sel-card-header';
    const titleSpan = document.createElement('span');
    titleSpan.className = 'sel-card-title';
    const spark = document.createElement('span');
    spark.className = 'sel-spark';
    spark.textContent = '✦';
    titleSpan.appendChild(spark);
    titleSpan.appendChild(document.createTextNode('Ask Gemini'));
    header.appendChild(titleSpan);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'sel-icon-btn';
    closeBtn.setAttribute('data-testid', 'gemini-selection-ask-close');
    closeBtn.textContent = 'Close';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      hideAskBox();
    });
    header.appendChild(closeBtn);

    const body = document.createElement('div');
    body.className = 'sel-card-body';

    const quote = document.createElement('div');
    quote.className = 'sel-ask-quote';
    quote.setAttribute('data-testid', 'gemini-selection-ask-quote');

    const row = document.createElement('div');
    row.className = 'sel-ask-row';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'sel-ask-input';
    input.setAttribute('data-testid', 'gemini-selection-ask-input');
    input.placeholder = placeholder;

    const sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.className = 'sel-ask-send';
    sendBtn.setAttribute('data-testid', 'gemini-selection-ask-send');
    sendBtn.textContent = 'Send';

    const submitQuestion = () => {
      const q = input.value.trim();
      const targetText = box.dataset.selectionText || currentSelectionText;
      if (!q) return;
      input.value = '';
      hideAskBox();
      if (activeAskSubmitHandler) {
        const handler = activeAskSubmitHandler;
        activeAskSubmitHandler = null;
        handler(q);
        return;
      }
      if (!targetText) return;
      sendSelectionAction('ask', targetText, q);
    };

    sendBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      submitQuestion();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitQuestion();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        hideAskBox();
      }
    });

    row.appendChild(input);
    row.appendChild(sendBtn);
    body.appendChild(quote);
    body.appendChild(row);
    box.appendChild(header);
    box.appendChild(body);
    root.appendChild(box);
    askBoxEl = box;
  }

  hideResultCard();
  askBoxEl.dataset.selectionText = selectedText;
  const quoteEl = askBoxEl.querySelector('[data-testid="gemini-selection-ask-quote"]');
  if (quoteEl) {
    quoteEl.textContent =
      selectedText.length > 140 ? `${selectedText.slice(0, 140)}...` : selectedText;
  }
  askBoxEl.style.display = 'flex';
  const inputEl = askBoxEl.querySelector(
    '[data-testid="gemini-selection-ask-input"]'
  ) as HTMLInputElement | null;
  if (inputEl) {
    inputEl.placeholder = placeholder;
    setTimeout(() => inputEl.focus(), 10);
  }
}

export function showInlineResultCard(
  title: string,
  runId: string,
  conversationId?: string
): void {
  hideAskBox();
  showResultCard(title, runId, conversationId);
}

export function showInlineAskBox(
  previewText: string,
  onSubmit: (question: string) => void,
  placeholder = 'Ask Gemini about this post...'
): void {
  showAskBox(previewText, onSubmit, placeholder);
}

export function showInlineToast(message: string): void {
  showToast(message);
}

export function updateSelectionInlineResult(payload: SelectionInlineUpdatePayload): void {
  if (!resultCardEl || !resultBodyEl || !resultCardEl.isConnected) {
    showResultCard('Gemini', payload.runId, payload.conversationId);
  }
  if (!resultCardEl || !resultBodyEl) return;
  if (activeInlineRunId && payload.runId !== activeInlineRunId) return;
  activeInlineRunId = payload.runId;
  if (payload.conversationId) {
    activeInlineConversationId = payload.conversationId;
  }
  if (payload.status === 'error') {
    resultBodyEl.classList.add('is-error');
    resultBodyEl.textContent = payload.error || 'Could not get a response from Gemini.';
    return;
  }
  resultBodyEl.classList.remove('is-error');
  activeInlineText = payload.text || '';
  resultBodyEl.textContent = activeInlineText || 'Thinking...';
  resultCardEl.style.display = 'flex';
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
  askBoxEl?.remove();
  resultCardEl?.remove();
  toolbarEl = null;
  toastEl = null;
  askBoxEl = null;
  resultCardEl = null;
  resultBodyEl = null;
  resultTitleEl = null;
  activeInlineRunId = null;
  activeInlineText = '';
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
