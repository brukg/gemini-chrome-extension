import { renderMarkdownToSafeHtml } from '../shared/markdown';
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

export interface QuickCardConversationPayload {
  conversationId: string;
  title: string;
  messages: Array<{ role: 'user' | 'model'; text: string; error?: string }>;
  activeRunId?: string;
}

interface InlineTurn {
  role: 'user' | 'model';
  text: string;
  runId?: string;
  isError?: boolean;
}

const ACTION_LABELS: Record<SelectionToolbarAction, string> = {
  ask: 'Ask Gemini',
  explain: 'Explain',
  summarize: 'Summarize',
  translate: 'Translate',
  rewrite: 'Rewrite',
};

const ICON_EXPAND =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
const ICON_COMPACT =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
const ICON_POPOUT =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>';
const ICON_COPY =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const ICON_CHECK =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
const ICON_CLOSE =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
const ICON_SEND =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>';
const ICON_STOP =
  '<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>';

let toolbarEnabled = true;
let installed = false;
let toolbarEl: HTMLElement | null = null;
let toastEl: HTMLElement | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let askBoxEl: HTMLElement | null = null;
let resultCardEl: HTMLElement | null = null;
let resultBodyEl: HTMLElement | null = null;
let resultTitleEl: HTMLElement | null = null;
let followupInputEl: HTMLInputElement | null = null;
let followupSendBtnEl: HTMLButtonElement | null = null;
let activeInlineRunId: string | null = null;
let activeInlineConversationId: string | null = null;
let activeInlineText = '';
let inlineTurns: InlineTurn[] = [];
let isInlineStreaming = false;
let isCardExpanded = false;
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

function abortActiveInlineRun(): void {
  if (!isInlineStreaming) return;
  const runId = activeInlineRunId;
  isInlineStreaming = false;
  syncFollowupControls();
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    void chrome.runtime
      .sendMessage({
        type: 'ABORT_INLINE_RUN',
        runId: runId || undefined,
      })
      .catch(() => {});
  }
}

