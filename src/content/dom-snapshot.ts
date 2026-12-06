import type { HazardReport, PageSnapshot, SnapshotElement } from '../shared/types';

export const OVERLAY_ROOT_ID = 'gemini-chrome-overlay-root';

const refMap = new Map<string, Element>();

const INTERACTIVE_TAGS = new Set(['a', 'button', 'input', 'textarea', 'select', 'summary', 'details']);
const INTERACTIVE_ROLES = new Set([
  'button',
  'link',
  'textbox',
  'checkbox',
  'radio',
  'combobox',
  'tab',
  'menuitem',
  'switch',
  'slider',
  'option',
  'searchbox',
  'spinbutton',
]);

const SKIP_TEXT_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG']);

export function clearRefMap(): void {
  refMap.clear();
}

export function getElementByRef(ref: string): Element | null {
  const el = refMap.get(ref);
  if (!el || !el.isConnected) return null;
  return el;
}

function isInsideOverlay(el: Element): boolean {
  return Boolean(el.closest(`#${OVERLAY_ROOT_ID}`));
}

export function isElementVisible(el: Element): boolean {
  if (isInsideOverlay(el)) return false;
  if (el instanceof HTMLElement && el.hidden) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;

  if (typeof getComputedStyle === 'function') {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
  }

  // In JSDOM getBoundingClientRect returns 0x0 for everything; only enforce non-zero size when layout exists.
  const rect = el.getBoundingClientRect();
  const hasRealLayout = typeof document !== 'undefined' && document.documentElement?.getBoundingClientRect().width > 0;
  if (hasRealLayout && rect.width === 0 && rect.height === 0 && el.getClientRects().length === 0) {
    return false;
  }

  return true;
}

function getElementRole(el: Element): string {
  const explicit = el.getAttribute('role');
  if (explicit) return explicit.toLowerCase();

  const tag = el.tagName.toLowerCase();
  if (tag === 'a' && el.hasAttribute('href')) return 'link';
  if (tag === 'button') return 'button';
  if (tag === 'select') return 'combobox';
  if (tag === 'textarea') return 'textbox';
  if (tag === 'summary') return 'button';
  if (tag === 'input') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    if (type === 'checkbox') return 'checkbox';
    if (type === 'radio') return 'radio';
    if (type === 'submit' || type === 'button' || type === 'reset') return 'button';
    return `input[${type}]`;
  }
  return tag;
}

function escapeCssAttrValue(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/([^\w-])/g, '\\$1');
}

export function computeAccessibleLabel(el: Element, doc: Document): string {
  const ariaLabel = el.getAttribute('aria-label')?.trim();
  if (ariaLabel) return ariaLabel.slice(0, 120);

  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const text = labelledBy
      .split(/\s+/)
      .map((id) => doc.getElementById(id)?.textContent?.trim() || '')
      .filter(Boolean)
      .join(' ')
      .trim();
    if (text) return text.slice(0, 120);
  }

  const id = el.getAttribute('id');
  if (id) {
    try {
      const labelEl = doc.querySelector(`label[for="${escapeCssAttrValue(id)}"]`);
      const labelText = labelEl?.textContent?.trim();
      if (labelText) return labelText.slice(0, 120);
    } catch {
      // ignore invalid selector edge cases
    }
  }

  const parentLabel = el.closest('label');
  if (parentLabel) {
    const cloneText = parentLabel.textContent?.replace(/\s+/g, ' ').trim();
    if (cloneText) return cloneText.slice(0, 120);
  }

  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (el.placeholder) return el.placeholder.trim().slice(0, 120);
    if (el.name) return el.name.trim().slice(0, 120);
  }

  const title = el.getAttribute('title')?.trim();
  if (title) return title.slice(0, 120);

  const alt = el.getAttribute('alt')?.trim();
  if (alt) return alt.slice(0, 120);

  const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
  return text.slice(0, 120);
}

function isInteractiveElement(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  if (tag === 'input') {
    return ((el as HTMLInputElement).type || 'text').toLowerCase() !== 'hidden';
  }
  if (tag === 'a') {
    return el.hasAttribute('href') || el.hasAttribute('role');
  }
  if (INTERACTIVE_TAGS.has(tag)) return true;

  const role = el.getAttribute('role')?.toLowerCase();
  if (role && INTERACTIVE_ROLES.has(role)) return true;

  const contentEditable = el.getAttribute('contenteditable');
  if (contentEditable === '' || contentEditable === 'true' || contentEditable === 'plaintext-only') {
    return true;
  }

  const tabIndex = el.getAttribute('tabindex');
  if (tabIndex !== null && Number(tabIndex) >= 0) return true;

  return false;
}

