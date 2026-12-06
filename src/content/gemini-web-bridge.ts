import type { GeminiWebRequest } from '../shared/types';

declare global {
  interface Window {
    __GEMINI_WEB_BRIDGE_LOADED__?: boolean;
  }
}

const COMPOSER_SELECTORS = [
  'rich-textarea [contenteditable="true"]',
  '.ql-editor[contenteditable="true"]',
  'div[contenteditable="true"][role="textbox"]',
  'div[contenteditable="true"][aria-label*="prompt" i]',
  'div[contenteditable="true"][aria-label*="Enter" i]',
  'div[contenteditable="true"]',
  'textarea[aria-label*="prompt" i]',
  'textarea',
];

const SEND_BUTTON_SELECTORS = [
  'button.send-button:not([disabled])',
  'button[aria-label*="Send" i]:not([disabled])',
  'button[mattooltip*="Send" i]:not([disabled])',
  '[data-testid="send-button"]:not([disabled])',
  '[data-test-id="send-button"]:not([disabled])',
  'button[type="submit"]:not([disabled])',
];

const STOP_BUTTON_SELECTORS = [
  'button[aria-label*="Stop" i]',
  'button[mattooltip*="Stop" i]',
  '[data-testid="stop-button"]',
  '[data-test-id="stop-button"]',
  '[aria-busy="true"]',
  '.response-streaming',
];

const RESPONSE_SELECTORS = [
  'model-response',
  '[data-testid="model-response"]',
  '[data-response-id]',
  'message-content',
  '.model-response-text',
];

let activeObserver: MutationObserver | null = null;
let activeTimer: ReturnType<typeof setInterval> | null = null;
let activeRequestId: string | null = null;

function isElementDisplayed(el: Element): boolean {
  if (el instanceof HTMLElement && el.hidden) return false;
  if (typeof getComputedStyle === 'function') {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
  }
  return true;
}

function findComposer(): HTMLElement | null {
  for (const selector of COMPOSER_SELECTORS) {
    const el = document.querySelector(selector);
    if (el instanceof HTMLElement && isElementDisplayed(el)) {
      return el;
    }
  }
  return null;
}

function findEnabledSendButton(): HTMLElement | null {
  for (const selector of SEND_BUTTON_SELECTORS) {
    const el = document.querySelector(selector);
    if (el instanceof HTMLElement && isElementDisplayed(el) && el.getAttribute('aria-disabled') !== 'true') {
      return el;
    }
  }
  return null;
}

function findStopButton(): HTMLElement | null {
  for (const selector of STOP_BUTTON_SELECTORS) {
    const el = document.querySelector(selector);
    if (el instanceof HTMLElement && isElementDisplayed(el)) {
      return el;
    }
  }
  return null;
}

function findResponseElements(): Element[] {
  for (const selector of RESPONSE_SELECTORS) {
    const found = Array.from(document.querySelectorAll(selector));
    if (found.length > 0) return found;
  }
  return [];
}

function checkSignedIn(): { signedIn: boolean; ready: boolean; reason?: string; url: string } {
  const href = location.href;
  if (location.hostname.includes('accounts.google.com')) {
    return { signedIn: false, ready: false, reason: 'accounts_login_redirect', url: href };
  }

  const composer = findComposer();
  if (composer) {
    return { signedIn: true, ready: true, url: href };
  }

  const signInLink = Array.from(document.querySelectorAll('a, button')).find((el) =>
    /^(sign in|log in)$/i.test((el.textContent || '').trim())
  );
  if (signInLink) {
    return { signedIn: false, ready: false, reason: 'signin_button_present', url: href };
  }

  return { signedIn: false, ready: false, reason: 'composer_not_found', url: href };
}