function hideResultCard(opts?: { abort?: boolean }): void {
  if (opts?.abort !== false) {
    abortActiveInlineRun();
  }
  if (resultCardEl) {
    resultCardEl.style.display = 'none';
  }
  activeInlineRunId = null;
  activeInlineConversationId = null;
  isInlineStreaming = false;
  inlineTurns = [];
  syncFollowupControls();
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
      bottom: 64px;
      right: 20px;
      width: min(420px, calc(100vw - 32px));
      max-height: min(500px, calc(100vh - 96px));
      display: none;
      flex-direction: column;
      background: rgba(15, 23, 42, 0.95);
      color: #f8fafc;
      border: 1px solid rgba(148, 163, 184, 0.22);
      border-radius: 16px;
      box-shadow: 0 24px 56px -12px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.06);
      pointer-events: auto;
      z-index: 2147483647;
      overflow: hidden;
      backdrop-filter: blur(16px);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 13px;
      line-height: 1.6;
      transition: width 160ms ease, height 160ms ease;
    }
    .sel-card.is-expanded {
      width: min(680px, calc(100vw - 40px));
      height: min(76vh, calc(100vh - 80px));
      max-height: min(76vh, calc(100vh - 80px));
    }
    .sel-card.is-dragging {
      transition: none;
    }
    .sel-card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 10px 10px 14px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.14);
      background: rgba(30, 41, 59, 0.68);
      font-weight: 600;
      font-size: 12.5px;
      cursor: move;
      user-select: none;
    }
    .sel-card-title {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      color: #f1f5f9;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .sel-card-actions {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      flex-shrink: 0;
    }
    .sel-icon-btn {
      position: relative;
      width: 28px;
      height: 28px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: transparent;
      border: 0;
      color: #94a3b8;
      border-radius: 7px;
      padding: 0;
      cursor: pointer;
      transition: background 120ms ease, color 120ms ease;
    }
    .sel-icon-btn:hover {
      background: rgba(148, 163, 184, 0.16);
      color: #f8fafc;
    }
    .sel-icon-btn.is-copied {
      color: #34d399;
    }
    .sel-icon-btn[data-tip]::after {
      content: attr(data-tip);
      position: absolute;
      top: calc(100% + 6px);
      right: 0;
      background: #020617;
      color: #f1f5f9;
      border: 1px solid rgba(148, 163, 184, 0.25);
      border-radius: 6px;
      padding: 3px 7px;
      font-size: 11px;
      font-weight: 500;
      line-height: 1.3;
      white-space: nowrap;
      pointer-events: none;
      opacity: 0;
      transform: translateY(-2px);
      transition: opacity 120ms ease, transform 120ms ease;
      z-index: 10;
    }
    .sel-icon-btn[data-tip]:hover::after,
    .sel-icon-btn[data-tip]:focus-visible::after {
      opacity: 1;
      transform: translateY(0);
    }
    .sel-card-body {
      padding: 14px 16px;
      overflow-y: auto;
      word-break: break-word;
      color: #f1f5f9;
      flex: 1;
      user-select: text;
      display: flex;
      flex-direction: column;
      gap: 10px;
      font-size: 13px;
      line-height: 1.6;
    }
    .sel-card-body::-webkit-scrollbar {
      width: 6px;
    }
    .sel-card-body::-webkit-scrollbar-thumb {
      background: rgba(148, 163, 184, 0.28);
      border-radius: 9999px;
    }
    .sel-card-body::-webkit-scrollbar-track {
      background: transparent;
    }
    .sel-card-body.is-error {
      color: #fca5a5;
    }
    .sel-turn-user {
      align-self: flex-end;
      max-width: 88%;
      background: rgba(59, 130, 246, 0.24);
      border: 1px solid rgba(96, 165, 250, 0.35);
      color: #e2e8f0;
      border-radius: 10px 10px 3px 10px;
      padding: 6px 10px;
      font-size: 12px;
      white-space: pre-wrap;
    }
    .sel-turn-model {
      border-top: 1px solid rgba(148, 163, 184, 0.14);
      padding-top: 8px;
    }
    .sel-turn-model.is-error {
      color: #fca5a5;
    }
    .sel-md p { margin: 0 0 8px 0; }
    .sel-md p:last-child { margin-bottom: 0; }
    .sel-md h1, .sel-md h2, .sel-md h3, .sel-md h4 {
      margin: 10px 0 6px 0;
      font-weight: 700;
      line-height: 1.3;
      color: #f8fafc;
    }
    .sel-md h1 { font-size: 15px; }
    .sel-md h2 { font-size: 14px; }
    .sel-md h3, .sel-md h4 { font-size: 13px; }
    .sel-md ul, .sel-md ol { margin: 4px 0 8px 18px; padding: 0; }
    .sel-md li { margin: 3px 0; }
    .sel-md strong { font-weight: 700; color: #ffffff; }
    .sel-md em { font-style: italic; }
    .sel-md a { color: #93c5fd; text-decoration: underline; }
    .sel-md a:hover { color: #bfdbfe; }
    .sel-md blockquote {
      margin: 6px 0;
      padding-left: 10px;
      border-left: 2px solid #818cf8;
      color: #cbd5e1;
    }
    .sel-md code {
      background: rgba(30, 41, 59, 0.95);
      border: 1px solid rgba(148, 163, 184, 0.25);
      border-radius: 4px;
      padding: 1px 4px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11.5px;
      color: #e2e8f0;
    }
    .sel-md pre {
      margin: 0;
      padding: 8px 10px;
      overflow-x: auto;
      background: rgba(2, 6, 23, 0.85);
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11.5px;
    }
    .sel-md pre code {
      background: transparent;
      border: 0;
      padding: 0;
    }
    .sel-md .gemini-code-block {
      margin: 6px 0;
      border: 1px solid rgba(148, 163, 184, 0.28);
      border-radius: 8px;
      overflow: hidden;
    }
    .sel-md .gemini-code-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 4px 8px;
      background: rgba(30, 41, 59, 0.95);
      border-bottom: 1px solid rgba(148, 163, 184, 0.2);
      font-size: 10.5px;
      color: #94a3b8;
    }
    .sel-md .gemini-code-copy {
      background: rgba(51, 65, 85, 0.8);
      border: 1px solid rgba(148, 163, 184, 0.25);
      color: #e2e8f0;
      border-radius: 4px;
      padding: 1px 6px;
      font-size: 10.5px;
      cursor: pointer;
    }
    .sel-md .gemini-code-copy:hover {
      background: rgba(99, 102, 241, 0.5);
      color: #fff;
    }
    .sel-md table {
      width: 100%;
      border-collapse: collapse;
      margin: 6px 0;
      font-size: 11.5px;
    }
    .sel-md th, .sel-md td {
      border: 1px solid rgba(148, 163, 184, 0.28);
      padding: 4px 6px;
      text-align: left;
    }
    .sel-md th {
      background: rgba(30, 41, 59, 0.85);
      font-weight: 600;
    }
    .sel-card-footer {
      padding: 10px 12px 12px;
      border-top: 1px solid rgba(148, 163, 184, 0.12);
      background: rgba(15, 23, 42, 0.92);
    }
    .sel-composer {
      display: flex;
      gap: 6px;
      align-items: center;
      padding: 4px 5px 4px 14px;
      border-radius: 9999px;
      background: rgba(30, 41, 59, 0.86);
      border: 1px solid rgba(148, 163, 184, 0.24);
      transition: border-color 150ms ease, box-shadow 150ms ease, background 150ms ease;
    }
    .sel-composer:focus-within {
      border-color: rgba(129, 140, 248, 0.85);
      box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.18);
      background: rgba(30, 41, 59, 0.98);
    }
    .sel-followup-input,
    .sel-ask-input {
      flex: 1;
      min-width: 0;
      background: transparent;
      color: #f8fafc;
      border: 0;
      padding: 5px 2px;
      font-size: 13px;
      outline: none;
    }
    .sel-followup-input::placeholder,
    .sel-ask-input::placeholder {
      color: #64748b;
    }
    .sel-followup-btn,
    .sel-ask-send {
      width: 28px;
      height: 28px;
      border-radius: 9999px;
      background: linear-gradient(135deg, #3b82f6, #6366f1);
      color: #fff;
      border: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      cursor: pointer;
      transition: transform 120ms ease, opacity 120ms ease;
    }
    .sel-followup-btn.is-stop {
      background: #ef4444;
    }
    .sel-followup-btn:hover,
    .sel-ask-send:hover {
      opacity: 0.94;
      transform: scale(1.04);
    }
    .sel-ask-quote {
      font-size: 12px;
      color: #cbd5e1;
      border-left: 2px solid #818cf8;
      padding-left: 10px;
      margin-bottom: 10px;
      max-height: 54px;
      overflow: hidden;
      text-overflow: ellipsis;
    }
  `;
  root.appendChild(style);
}

function syncFollowupControls(): void {
  if (!followupSendBtnEl) return;
  if (isInlineStreaming) {
    followupSendBtnEl.innerHTML = ICON_STOP;
    followupSendBtnEl.classList.add('is-stop');
    followupSendBtnEl.setAttribute('aria-label', 'Stop generating');
    followupSendBtnEl.setAttribute('title', 'Stop');
    followupSendBtnEl.setAttribute('data-testid', 'gemini-inline-stop');
  } else {
    followupSendBtnEl.innerHTML = ICON_SEND;
    followupSendBtnEl.classList.remove('is-stop');
    followupSendBtnEl.setAttribute('aria-label', 'Send follow-up');
    followupSendBtnEl.setAttribute('title', 'Send');
    followupSendBtnEl.setAttribute('data-testid', 'gemini-inline-followup-send');
  }
}

function renderInlineTurns(): void {
  if (!resultBodyEl) return;

  if (inlineTurns.length === 1 && inlineTurns[0].role === 'model') {
    const turn = inlineTurns[0];
    if (turn.isError) {
      resultBodyEl.classList.add('is-error');
      resultBodyEl.classList.remove('sel-md');
      resultBodyEl.textContent = turn.text || 'Could not get a response from Gemini.';
      return;
    }
    resultBodyEl.classList.remove('is-error');
    if (!turn.text) {
      resultBodyEl.classList.remove('sel-md');
      resultBodyEl.textContent = 'Thinking...';
      return;
    }
    resultBodyEl.classList.add('sel-md');
    resultBodyEl.innerHTML = renderMarkdownToSafeHtml(turn.text).trim();
    resultBodyEl.scrollTop = resultBodyEl.scrollHeight;
    return;
  }

  resultBodyEl.classList.remove('is-error');
  resultBodyEl.classList.remove('sel-md');
  resultBodyEl.textContent = '';

  for (const turn of inlineTurns) {
    if (turn.role === 'user') {
      const userEl = document.createElement('div');
      userEl.className = 'sel-turn-user';
      userEl.textContent = turn.text;
      resultBodyEl.appendChild(userEl);
    } else {
      const modelEl = document.createElement('div');
      modelEl.className = 'sel-turn-model sel-md';
      if (turn.isError) {
        modelEl.classList.add('is-error');
        modelEl.textContent = turn.text || 'Could not get a response from Gemini.';
      } else if (!turn.text) {
        modelEl.textContent = 'Thinking...';
      } else {
        modelEl.innerHTML = renderMarkdownToSafeHtml(turn.text).trim();
      }
      resultBodyEl.appendChild(modelEl);
    }
  }
  resultBodyEl.scrollTop = resultBodyEl.scrollHeight;
}

function submitInlineFollowup(): void {
  if (!followupInputEl) return;
  const question = followupInputEl.value.trim();
  const convId = activeInlineConversationId;
  if (!question || !convId || isInlineStreaming) return;

  followupInputEl.value = '';
  inlineTurns.push({ role: 'user', text: question });
  inlineTurns.push({ role: 'model', text: '' });
  activeInlineRunId = null;
  isInlineStreaming = true;
  syncFollowupControls();
  renderInlineTurns();

  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    void chrome.runtime
      .sendMessage({
        type: 'INLINE_FOLLOWUP',
        conversationId: convId,
        question,
      })
      .then((res: { ok?: boolean; inlineRunId?: string } | undefined) => {
        if (!res?.ok || !res.inlineRunId) {
          const last = inlineTurns[inlineTurns.length - 1];
          if (last?.role === 'model') {
            last.isError = true;
            last.text = 'Could not send follow-up. Refresh the tab or try again.';
          }
          isInlineStreaming = false;
          syncFollowupControls();
          renderInlineTurns();
          return;
        }
        activeInlineRunId = res.inlineRunId;
        const last = inlineTurns[inlineTurns.length - 1];
        if (last?.role === 'model') {
          last.runId = res.inlineRunId;
        }
      })
      .catch(() => {
        const last = inlineTurns[inlineTurns.length - 1];
        if (last?.role === 'model') {
          last.isError = true;
          last.text = 'Extension updated - refresh this tab to reconnect.';
        }
        isInlineStreaming = false;
        syncFollowupControls();
        renderInlineTurns();
        showToast('Extension updated - refresh this tab to reconnect');
      });
  }
}

function makeHeaderDraggable(header: HTMLElement, card: HTMLElement): void {
  header.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if ((e.target as Element | null)?.closest('button')) return;
    const rect = card.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const origLeft = rect.left;
    const origTop = rect.top;

    card.classList.add('is-dragging');
    card.style.right = 'auto';
    card.style.bottom = 'auto';
    card.style.left = `${Math.round(origLeft)}px`;
    card.style.top = `${Math.round(origTop)}px`;

    const onMove = (moveEvent: PointerEvent) => {
      const margin = 8;
      const vw = window.innerWidth || 1024;
      const vh = window.innerHeight || 768;
      const width = card.offsetWidth || rect.width || 380;
      const height = card.offsetHeight || rect.height || 240;
      const nextLeft = Math.max(margin, Math.min(vw - width - margin, origLeft + (moveEvent.clientX - startX)));
      const nextTop = Math.max(margin, Math.min(vh - Math.min(height, vh - margin * 2) - margin, origTop + (moveEvent.clientY - startY)));
      card.style.left = `${Math.round(nextLeft)}px`;
      card.style.top = `${Math.round(nextTop)}px`;
    };

    const onUp = () => {
      card.classList.remove('is-dragging');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  });
}

function ensureResultCard(): void {
  ensureInlineStyles();
  const root = ensureOverlayRoot();
  if (resultCardEl && resultCardEl.isConnected) return;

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

  const expandBtn = document.createElement('button');
  expandBtn.type = 'button';
  expandBtn.className = 'sel-icon-btn';
  expandBtn.setAttribute('data-testid', 'gemini-selection-expand');
  expandBtn.setAttribute('aria-label', 'Expand');
  expandBtn.setAttribute('data-tip', 'Expand');
  expandBtn.setAttribute('title', 'Expand');
  expandBtn.innerHTML = ICON_EXPAND;
  expandBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    isCardExpanded = !isCardExpanded;
    card.classList.toggle('is-expanded', isCardExpanded);
    const label = isCardExpanded ? 'Compact' : 'Expand';
    expandBtn.innerHTML = isCardExpanded ? ICON_COMPACT : ICON_EXPAND;
    expandBtn.setAttribute('aria-label', label);
    expandBtn.setAttribute('data-tip', label);
    expandBtn.setAttribute('title', label);
    if (card.style.left || card.style.top) {
      const margin = 8;
      const vw = window.innerWidth || 1024;
      const vh = window.innerHeight || 768;
      const rect = card.getBoundingClientRect();
      const width = card.offsetWidth || rect.width || 420;
      const height = card.offsetHeight || rect.height || 300;
      const curLeft = Number.parseFloat(card.style.left) || rect.left;
      const curTop = Number.parseFloat(card.style.top) || rect.top;
      card.style.left = `${Math.round(Math.max(margin, Math.min(vw - width - margin, curLeft)))}px`;
      card.style.top = `${Math.round(Math.max(margin, Math.min(vh - Math.min(height, vh - margin * 2) - margin, curTop)))}px`;
    }
  });

  const popoutBtn = document.createElement('button');
  popoutBtn.type = 'button';
  popoutBtn.className = 'sel-icon-btn';
  popoutBtn.setAttribute('data-testid', 'gemini-selection-popout');
  popoutBtn.setAttribute('aria-label', 'Pop out to window');
  popoutBtn.setAttribute('data-tip', 'Pop out');
  popoutBtn.setAttribute('title', 'Pop out to window');
  popoutBtn.innerHTML = ICON_POPOUT;
  popoutBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const targetConvId = activeInlineConversationId || undefined;
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      void chrome.runtime
        .sendMessage({
          type: 'OPEN_DETACHED_POPUP',
          conversationId: targetConvId,
        })
        .then((res: { ok?: boolean } | undefined) => {
          if (res?.ok) {
            hideResultCard({ abort: false });
          } else {
            showToast('Could not open popup window - refresh this tab and try again');
          }
        })
        .catch(() => {
          showToast('Could not open popup window - refresh this tab and try again');
        });
    }
  });

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'sel-icon-btn';
  copyBtn.setAttribute('data-testid', 'gemini-selection-copy');
  copyBtn.setAttribute('aria-label', 'Copy response');
  copyBtn.setAttribute('data-tip', 'Copy');
  copyBtn.setAttribute('title', 'Copy response');
  copyBtn.innerHTML = ICON_COPY;
  copyBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!activeInlineText) return;
    void copyTextSafely(activeInlineText).then((ok) => {
      if (!ok) return;
      copyBtn.innerHTML = ICON_CHECK;
      copyBtn.classList.add('is-copied');
      copyBtn.setAttribute('data-tip', 'Copied');
      setTimeout(() => {
        copyBtn.innerHTML = ICON_COPY;
        copyBtn.classList.remove('is-copied');
        copyBtn.setAttribute('data-tip', 'Copy');
      }, 1400);
    });
  });

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'sel-icon-btn';
  closeBtn.setAttribute('data-testid', 'gemini-selection-close');
  closeBtn.setAttribute('aria-label', 'Close');
  closeBtn.setAttribute('data-tip', 'Close');
  closeBtn.setAttribute('title', 'Close (Esc)');
  closeBtn.innerHTML = ICON_CLOSE;
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    hideResultCard({ abort: true });
  });

  actions.appendChild(expandBtn);
  actions.appendChild(popoutBtn);
  actions.appendChild(copyBtn);
  actions.appendChild(closeBtn);
  header.appendChild(actions);

  const body = document.createElement('div');
  body.className = 'sel-card-body';
  body.setAttribute('data-testid', 'gemini-selection-result-body');
  body.addEventListener('click', (e) => {
    const btn = (e.target as Element | null)?.closest('.gemini-code-copy') as HTMLButtonElement | null;
    if (!btn) return;
    e.stopPropagation();
    const encoded = btn.dataset.codeCopy || '';
    let decoded = encoded;
    try {
      decoded = decodeURIComponent(encoded);
    } catch {
      // keep raw
    }
    void copyTextSafely(decoded).then((ok) => {
      if (!ok) return;
      btn.textContent = 'Copied';
      setTimeout(() => {
        btn.textContent = 'Copy';
      }, 1400);
    });
  });

  const footer = document.createElement('div');
  footer.className = 'sel-card-footer';

  const row = document.createElement('div');
  row.className = 'sel-composer';

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'sel-followup-input';
  input.setAttribute('data-testid', 'gemini-inline-followup-input');
  input.placeholder = 'Ask a follow-up...';
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      submitInlineFollowup();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      hideResultCard({ abort: true });
    }
  });
  input.addEventListener('keyup', (e) => {
    e.stopPropagation();
  });
  input.addEventListener('keypress', (e) => {
    e.stopPropagation();
  });

  const sendBtn = document.createElement('button');
  sendBtn.type = 'button';
  sendBtn.className = 'sel-followup-btn';
  sendBtn.setAttribute('data-testid', 'gemini-inline-followup-send');
  sendBtn.setAttribute('aria-label', 'Send follow-up');
  sendBtn.setAttribute('title', 'Send');
  sendBtn.innerHTML = ICON_SEND;
  sendBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isInlineStreaming) {
      abortActiveInlineRun();
      return;
    }
    submitInlineFollowup();
  });

  row.appendChild(input);
  row.appendChild(sendBtn);
  footer.appendChild(row);

  card.appendChild(header);
  card.appendChild(body);
  card.appendChild(footer);
  root.appendChild(card);

  makeHeaderDraggable(header, card);

  resultCardEl = card;
  resultTitleEl = titleSpan;
  resultBodyEl = body;
  followupInputEl = input;
  followupSendBtnEl = sendBtn;
}

function setResultCardTitle(title: string): void {
  if (!resultTitleEl) return;
  resultTitleEl.textContent = '';
  const spark = document.createElement('span');
  spark.className = 'sel-spark';
  spark.textContent = '✦';
  resultTitleEl.appendChild(spark);
  resultTitleEl.appendChild(document.createTextNode(title));
}

function showResultCard(title: string, runId: string, conversationId?: string): void {
  ensureResultCard();
  if (!resultCardEl) return;

  activeInlineRunId = runId;
  activeInlineConversationId = conversationId ?? null;
  activeInlineText = '';
  inlineTurns = [{ role: 'model', text: '', runId }];
  isInlineStreaming = true;
  setResultCardTitle(title);
  syncFollowupControls();
  renderInlineTurns();
  resultCardEl.style.display = 'flex';
}

export function showQuickCardConversation(payload: QuickCardConversationPayload): void {
  hideAskBox();
  ensureResultCard();
  if (!resultCardEl) return;

  activeInlineConversationId = payload.conversationId;
  activeInlineRunId = payload.activeRunId ?? null;
  isInlineStreaming = Boolean(payload.activeRunId);
  inlineTurns = payload.messages.map((m) => ({
    role: m.role,
    text: m.error && !m.text ? m.error : m.text,
    isError: Boolean(m.error && !m.text),
  }));
  if (inlineTurns.length === 0) {
    inlineTurns = [{ role: 'model', text: 'No messages yet.' }];
  }
  const lastModel = [...inlineTurns].reverse().find((t) => t.role === 'model' && !t.isError);
  activeInlineText = lastModel?.text || '';

  setResultCardTitle(payload.title || 'Gemini');
  syncFollowupControls();
  renderInlineTurns();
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
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.setAttribute('data-tip', 'Close');
    closeBtn.setAttribute('title', 'Close (Esc)');
    closeBtn.innerHTML = ICON_CLOSE;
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
    row.className = 'sel-composer';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'sel-ask-input';
    input.setAttribute('data-testid', 'gemini-selection-ask-input');
    input.placeholder = placeholder;

    const sendBtn = document.createElement('button');
    sendBtn.type = 'button';
    sendBtn.className = 'sel-ask-send';
    sendBtn.setAttribute('data-testid', 'gemini-selection-ask-send');
    sendBtn.setAttribute('aria-label', 'Send question');
    sendBtn.setAttribute('title', 'Send');
    sendBtn.innerHTML = ICON_SEND;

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
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        submitQuestion();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        hideAskBox();
      }
    });
    input.addEventListener('keyup', (e) => {
      e.stopPropagation();
    });
    input.addEventListener('keypress', (e) => {
      e.stopPropagation();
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

  let targetTurn = [...inlineTurns]
    .reverse()
    .find((t) => t.role === 'model' && t.runId === payload.runId);
  if (!targetTurn) {
    targetTurn = [...inlineTurns].reverse().find((t) => t.role === 'model');
  }
  if (!targetTurn) {
    targetTurn = { role: 'model', text: '', runId: payload.runId };
    inlineTurns.push(targetTurn);
  }
  targetTurn.runId = payload.runId;

  if (payload.status === 'error') {
    targetTurn.isError = true;
    targetTurn.text = payload.error || 'Could not get a response from Gemini.';
    isInlineStreaming = false;
  } else {
    targetTurn.isError = false;
    targetTurn.text = payload.text || '';
    activeInlineText = targetTurn.text;
    isInlineStreaming = payload.status === 'streaming';
  }

  syncFollowupControls();
  renderInlineTurns();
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
  followupInputEl = null;
  followupSendBtnEl = null;
  activeInlineRunId = null;
  activeInlineConversationId = null;
  activeInlineText = '';
  inlineTurns = [];
  isInlineStreaming = false;
  isCardExpanded = false;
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
      hideAskBox();
      if (resultCardEl && resultCardEl.style.display === 'flex') {
        hideResultCard({ abort: true });
      }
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