function collectRoots(rootDoc: Document): Array<{ root: ParentNode; ownerDoc: Document }> {
  const roots: Array<{ root: ParentNode; ownerDoc: Document }> = [{ root: rootDoc.body || rootDoc.documentElement, ownerDoc: rootDoc }];
  const visited = new Set<ParentNode>();

  for (let i = 0; i < roots.length; i++) {
    const { root, ownerDoc } = roots[i];
    if (!root || visited.has(root)) continue;
    visited.add(root);

    const walker = ownerDoc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let current = walker.currentNode as Element | null;
    while (current) {
      if (current.shadowRoot && !visited.has(current.shadowRoot)) {
        roots.push({ root: current.shadowRoot, ownerDoc });
      }
      if (current.tagName === 'IFRAME') {
        try {
          const frameDoc = (current as HTMLIFrameElement).contentDocument;
          if (frameDoc?.body && !visited.has(frameDoc.body)) {
            roots.push({ root: frameDoc.body, ownerDoc: frameDoc });
          }
        } catch {
          // Cross-origin iframe; safely skip
        }
      }
      current = walker.nextNode() as Element | null;
    }
  }

  return roots;
}

export function isElementInsideCaptcha(el: Element): boolean {
  const captchaSelector =
    '[class*="recaptcha"], [id*="recaptcha"], [class*="h-captcha"], [class*="cf-turnstile"], [data-sitekey], altcha-widget';
  if (el.closest(captchaSelector)) return true;
  const frameSrc = el.ownerDocument?.defaultView?.frameElement?.getAttribute('src') ?? '';
  return /recaptcha|hcaptcha|turnstile|challenges\.cloudflare\.com|arkoselabs|funcaptcha/i.test(frameSrc);
}

export function detectPageHazards(doc: Document = document): HazardReport {
  let hasCaptcha = false;
  let captchaType: string | undefined;
  let hasPasswordField = false;

  const iframes = doc.querySelectorAll('iframe');
  for (const frame of iframes) {
    const src = (frame.getAttribute('src') || '') + ' ' + (frame.getAttribute('title') || '');
    if (/recaptcha/i.test(src)) {
      hasCaptcha = true;
      captchaType = 'reCAPTCHA';
      break;
    }
    if (/hcaptcha/i.test(src)) {
      hasCaptcha = true;
      captchaType = 'hCaptcha';
      break;
    }
    if (/challenges\.cloudflare\.com|turnstile/i.test(src)) {
      hasCaptcha = true;
      captchaType = 'Cloudflare Turnstile';
      break;
    }
  }

  if (!hasCaptcha) {
    if (doc.querySelector('.g-recaptcha, [data-sitekey], iframe[title*="reCAPTCHA" i]')) {
      hasCaptcha = true;
      captchaType = 'reCAPTCHA';
    } else if (doc.querySelector('.h-captcha')) {
      hasCaptcha = true;
      captchaType = 'hCaptcha';
    } else if (doc.querySelector('.cf-turnstile')) {
      hasCaptcha = true;
      captchaType = 'Cloudflare Turnstile';
    } else if (doc.querySelector('altcha-widget')) {
      hasCaptcha = true;
      captchaType = 'Altcha';
    } else {
      const bodyText = (doc.body?.innerText || doc.body?.textContent || '').slice(0, 4000);
      if (/verify you are human|complete the security check|i am not a robot/i.test(bodyText)) {
        hasCaptcha = true;
        captchaType = 'Human verification challenge';
      }
    }
  }

  const passwords = doc.querySelectorAll('input[type="password"]');
  for (const pw of passwords) {
    if (isElementVisible(pw)) {
      hasPasswordField = true;
      break;
    }
  }

  return { hasCaptcha, captchaType, hasPasswordField };
}