function domToMarkdownText(root: Element): string {
  const parts: string[] = [];

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.nodeValue || '');
      return;
    }
    if (!(node instanceof Element)) return;

    const tag = node.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'button') return;

    if (tag === 'pre') {
      const codeEl = node.querySelector('code');
      const rawCode = (codeEl ? codeEl.textContent : node.textContent) || '';
      const langClass = codeEl?.className.match(/language-([\w-]+)/)?.[1] || '';
      parts.push(`\n\`\`\`${langClass}\n${rawCode.replace(/\n+$/, '')}\n\`\`\`\n`);
      return;
    }

    if (tag === 'code-block' || node.classList.contains('code-block')) {
      const codeEl = node.querySelector('pre code, code');
      if (codeEl) {
        const lang =
          codeEl.className.match(/language-([\w-]+)/)?.[1] ||
          node.querySelector('.code-block-decoration span')?.textContent?.trim().toLowerCase() ||
          '';
        parts.push(`\n\`\`\`${lang}\n${(codeEl.textContent || '').replace(/\n+$/, '')}\n\`\`\`\n`);
        return;
      }
    }

    if (tag === 'br') {
      parts.push('\n');
      return;
    }

    const isBlock = ['p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'blockquote', 'tr'].includes(tag);
    if (tag === 'li') parts.push('- ');
    for (const child of Array.from(node.childNodes)) {
      walk(child);
    }
    if (isBlock) parts.push('\n');
  };

  walk(root);
  return parts.join('').replace(/\n{3,}/g, '\n\n').trim();
}

function setComposerText(composer: HTMLElement, text: string): void {
  composer.focus();

  if (composer instanceof HTMLTextAreaElement || composer instanceof HTMLInputElement) {
    const proto =
      composer instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(composer, text);
    else composer.value = text;
    composer.dispatchEvent(new Event('input', { bubbles: true }));
    composer.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }

  composer.classList.remove('ql-blank');
  composer.textContent = text;
  composer.dispatchEvent(
    new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text })
  );
  composer.dispatchEvent(new Event('change', { bubbles: true }));
}

function base64ToFile(base64: string, mimeType: string, name: string): File {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], name || 'screenshot.jpg', { type: mimeType || 'image/jpeg' });
}

async function attachImagesToComposer(
  composer: HTMLElement,
  images: Array<{ mimeType: string; data: string; name: string }>
): Promise<void> {
  if (!images.length) return;
  const dt = new DataTransfer();
  for (const img of images) {
    dt.items.add(base64ToFile(img.data, img.mimeType, img.name));
  }

  const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (fileInput) {
    try {
      Object.defineProperty(fileInput, 'files', { value: dt.files, configurable: true });
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 300));
      return;
    } catch {
      // Fall back to paste event
    }
  }

  try {
    const pasteEvent = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: dt,
    });
    composer.dispatchEvent(pasteEvent);
    await new Promise((r) => setTimeout(r, 300));
  } catch {
    // Ignore if synthetic ClipboardEvent is blocked
  }
}

function stopActiveObserver(): void {
  if (activeObserver) {
    activeObserver.disconnect();
    activeObserver = null;
  }
  if (activeTimer) {
    clearInterval(activeTimer);
    activeTimer = null;
  }
  activeRequestId = null;
}

function notifyBackground(payload: Record<string, unknown>): void {
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    chrome.runtime.sendMessage(payload).catch(() => {});
  }
}

