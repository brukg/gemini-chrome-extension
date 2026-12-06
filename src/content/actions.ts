import { computeAccessibleLabel, getElementByRef, isElementInsideCaptcha } from './dom-snapshot';
import { highlightTargetRect } from './overlay';

export interface TargetLocator {
  ref?: string;
  selector?: string;
  x?: number;
  y?: number;
}

function makeMouseEvent(type: string, x: number, y: number, buttonNum: number): Event {
  if (typeof PointerEvent !== 'undefined' && type.startsWith('pointer')) {
    return new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: x,
      clientY: y,
      button: buttonNum,
    });
  }
  return new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    view: window,
    clientX: x,
    clientY: y,
    button: buttonNum,
  });
}

export function resolveTarget(locator: TargetLocator): { element: Element; rect: DOMRect } {
  let element: Element | null = null;

  if (locator.ref) {
    element = getElementByRef(locator.ref);
    if (!element) {
      throw new Error(
        `Element ref "${locator.ref}" is not found or stale. Call read_page again to refresh element refs.`
      );
    }
  } else if (locator.selector) {
    element = document.querySelector(locator.selector);
    if (!element) {
      throw new Error(`No element matched CSS selector "${locator.selector}".`);
    }
  } else if (typeof locator.x === 'number' && typeof locator.y === 'number') {
    element = document.elementFromPoint(locator.x, locator.y);
    if (!element) {
      throw new Error(`No element found at coordinates (${locator.x}, ${locator.y}).`);
    }
  } else {
    throw new Error('Must specify one of ref, selector, or (x, y) coordinates.');
  }

  return {
    element,
    rect: element.getBoundingClientRect(),
  };
}

export function inspectTarget(locator: TargetLocator): {
  found: boolean;
  tag?: string;
  role?: string;
  label?: string;
  inputType?: string;
  isInsideCaptcha?: boolean;
} {
  try {
    const { element } = resolveTarget(locator);
    const tag = element.tagName.toLowerCase();
    const role = element.getAttribute('role') || tag;
    const label = computeAccessibleLabel(element, element.ownerDocument || document);
    const inputType =
      element instanceof HTMLInputElement ? (element.type || 'text').toLowerCase() : undefined;
    return {
      found: true,
      tag,
      role,
      label,
      inputType,
      isInsideCaptcha: isElementInsideCaptcha(element),
    };
  } catch {
    return { found: false };
  }
}

export function clickElement(
  locator: TargetLocator & { button?: 'left' | 'right' | 'middle'; doubleClick?: boolean }
): Record<string, unknown> {
  const { element } = resolveTarget(locator);
  if (typeof (element as HTMLElement).scrollIntoView === 'function') {
    (element as HTMLElement).scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  }

  const rect = element.getBoundingClientRect();
  const cx = typeof locator.x === 'number' ? locator.x : rect.left + rect.width / 2;
  const cy = typeof locator.y === 'number' ? locator.y : rect.top + rect.height / 2;
  const label = computeAccessibleLabel(element, element.ownerDocument || document);

  highlightTargetRect(
    { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
    label || element.tagName.toLowerCase()
  );

  if (element instanceof HTMLElement) {
    element.focus({ preventScroll: true });
  }

  const buttonNum = locator.button === 'right' ? 2 : locator.button === 'middle' ? 1 : 0;
  element.dispatchEvent(makeMouseEvent('pointerdown', cx, cy, buttonNum));
  element.dispatchEvent(makeMouseEvent('mousedown', cx, cy, buttonNum));
  element.dispatchEvent(makeMouseEvent('pointerup', cx, cy, buttonNum));
  element.dispatchEvent(makeMouseEvent('mouseup', cx, cy, buttonNum));

  if (buttonNum === 2) {
    element.dispatchEvent(makeMouseEvent('contextmenu', cx, cy, 2));
  } else {
    if (element instanceof HTMLElement && buttonNum === 0) {
      element.click();
    } else {
      element.dispatchEvent(makeMouseEvent('click', cx, cy, buttonNum));
    }
    if (locator.doubleClick) {
      element.dispatchEvent(makeMouseEvent('dblclick', cx, cy, buttonNum));
    }
  }

  return {
    clicked: true,
    tag: element.tagName.toLowerCase(),
    label,
    url: location.href,
  };
}

function setNativeControlValue(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string
): void {
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor?.set) {
    descriptor.set.call(el, nextValue);
  } else {
    el.value = nextValue;
  }
}