export function captureDomSnapshot(
  options: { includeAll?: boolean; maxElements?: number; doc?: Document } = {}
): PageSnapshot {
  const doc = options.doc ?? document;
  const maxElements = Math.min(Math.max(options.maxElements ?? 150, 10), 400);
  clearRefMap();

  const elements: SnapshotElement[] = [];
  const treeLines: string[] = [];
  let totalInteractive = 0;
  let refCounter = 1;

  const roots = collectRoots(doc);

  for (const { root, ownerDoc } of roots) {
    if (!root) continue;
    const walker = ownerDoc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let node = walker.nextNode() as Element | null;

    while (node) {
      const tag = node.tagName.toLowerCase();
      const interactive = isInteractiveElement(node);
      const isLandmark =
        options.includeAll &&
        ['h1', 'h2', 'h3', 'h4', 'nav', 'main', 'form', 'table'].includes(tag);

      if ((interactive || isLandmark) && isElementVisible(node)) {
        if (interactive) totalInteractive++;

        if (elements.length < maxElements) {
          const ref = `e${refCounter++}`;
          refMap.set(ref, node);

          const role = getElementRole(node);
          const label = computeAccessibleLabel(node, ownerDoc);
          const rectRaw = node.getBoundingClientRect();
          const rect = {
            x: Math.round(rectRaw.left),
            y: Math.round(rectRaw.top),
            width: Math.round(rectRaw.width),
            height: Math.round(rectRaw.height),
          };

          let inputType: string | undefined;
          let value: string | undefined;
          let checked: boolean | undefined;
          const disabled =
            (node as HTMLButtonElement).disabled === true ||
            node.getAttribute('aria-disabled') === 'true';

          if (node instanceof HTMLInputElement) {
            inputType = (node.type || 'text').toLowerCase();
            if (inputType === 'checkbox' || inputType === 'radio') {
              checked = node.checked;
            } else if (inputType === 'password') {
              value = '[REDACTED]';
            } else if (node.value) {
              value = node.value.slice(0, 100);
            }
          } else if (node instanceof HTMLTextAreaElement) {
            if (node.value) value = node.value.slice(0, 100);
          } else if (node instanceof HTMLSelectElement) {
            value = node.options[node.selectedIndex]?.text || node.value;
          } else if (node.getAttribute('aria-checked')) {
            checked = node.getAttribute('aria-checked') === 'true';
          }

          elements.push({
            ref,
            tag,
            role,
            label,
            inputType,
            value,
            checked,
            disabled,
            rect,
          });

          const attrs: string[] = [];
          if (value !== undefined && value !== '') attrs.push(`value=${JSON.stringify(value)}`);
          if (checked !== undefined) attrs.push(`checked=${checked}`);
          if (disabled) attrs.push('disabled');

          const suffix = attrs.length > 0 ? ` (${attrs.join(', ')})` : '';
          treeLines.push(`[${ref}] ${role} ${JSON.stringify(label)}${suffix}`);
        }
      }

      node = walker.nextNode() as Element | null;
    }
  }

  const scrollEl = doc.scrollingElement || doc.documentElement;
  const hazards = detectPageHazards(doc);

  return {
    url: doc.location?.href || '',
    title: doc.title || '',
    tree: treeLines.join('\n'),
    elements,
    totalInteractive,
    truncated: totalInteractive > elements.length,
    hazards,
    scroll: {
      x: Math.round(window.scrollX || 0),
      y: Math.round(window.scrollY || 0),
      maxX: Math.max(0, Math.round((scrollEl?.scrollWidth || 0) - window.innerWidth)),
      maxY: Math.max(0, Math.round((scrollEl?.scrollHeight || 0) - window.innerHeight)),
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    },
  };
}

export function extractPageText(options: {
  selector?: string;
  offset?: number;
  limit?: number;
  doc?: Document;
} = {}): {
  text: string;
  totalLength: number;
  offset: number;
  hasMore: boolean;
  url: string;
  title: string;
} {
  const doc = options.doc ?? document;
  const offset = Math.max(0, options.offset ?? 0);
  const limit = Math.min(Math.max(options.limit ?? 12000, 100), 40000);

  let root: Element | null = doc.body || doc.documentElement;
  if (options.selector) {
    root = doc.querySelector(options.selector);
    if (!root) {
      throw new Error(`No element matched selector "${options.selector}".`);
    }
  }

  const chunks: string[] = [];
  if (root) {
    const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (SKIP_TEXT_TAGS.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
        if (isInsideOverlay(parent)) return NodeFilter.FILTER_REJECT;
        if (!isElementVisible(parent)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    let current = walker.nextNode();
    while (current) {
      const val = (current.nodeValue || '').replace(/\s+/g, ' ').trim();
      if (val) chunks.push(val);
      current = walker.nextNode();
    }
  }

  const fullText = chunks.join(' ');
  const slice = fullText.slice(offset, offset + limit);

  return {
    text: slice,
    totalLength: fullText.length,
    offset,
    hasMore: offset + limit < fullText.length,
    url: doc.location?.href || '',
    title: doc.title || '',
  };
}