async function handleSendPrompt(req: Extract<GeminiWebRequest, { type: 'GEMINI_WEB_SEND' }>): Promise<void> {
  stopActiveObserver();

  const auth = checkSignedIn();
  if (!auth.signedIn || !auth.ready) {
    notifyBackground({
      type: 'GEMINI_WEB_ERROR',
      requestId: req.requestId,
      error: 'Please sign in to Gemini at gemini.google.com first.',
      needsSignIn: true,
    });
    return;
  }

  const composer = findComposer();
  if (!composer) {
    notifyBackground({
      type: 'GEMINI_WEB_ERROR',
      requestId: req.requestId,
      error: 'Could not locate the Gemini message input box.',
    });
    return;
  }

  const baselineCount = findResponseElements().length;
  const baselineLastText =
    baselineCount > 0 ? domToMarkdownText(findResponseElements()[baselineCount - 1]) : '';

  if (req.images && req.images.length > 0) {
    await attachImagesToComposer(composer, req.images);
  }

  setComposerText(composer, req.prompt);

  // Wait briefly for framework reactivity to enable Send button
  let sendBtn = findEnabledSendButton();
  for (let i = 0; i < 8 && !sendBtn; i++) {
    await new Promise((r) => setTimeout(r, 60));
    sendBtn = findEnabledSendButton();
  }

  if (sendBtn) {
    sendBtn.click();
  } else {
    composer.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true })
    );
  }

  activeRequestId = req.requestId;
  const stabilityMs = req.stabilityMs ?? 900;
  const startedAt = Date.now();
  let lastText = '';
  let lastChangedAt = Date.now();
  let sawNewResponse = false;

  const inspect = () => {
    if (activeRequestId !== req.requestId) return;

    const nodes = findResponseElements();
    if (nodes.length === 0) return;

    const latestNode = nodes[nodes.length - 1];
    const currentText = domToMarkdownText(latestNode);

    if (nodes.length > baselineCount || (currentText && currentText !== baselineLastText)) {
      sawNewResponse = true;
    }

    if (!sawNewResponse) return;

    if (currentText !== lastText) {
      const delta = currentText.startsWith(lastText)
        ? currentText.slice(lastText.length)
        : currentText;
      lastText = currentText;
      lastChangedAt = Date.now();
      if (delta) {
        notifyBackground({
          type: 'GEMINI_WEB_DELTA',
          requestId: req.requestId,
          delta,
          fullText: currentText,
        });
      }
    }

    const generating = Boolean(findStopButton());
    const stableFor = Date.now() - lastChangedAt;

    if (lastText.trim().length > 0 && !generating && stableFor >= stabilityMs) {
      const finalText = lastText;
      stopActiveObserver();
      notifyBackground({
        type: 'GEMINI_WEB_DONE',
        requestId: req.requestId,
        fullText: finalText,
      });
      return;
    }

    if (Date.now() - startedAt > 120_000) {
      const finalText = lastText;
      stopActiveObserver();
      if (finalText.trim()) {
        notifyBackground({ type: 'GEMINI_WEB_DONE', requestId: req.requestId, fullText: finalText });
      } else {
        notifyBackground({
          type: 'GEMINI_WEB_ERROR',
          requestId: req.requestId,
          error: 'Timed out waiting for a response from gemini.google.com.',
        });
      }
    }
  };

  activeObserver = new MutationObserver(() => inspect());
  activeObserver.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  activeTimer = setInterval(inspect, 150);
}

function handleAbort(): void {
  const stopBtn = findStopButton();
  if (stopBtn && stopBtn.tagName.toLowerCase() === 'button') {
    stopBtn.click();
  }
  stopActiveObserver();
}

function handleNewChat(): { reset: boolean } {
  stopActiveObserver();
  const newChatBtn = document.querySelector<HTMLElement>(
    'button[aria-label*="New chat" i], a[aria-label*="New chat" i], a[href="/app"], [data-testid="new-chat-button"]'
  );
  if (newChatBtn) {
    newChatBtn.click();
    return { reset: true };
  }
  return { reset: false };
}

if (!window.__GEMINI_WEB_BRIDGE_LOADED__) {
  window.__GEMINI_WEB_BRIDGE_LOADED__ = true;

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || typeof message !== 'object' || !('type' in message)) {
        return false;
      }
      const req = message as GeminiWebRequest;

      switch (req.type) {
        case 'GEMINI_WEB_CHECK':
          sendResponse({ ok: true, data: checkSignedIn() });
          return false;

        case 'GEMINI_WEB_SEND':
          sendResponse({ ok: true, data: { accepted: true } });
          void handleSendPrompt(req);
          return false;

        case 'GEMINI_WEB_ABORT':
          handleAbort();
          sendResponse({ ok: true });
          return false;

        case 'GEMINI_WEB_NEW_CHAT':
          sendResponse({ ok: true, data: handleNewChat() });
          return false;

        default:
          return false;
      }
    });
  }
}