export function typeText(
  locator: TargetLocator & { text: string; clearFirst?: boolean; pressEnter?: boolean }
): Record<string, unknown> {
  const { element } = resolveTarget(locator);
  if (typeof (element as HTMLElement).scrollIntoView === 'function') {
    (element as HTMLElement).scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  }

  const rect = element.getBoundingClientRect();
  const label = computeAccessibleLabel(element, element.ownerDocument || document);
  highlightTargetRect(
    { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
    `Type into ${label || element.tagName.toLowerCase()}`
  );

  if (element instanceof HTMLElement) {
    element.focus({ preventScroll: true });
  }

  const clearFirst = locator.clearFirst !== false;
  const text = locator.text ?? '';

  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    const nextValue = clearFirst ? text : `${element.value}${text}`;
    setNativeControlValue(element, nextValue);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  } else if (element instanceof HTMLElement && element.isContentEditable) {
    element.textContent = clearFirst ? text : `${element.textContent || ''}${text}`;
    element.dispatchEvent(new Event('input', { bubbles: true }));
  } else {
    throw new Error(`Target element <${element.tagName.toLowerCase()}> is not editable.`);
  }

  if (locator.pressEnter) {
    pressKeyOnElement(element, { key: 'Enter' });
    if (element instanceof HTMLInputElement && element.form) {
      element.form.requestSubmit?.();
    }
  }

  return {
    typed: true,
    tag: element.tagName.toLowerCase(),
    label,
    length: text.length,
    isPassword: element instanceof HTMLInputElement && element.type === 'password',
  };
}

function pressKeyOnElement(
  target: Element,
  opts: { key: string; ctrl?: boolean; alt?: boolean; shift?: boolean; meta?: boolean }
): void {
  const init: KeyboardEventInit = {
    key: opts.key,
    code: opts.key.length === 1 ? `Key${opts.key.toUpperCase()}` : opts.key,
    bubbles: true,
    cancelable: true,
    ctrlKey: Boolean(opts.ctrl),
    altKey: Boolean(opts.alt),
    shiftKey: Boolean(opts.shift),
    metaKey: Boolean(opts.meta),
  };
  target.dispatchEvent(new KeyboardEvent('keydown', init));
  target.dispatchEvent(new KeyboardEvent('keypress', init));
  target.dispatchEvent(new KeyboardEvent('keyup', init));
}

export function pressKey(opts: {
  key: string;
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  meta?: boolean;
}): Record<string, unknown> {
  const target = document.activeElement || document.body || document.documentElement;
  pressKeyOnElement(target, opts);
  return { pressed: opts.key, targetTag: target.tagName.toLowerCase() };
}

export function selectOption(
  locator: TargetLocator & { value?: string; label?: string; index?: number }
): Record<string, unknown> {
  const { element } = resolveTarget(locator);
  if (!(element instanceof HTMLSelectElement)) {
    throw new Error(`Target element <${element.tagName.toLowerCase()}> is not a <select> control.`);
  }

  if (typeof element.scrollIntoView === 'function') {
    element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  }
  const rect = element.getBoundingClientRect();
  highlightTargetRect({ x: rect.left, y: rect.top, width: rect.width, height: rect.height }, 'Select option');

  let matchedIndex = -1;
  const options = Array.from(element.options);

  if (typeof locator.value === 'string') {
    matchedIndex = options.findIndex((o) => o.value === locator.value);
  } else if (typeof locator.label === 'string') {
    const targetLower = locator.label.trim().toLowerCase();
    matchedIndex = options.findIndex((o) => o.text.trim().toLowerCase() === targetLower);
    if (matchedIndex === -1) {
      matchedIndex = options.findIndex((o) => o.text.trim().toLowerCase().includes(targetLower));
    }
  } else if (typeof locator.index === 'number') {
    if (locator.index >= 0 && locator.index < options.length) {
      matchedIndex = locator.index;
    }
  }

  if (matchedIndex === -1) {
    throw new Error('Matching option not found in <select>.');
  }

  element.selectedIndex = matchedIndex;
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));

  const chosen = options[matchedIndex];
  return {
    selected: true,
    value: chosen.value,
    label: chosen.text,
    index: matchedIndex,
  };
}

