import type { Rect } from '../shared/types';
import { OVERLAY_ROOT_ID } from './dom-snapshot';

let hostEl: HTMLElement | null = null;
let shadowRoot: ShadowRoot | null = null;
let glowEl: HTMLElement | null = null;
let pillEl: HTMLElement | null = null;
let pillTextEl: HTMLElement | null = null;
let highlightLayerEl: HTMLElement | null = null;
let somLayerEl: HTMLElement | null = null;
let recordPillEl: HTMLElement | null = null;

function ensureOverlay(): ShadowRoot {
  if (shadowRoot && hostEl?.isConnected) {
    return shadowRoot;
  }

  const existing = document.getElementById(OVERLAY_ROOT_ID);
  if (existing && existing.shadowRoot) {
    hostEl = existing;
    shadowRoot = existing.shadowRoot;
    return shadowRoot;
  }

  hostEl = document.createElement('div');
  hostEl.id = OVERLAY_ROOT_ID;
  hostEl.style.cssText =
    'position:fixed;inset:0;z-index:2147483647;pointer-events:none;margin:0;padding:0;border:0;';

  shadowRoot = hostEl.attachShadow({ mode: 'open' });
  shadowRoot.innerHTML = `
    <style>
      * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
      @keyframes geminiPulse {
        0%, 100% { box-shadow: inset 0 0 0 3px rgba(26, 115, 232, 0.72), inset 0 0 24px rgba(108, 92, 231, 0.35); }
        50% { box-shadow: inset 0 0 0 3px rgba(168, 85, 247, 0.85), inset 0 0 32px rgba(26, 115, 232, 0.45); }
      }
      @keyframes geminiRipple {
        0% { transform: scale(0.96); opacity: 0.95; }
        100% { transform: scale(1.03); opacity: 0; }
      }
      .glow {
        position: fixed;
        inset: 0;
        pointer-events: none;
        display: none;
        animation: geminiPulse 2.2s ease-in-out infinite;
      }
      .glow.active { display: block; }
      .pill {
        position: fixed;
        bottom: 18px;
        left: 50%;
        transform: translateX(-50%);
        display: none;
        align-items: center;
        gap: 10px;
        background: rgba(17, 24, 39, 0.94);
        color: #f8fafc;
        border: 1px solid rgba(129, 140, 248, 0.45);
        border-radius: 9999px;
        padding: 7px 10px 7px 14px;
        font-size: 12.5px;
        font-weight: 500;
        box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35);
        pointer-events: auto;
        backdrop-filter: blur(8px);
      }
      .pill.active { display: inline-flex; }
      .sparkle { color: #8ab4f8; font-size: 14px; }
      .stop-btn {
        background: #ef4444;
        color: #fff;
        border: 0;
        border-radius: 9999px;
        padding: 4px 10px;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
      }
      .stop-btn:hover { background: #dc2626; }
      .highlight-box {
        position: fixed;
        border: 2px solid #4f46e5;
        background: rgba(79, 70, 229, 0.14);
        border-radius: 6px;
        box-shadow: 0 0 0 4px rgba(59, 130, 246, 0.2);
        pointer-events: none;
        transition: opacity 220ms ease;
      }
      .highlight-label {
        position: absolute;
        top: -22px;
        left: 0;
        background: #1e1b4b;
        color: #fff;
        font-size: 11px;
        font-weight: 600;
        padding: 2px 6px;
        border-radius: 4px;
        white-space: nowrap;
      }
      .som-badge {
        position: fixed;
        background: #1d4ed8;
        color: #ffffff;
        border: 1px solid #ffffff;
        border-radius: 4px;
        font-size: 10px;
        font-weight: 700;
        line-height: 1;
        padding: 2px 4px;
        box-shadow: 0 2px 4px rgba(0,0,0,0.4);
        pointer-events: none;
      }
      .record-pill {
        position: fixed;
        top: 14px;
        right: 14px;
        display: none;
        align-items: center;
        gap: 8px;
        background: rgba(127, 29, 29, 0.94);
        color: #fff;
        border: 1px solid rgba(248, 113, 113, 0.6);
        border-radius: 9999px;
        padding: 6px 12px;
        font-size: 12px;
        font-weight: 600;
        pointer-events: auto;
        box-shadow: 0 8px 20px rgba(0,0,0,0.3);
      }
      .record-pill.active { display: inline-flex; }
      .record-dot { width: 8px; height: 8px; border-radius: 9999px; background: #f87171; }
      .snip-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.35);
        cursor: crosshair;
        pointer-events: auto;
      }
      .snip-hint {
        position: fixed;
        top: 16px;
        left: 50%;
        transform: translateX(-50%);
        background: rgba(15, 23, 42, 0.92);
        color: #f8fafc;
        padding: 7px 14px;
        border-radius: 9999px;
        font-size: 12.5px;
        pointer-events: none;
      }
      .snip-box {
        position: fixed;
        border: 2px solid #60a5fa;
        background: rgba(96, 165, 250, 0.18);
        pointer-events: none;
      }
    </style>
    <div class="glow" id="gemini-glow"></div>
    <div class="pill" id="gemini-pill">
      <span class="sparkle">&#10022;</span>
      <span id="gemini-pill-text">Gemini is working...</span>
      <button type="button" class="stop-btn" id="gemini-stop-btn">Stop</button>
    </div>
    <div class="record-pill" id="gemini-record-pill">
      <span class="record-dot"></span>
      <span id="gemini-record-text">Recording workflow (0 steps)</span>
      <button type="button" class="stop-btn" id="gemini-record-stop-btn">Stop</button>
    </div>
    <div id="gemini-highlight-layer"></div>
    <div id="gemini-som-layer"></div>
  `;

  (document.documentElement || document.body).appendChild(hostEl);
  glowEl = shadowRoot.getElementById('gemini-glow');
  pillEl = shadowRoot.getElementById('gemini-pill');
  pillTextEl = shadowRoot.getElementById('gemini-pill-text');
  highlightLayerEl = shadowRoot.getElementById('gemini-highlight-layer');
  somLayerEl = shadowRoot.getElementById('gemini-som-layer');
  recordPillEl = shadowRoot.getElementById('gemini-record-pill');

  shadowRoot.getElementById('gemini-stop-btn')?.addEventListener('click', () => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage({ type: 'ABORT_RUN_FROM_PAGE' }).catch(() => {});
    }
  });

  return shadowRoot;
}

