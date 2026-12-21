import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OVERLAY_ROOT_ID } from '../../src/content/dom-snapshot';
import {
  isEmbeddedPanelOpen,
  resetEmbeddedPanelForTest,
} from '../../src/content/embedded-panel';
import {
  installSelectionToolbar,
  resetSelectionToolbarForTest,
  type SelectionToolbarAction,
} from '../../src/content/selection-toolbar';

describe('floating selection toolbar and embedded panel', () => {
  let sendMessageMock: ReturnType<typeof vi.fn>;
  let selectedText = 'Quarterly revenue reached $4.2M with 99.95% uptime.';

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<p id="sample">Quarterly revenue reached $4.2M with 99.95% uptime.</p>';
    resetSelectionToolbarForTest();
    resetEmbeddedPanelForTest();

    sendMessageMock = vi.fn().mockResolvedValue({ ok: true, delivered: true, queued: true });
    (globalThis as Record<string, unknown>).chrome = {
      runtime: {
        sendMessage: sendMessageMock,
        getURL: (p: string) => `chrome-extension://test-ext-id/${p}`,
      },
    };

    const p = document.getElementById('sample')!;
    const mockRange = {
      getBoundingClientRect: () => ({
        top: 120,
        left: 80,
        right: 320,
        bottom: 140,
        width: 240,
        height: 20,
      }),
    };
    vi.spyOn(window, 'getSelection').mockImplementation(
      () =>
        ({
          rangeCount: selectedText ? 1 : 0,
          isCollapsed: !selectedText,
          anchorNode: p.firstChild,
          focusNode: p.firstChild,
          toString: () => selectedText,
          getRangeAt: () => mockRange,
        }) as unknown as Selection
    );

    installSelectionToolbar();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    resetEmbeddedPanelForTest();
    document.body.innerHTML = '';
    delete (globalThis as Record<string, unknown>).chrome;
  });

  it.each<SelectionToolbarAction>(['ask', 'explain', 'summarize', 'translate', 'rewrite'])(
    'sends SELECTION_TOOLBAR_ACTION and hides toolbar when clicking "%s"',
    async (action) => {
      selectedText = 'Quarterly revenue reached $4.2M with 99.95% uptime.';
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      vi.advanceTimersByTime(30);

      const host = document.getElementById(OVERLAY_ROOT_ID);
      const bar = host?.shadowRoot?.querySelector(
        '[data-testid="gemini-selection-toolbar"]'
      ) as HTMLElement | null;
      expect(bar).not.toBeNull();
      expect(bar?.style.display).toBe('inline-flex');

      const btn = bar?.querySelector(`button[data-action="${action}"]`) as HTMLButtonElement | null;
      expect(btn).not.toBeNull();

      btn!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      btn!.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      btn!.click();
      vi.advanceTimersByTime(30);
      await Promise.resolve();

      expect(sendMessageMock).toHaveBeenCalledTimes(1);
      expect(sendMessageMock).toHaveBeenCalledWith({
        type: 'SELECTION_TOOLBAR_ACTION',
        action,
        text: selectedText,
        url: location.href,
        title: document.title,
      });
      expect(bar?.style.display).toBe('none');
    }
  );

  it('mounts embedded Side Panel iframe on openEmbedded, expands/compacts, and unmounts on close/Escape', async () => {
    sendMessageMock.mockResolvedValueOnce({ ok: true, delivered: true, openEmbedded: true });

    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    vi.advanceTimersByTime(30);

    const host = document.getElementById(OVERLAY_ROOT_ID);
    const explainBtn = host?.shadowRoot?.querySelector(
      'button[data-action="explain"]'
    ) as HTMLButtonElement;
    explainBtn.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(isEmbeddedPanelOpen()).toBe(true);
    const shell = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-embedded-panel"]'
    ) as HTMLElement;
    const iframe = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-embedded-iframe"]'
    ) as HTMLIFrameElement;

    expect(shell.style.display).toBe('flex');
    expect(iframe).not.toBeNull();
    expect(iframe.src).toBe('chrome-extension://test-ext-id/embedded.html?embedded=1');
    expect(iframe.getAttribute('allow')).toBe('microphone; clipboard-write; clipboard-read');

    const expandBtn = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-embedded-expand"]'
    ) as HTMLButtonElement;
    expandBtn.click();
    expect(shell.classList.contains('is-expanded')).toBe(true);
    expect(expandBtn.getAttribute('aria-label')).toBe('Compact');
    expect(expandBtn.getAttribute('data-tip')).toBe('Compact');

    expandBtn.click();
    expect(shell.classList.contains('is-expanded')).toBe(false);
    expect(expandBtn.getAttribute('aria-label')).toBe('Expand');

    const closeBtn = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-embedded-close"]'
    ) as HTMLButtonElement;
    closeBtn.click();
    expect(isEmbeddedPanelOpen()).toBe(false);
    expect(shell.style.display).toBe('none');
    expect(host?.shadowRoot?.querySelector('[data-testid="gemini-embedded-iframe"]')).toBeNull();

    // Reopen and close via Escape
    sendMessageMock.mockResolvedValueOnce({ ok: true, delivered: true, openEmbedded: true });
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    vi.advanceTimersByTime(30);
    explainBtn.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(isEmbeddedPanelOpen()).toBe(true);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(isEmbeddedPanelOpen()).toBe(false);
    expect(host?.shadowRoot?.querySelector('[data-testid="gemini-embedded-iframe"]')).toBeNull();
  });

  it('shows on-page queued toast when Side Panel is closed (delivered: false)', async () => {
    sendMessageMock.mockResolvedValueOnce({ ok: true, delivered: false, queued: true });
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    vi.advanceTimersByTime(30);

    const host = document.getElementById(OVERLAY_ROOT_ID);
    const btn = host?.shadowRoot?.querySelector('button[data-action="explain"]') as HTMLButtonElement;
    btn.click();
    await Promise.resolve();
    await Promise.resolve();

    const toast = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-selection-toast"]'
    ) as HTMLElement | null;
    expect(toast).not.toBeNull();
    expect(toast?.style.display).toBe('inline-flex');
    expect(toast?.textContent).toContain('Queued for Gemini');
  });

  it('shows refresh-tab toast when extension context was invalidated', async () => {
    sendMessageMock.mockRejectedValueOnce(new Error('Extension context invalidated.'));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    vi.advanceTimersByTime(30);

    const host = document.getElementById(OVERLAY_ROOT_ID);
    const btn = host?.shadowRoot?.querySelector('button[data-action="ask"]') as HTMLButtonElement;
    btn.click();
    await Promise.resolve();
    await Promise.resolve();

    const toast = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-selection-toast"]'
    ) as HTMLElement | null;
    expect(toast?.style.display).toBe('inline-flex');
    expect(toast?.textContent).toContain('refresh this tab');
  });
});