export function scrollPage(opts: {
  direction?: 'up' | 'down' | 'left' | 'right' | 'top' | 'bottom';
  amount?: number;
  ref?: string;
}): Record<string, unknown> {
  if (opts.ref) {
    const { element } = resolveTarget({ ref: opts.ref });
    if (typeof (element as HTMLElement).scrollIntoView === 'function') {
      (element as HTMLElement).scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    }
    const rect = element.getBoundingClientRect();
    highlightTargetRect({ x: rect.left, y: rect.top, width: rect.width, height: rect.height }, 'Scrolled into view');
    return { scrolledToRef: opts.ref };
  }

  const dist = opts.amount ?? (Math.round(window.innerHeight * 0.75) || 600);
  const dir = opts.direction ?? 'down';
  const scrollHeight = document.documentElement?.scrollHeight || document.body?.scrollHeight || 2000;

  switch (dir) {
    case 'up':
      window.scrollBy({ top: -dist, behavior: 'instant' });
      break;
    case 'down':
      window.scrollBy({ top: dist, behavior: 'instant' });
      break;
    case 'left':
      window.scrollBy({ left: -dist, behavior: 'instant' });
      break;
    case 'right':
      window.scrollBy({ left: dist, behavior: 'instant' });
      break;
    case 'top':
      window.scrollTo({ top: 0, behavior: 'instant' });
      break;
    case 'bottom':
      window.scrollTo({ top: scrollHeight, behavior: 'instant' });
      break;
  }

  return {
    direction: dir,
    scrollX: Math.round(window.scrollX),
    scrollY: Math.round(window.scrollY),
  };
}

export function hoverElement(locator: TargetLocator): Record<string, unknown> {
  const { element } = resolveTarget(locator);
  const rect = element.getBoundingClientRect();
  const cx = typeof locator.x === 'number' ? locator.x : rect.left + rect.width / 2;
  const cy = typeof locator.y === 'number' ? locator.y : rect.top + rect.height / 2;
  highlightTargetRect({ x: rect.left, y: rect.top, width: rect.width, height: rect.height }, 'Hover');

  element.dispatchEvent(makeMouseEvent('pointerover', cx, cy, 0));
  element.dispatchEvent(makeMouseEvent('mouseover', cx, cy, 0));
  element.dispatchEvent(makeMouseEvent('mouseenter', cx, cy, 0));
  element.dispatchEvent(makeMouseEvent('mousemove', cx, cy, 0));

  return { hovered: true, tag: element.tagName.toLowerCase() };
}

export function findInPage(query: string): Record<string, unknown> {
  if (!query || !query.trim()) {
    throw new Error('Search query must be non-empty.');
  }
  const text = (document.body?.innerText || document.body?.textContent || '').replace(/\s+/g, ' ');
  const lower = text.toLowerCase();
  const needle = query.trim().toLowerCase();

  const snippets: string[] = [];
  let idx = 0;
  let count = 0;

  while (true) {
    const found = lower.indexOf(needle, idx);
    if (found === -1) break;
    count++;
    if (snippets.length < 8) {
      const start = Math.max(0, found - 50);
      const end = Math.min(text.length, found + needle.length + 70);
      snippets.push(text.slice(start, end).trim());
    }
    idx = found + needle.length;
  }

  return { query, matchCount: count, snippets };
}

export function getSelectedText(): Record<string, unknown> {
  const sel = window.getSelection()?.toString() || '';
  return { selectedText: sel.slice(0, 12000), length: sel.length };
}

export async function waitForCondition(opts: {
  ms?: number;
  selector?: string;
  text?: string;
}): Promise<Record<string, unknown>> {
  const timeoutMs = Math.min(Math.max(opts.ms ?? 1000, 50), 10000);

  if (!opts.selector && !opts.text) {
    await new Promise((r) => setTimeout(r, timeoutMs));
    return { waitedMs: timeoutMs };
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (opts.selector && document.querySelector(opts.selector)) {
      return { matched: true, selector: opts.selector };
    }
    if (opts.text) {
      const bodyText = document.body?.innerText || document.body?.textContent || '';
      if (bodyText.toLowerCase().includes(opts.text.toLowerCase())) {
        return { matched: true, text: opts.text };
      }
    }
    await new Promise((r) => setTimeout(r, 150));
  }

  return { matched: false, timeoutMs };
}