export function ensureOverlayRoot(): ShadowRoot {
  return ensureOverlay();
}

export function setAgentActiveOverlay(active: boolean, statusText?: string): void {
  if (typeof document === 'undefined') return;
  if (!active && !shadowRoot) return;
  ensureOverlay();

  if (glowEl) {
    glowEl.classList.toggle('active', active);
  }
  if (pillEl) {
    pillEl.classList.toggle('active', active);
  }
  if (pillTextEl && statusText) {
    pillTextEl.textContent = statusText;
  }
}

export function highlightTargetRect(rect: Rect, label?: string): void {
  if (typeof document === 'undefined') return;
  if (rect.width <= 0 && rect.height <= 0) return;
  ensureOverlay();
  if (!highlightLayerEl) return;

  const box = document.createElement('div');
  box.className = 'highlight-box';
  box.style.left = `${Math.max(0, rect.x - 3)}px`;
  box.style.top = `${Math.max(0, rect.y - 3)}px`;
  box.style.width = `${rect.width + 6}px`;
  box.style.height = `${rect.height + 6}px`;

  if (label) {
    const tag = document.createElement('div');
    tag.className = 'highlight-label';
    tag.textContent = label.slice(0, 48);
    box.appendChild(tag);
  }

  highlightLayerEl.appendChild(box);
  setTimeout(() => {
    box.style.opacity = '0';
    setTimeout(() => box.remove(), 250);
  }, 850);
}

