import type { WebModelOption, WebToolMode } from '../shared/types';

export interface DomModelOption extends WebModelOption {
  element: HTMLElement;
}

const ICON_LIGATURE_NOISE =
  /\b(keyboard_arrow_down|expand_more|arrow_drop_down|check|chevron_right|auto_awesome|spark)\b/gi;

function cleanText(raw: string | null | undefined): string {
  return (raw || '').replace(ICON_LIGATURE_NOISE, ' ').replace(/\s+/g, ' ').trim();
}

export function isDomElementVisible(el: Element): boolean {
  if (el instanceof HTMLElement && el.hidden) return false;
  if (typeof getComputedStyle === 'function') {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
  }
  return true;
}

export function findModelSwitcherButton(doc: Document = document): HTMLElement | null {
  const selectors = [
    'bard-mode-switcher button',
    '[data-testid="bard-mode-switcher"] button',
    '[data-test-id="bard-mode-switcher"] button',
    '[data-testid="bard-mode-switcher"]',
    '[data-test-id="bard-mode-switcher"]',
    'button[aria-label*="model" i]',
    'button[aria-label*="mode switcher" i]',
    'button[aria-label*="select model" i]',
  ];

  for (const sel of selectors) {
    const el = doc.querySelector(sel);
    if (el instanceof HTMLElement && isDomElementVisible(el)) {
      return el;
    }
  }
  return null;
}

export function getCurrentWebModelName(doc: Document = document): string {
  const btn = findModelSwitcherButton(doc);
  if (!btn) return '';
  const text = cleanText(btn.innerText || btn.textContent);
  if (text) return text.slice(0, 60);
  const aria = cleanText(btn.getAttribute('aria-label'));
  return aria.slice(0, 60);
}

export function findModelMenuItems(doc: Document = document): DomModelOption[] {
  const selectors = [
    '.cdk-overlay-pane [role="menuitem"]',
    '.cdk-overlay-pane [role="menuitemradio"]',
    '.cdk-overlay-pane [role="option"]',
    '.cdk-overlay-pane button',
    '[role="menu"] [role="menuitem"]',
    '[role="listbox"] [role="option"]',
    '[data-testid="model-menu"] [role="option"]',
    '[data-testid="model-menu"] button',
  ];

  const seenElements = new Set<Element>();
  const options: DomModelOption[] = [];

  for (const sel of selectors) {
    const nodes = Array.from(doc.querySelectorAll(sel));
    for (const node of nodes) {
      if (!(node instanceof HTMLElement) || seenElements.has(node) || !isDomElementVisible(node)) {
        continue;
      }
      seenElements.add(node);

      const rawLines = (node.innerText || node.textContent || '')
        .split('\n')
        .map((l) => cleanText(l))
        .filter(Boolean);
      const name = rawLines[0] || cleanText(node.getAttribute('aria-label'));
      if (!name || name.length > 60) continue;

      const description = rawLines.slice(1).join(' — ').slice(0, 140) || undefined;
      const active =
        node.getAttribute('aria-checked') === 'true' ||
        node.getAttribute('aria-selected') === 'true' ||
        node.classList.contains('selected') ||
        node.classList.contains('active');

      options.push({
        id: name.toLowerCase().replace(/\s+/g, '-'),
        name,
        description,
        active,
        element: node,
      });
    }
    if (options.length > 0) break;
  }

  return options;
}

export function matchModelOption(
  options: DomModelOption[],
  targetModelName: string
): DomModelOption | null {
  const target = targetModelName.trim().toLowerCase();
  if (!target) return null;

  const exact = options.find((o) => o.name.toLowerCase() === target || o.id === target);
  if (exact) return exact;

  const partial = options.find(
    (o) => o.name.toLowerCase().includes(target) || target.includes(o.name.toLowerCase())
  );
  return partial ?? null;
}

export function findPlusOrToolsTrigger(doc: Document = document): HTMLElement | null {
  const selectors = [
    '[data-testid="tools-button"]',
    '[data-test-id="tools-button"]',
    'button[aria-label*="Tools" i]',
    'button[aria-label*="Open upload" i]',
    'button[aria-label*="Add files" i]',
    'button[aria-label*="Upload" i]',
    'button.upload-card-button',
  ];

  for (const sel of selectors) {
    const el = doc.querySelector(sel);
    if (el instanceof HTMLElement && isDomElementVisible(el)) {
      return el;
    }
  }
  return null;
}

const TOOL_MODE_LABELS: Record<WebToolMode, RegExp> = {
  deep_research: /deep research/i,
  canvas: /\bcanvas\b/i,
  create_image: /create image|generate image|imagen/i,
  guided_learning: /guided learning|learning/i,
};

export function findToolMenuOption(
  doc: Document,
  mode: WebToolMode
): HTMLElement | null {
  const pattern = TOOL_MODE_LABELS[mode];
  const candidates = Array.from(
    doc.querySelectorAll(
      '.cdk-overlay-pane [role="menuitem"], .cdk-overlay-pane button, [role="menu"] [role="menuitem"], [data-testid="tools-menu"] button, button[aria-pressed], .tool-chip'
    )
  );
  for (const node of candidates) {
    if (!(node instanceof HTMLElement) || !isDomElementVisible(node)) continue;
    const text = cleanText(node.innerText || node.textContent || node.getAttribute('aria-label'));
    if (pattern.test(text)) {
      return node;
    }
  }
  return null;
}

export function findDriveMenuOption(doc: Document = document): HTMLElement | null {
  const candidates = Array.from(
    doc.querySelectorAll(
      '.cdk-overlay-pane [role="menuitem"], .cdk-overlay-pane button, [role="menu"] [role="menuitem"], [data-testid="upload-menu"] button'
    )
  );
  for (const node of candidates) {
    if (!(node instanceof HTMLElement) || !isDomElementVisible(node)) continue;
    const text = cleanText(node.innerText || node.textContent || node.getAttribute('aria-label'));
    if (/google drive|add from drive/i.test(text)) {
      return node;
    }
  }
  return null;
}

export function extractGeneratedImages(
  responseEl: Element
): Array<{ url: string; alt?: string }> {
  const imgs = Array.from(responseEl.querySelectorAll('img'));
  const results: Array<{ url: string; alt?: string }> = [];
  const seen = new Set<string>();

  for (const img of imgs) {
    const src = img.getAttribute('src') || '';
    if (!src || seen.has(src)) continue;
    if (!/^(https?:|data:image\/)/i.test(src)) continue;

    const alt = (img.getAttribute('alt') || '').trim();
    if (/avatar|profile|gemini|sparkle|icon|logo/i.test(alt)) continue;

    const width = img.naturalWidth || img.width || Number(img.getAttribute('width') || 0);
    const height = img.naturalHeight || img.height || Number(img.getAttribute('height') || 0);
    if ((width > 0 && width < 64) || (height > 0 && height < 64)) continue;

    seen.add(src);
    results.push({ url: src, ...(alt ? { alt } : {}) });
  }

  return results;
}