export function setSetOfMarkBadges(
  visible: boolean,
  items: Array<{ ref: string; rect: Rect }> = []
): void {
  if (typeof document === 'undefined') return;
  if (!visible && !somLayerEl) return;
  ensureOverlay();
  if (!somLayerEl) return;

  somLayerEl.innerHTML = '';
  if (!visible) return;

  const vw = window.innerWidth;
  const vh = window.innerHeight;

  for (const item of items) {
    if (
      item.rect.width <= 0 ||
      item.rect.height <= 0 ||
      item.rect.x > vw ||
      item.rect.y > vh ||
      item.rect.x + item.rect.width < 0 ||
      item.rect.y + item.rect.height < 0
    ) {
      continue;
    }
    const badge = document.createElement('div');
    badge.className = 'som-badge';
    badge.textContent = item.ref;
    badge.style.left = `${Math.max(2, Math.min(vw - 28, item.rect.x))}px`;
    badge.style.top = `${Math.max(2, Math.min(vh - 18, item.rect.y - 2))}px`;
    somLayerEl.appendChild(badge);
  }
}

export function setRecordingOverlay(
  active: boolean,
  stepCount = 0,
  onStop?: () => void
): void {
  if (typeof document === 'undefined') return;
  if (!active && !recordPillEl) return;
  const root = ensureOverlay();
  if (!recordPillEl) return;

  recordPillEl.classList.toggle('active', active);
  const textEl = root.getElementById('gemini-record-text');
  if (textEl) {
    textEl.textContent = `Recording workflow (${stepCount} step${stepCount === 1 ? '' : 's'})`;
  }

  const stopBtn = root.getElementById('gemini-record-stop-btn');
  if (stopBtn && onStop) {
    stopBtn.onclick = () => onStop();
  }
}

export function startRegionSelection(): Promise<{
  x: number;
  y: number;
  width: number;
  height: number;
  devicePixelRatio: number;
} | null> {
  const root = ensureOverlay();

  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'snip-backdrop';

    const hint = document.createElement('div');
    hint.className = 'snip-hint';
    hint.textContent = 'Drag to select an area for Gemini (Esc to cancel)';

    const box = document.createElement('div');
    box.className = 'snip-box';
    box.style.display = 'none';

    backdrop.appendChild(hint);
    backdrop.appendChild(box);
    root.appendChild(backdrop);

    let startX = 0;
    let startY = 0;
    let dragging = false;

    const cleanup = () => {
      window.removeEventListener('keydown', onKeyDown, true);
      backdrop.remove();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cleanup();
        resolve(null);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);

    backdrop.addEventListener('mousedown', (e) => {
      e.preventDefault();
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      box.style.display = 'block';
      box.style.left = `${startX}px`;
      box.style.top = `${startY}px`;
      box.style.width = '0px';
      box.style.height = '0px';
    });

    backdrop.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const x = Math.min(startX, e.clientX);
      const y = Math.min(startY, e.clientY);
      const width = Math.abs(e.clientX - startX);
      const height = Math.abs(e.clientY - startY);
      box.style.left = `${x}px`;
      box.style.top = `${y}px`;
      box.style.width = `${width}px`;
      box.style.height = `${height}px`;
    });

    backdrop.addEventListener('mouseup', (e) => {
      if (!dragging) return;
      dragging = false;
      const x = Math.min(startX, e.clientX);
      const y = Math.min(startY, e.clientY);
      const width = Math.abs(e.clientX - startX);
      const height = Math.abs(e.clientY - startY);
      cleanup();
      if (width < 8 || height < 8) {
        resolve(null);
        return;
      }
      resolve({
        x,
        y,
        width,
        height,
        devicePixelRatio: window.devicePixelRatio || 1,
      });
    });
  });
}
