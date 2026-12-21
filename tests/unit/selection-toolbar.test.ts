import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OVERLAY_ROOT_ID } from '../../src/content/dom-snapshot';
import {
  installSelectionToolbar,
  resetSelectionToolbarForTest,
  showQuickCardConversation,
  updateSelectionInlineResult,
  type SelectionToolbarAction,
} from '../../src/content/selection-toolbar';

describe('floating selection toolbar (all 5 buttons)', () => {
  let sendMessageMock: ReturnType<typeof vi.fn>;
  let selectedText = 'Quarterly revenue reached $4.2M with 99.95% uptime.';

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = '<p id="sample">Quarterly revenue reached $4.2M with 99.95% uptime.</p>';
    resetSelectionToolbarForTest();

    sendMessageMock = vi.fn().mockResolvedValue({ ok: true, delivered: true, queued: true });
    (globalThis as Record<string, unknown>).chrome = {
      runtime: {
        sendMessage: sendMessageMock,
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

  it('opens inline Ask box when Side Panel is closed and sends customQuestion', async () => {
    sendMessageMock
      .mockResolvedValueOnce({ ok: true, delivered: false, queued: true, inlineAsk: true })
      .mockResolvedValueOnce({ ok: true, delivered: true, inlineRunId: 'inline_ask_1' });

    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    vi.advanceTimersByTime(30);

    const host = document.getElementById(OVERLAY_ROOT_ID);
    const askBtn = host?.shadowRoot?.querySelector('button[data-action="ask"]') as HTMLButtonElement;
    askBtn.click();
    await Promise.resolve();
    await Promise.resolve();

    const box = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-selection-ask-box"]'
    ) as HTMLElement | null;
    expect(box?.style.display).toBe('flex');

    const input = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-selection-ask-input"]'
    ) as HTMLInputElement;
    input.value = 'What is the uptime?';
    const sendBtn = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-selection-ask-send"]'
    ) as HTMLButtonElement;
    sendBtn.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(sendMessageMock).toHaveBeenLastCalledWith({
      type: 'SELECTION_TOOLBAR_ACTION',
      action: 'ask',
      text: selectedText,
      customQuestion: 'What is the uptime?',
      url: location.href,
      title: document.title,
    });
    expect(box?.style.display).toBe('none');
    const card = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-selection-result"]'
    ) as HTMLElement | null;
    expect(card?.style.display).toBe('flex');
  });

  it('streams inline answer card updates, copies text, and closes cleanly', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    sendMessageMock.mockResolvedValueOnce({
      ok: true,
      delivered: true,
      inlineRunId: 'inline_42',
    });

    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    vi.advanceTimersByTime(30);

    const host = document.getElementById(OVERLAY_ROOT_ID);
    const explainBtn = host?.shadowRoot?.querySelector(
      'button[data-action="explain"]'
    ) as HTMLButtonElement;
    explainBtn.click();
    await Promise.resolve();
    await Promise.resolve();

    const card = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-selection-result"]'
    ) as HTMLElement;
    const body = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-selection-result-body"]'
    ) as HTMLElement;
    expect(card.style.display).toBe('flex');
    expect(body.textContent).toBe('Thinking...');

    updateSelectionInlineResult({
      runId: 'inline_42',
      status: 'streaming',
      text: 'Revenue grew to ',
    });
    expect(body.textContent).toBe('Revenue grew to ');

    updateSelectionInlineResult({
      runId: 'inline_42',
      status: 'done',
      text: 'Revenue grew to $4.2M.',
    });
    expect(body.textContent).toBe('Revenue grew to $4.2M.');

    const copyBtn = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-selection-copy"]'
    ) as HTMLButtonElement;
    copyBtn.click();
    await Promise.resolve();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('Revenue grew to $4.2M.');

    const closeBtn = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-selection-close"]'
    ) as HTMLButtonElement;
    closeBtn.click();
    expect(card.style.display).toBe('none');
  });

  it('renders sanitized Markdown, copies code blocks, sends follow-ups, stops streaming, expands, and closes on Escape', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
    sendMessageMock.mockImplementation(async (msg: { type: string }) => {
      if (msg.type === 'INLINE_FOLLOWUP') {
        return { ok: true, inlineRunId: 'followup_2', conversationId: 'conv_md_1' };
      }
      return { ok: true };
    });

    showQuickCardConversation({
      conversationId: 'conv_md_1',
      title: 'Fact-check: @ada',
      messages: [
        {
          role: 'model',
          text: '**Verdict:** Verified\n\n- Point one\n\n```js\nconsole.log(42)\n```\n\n[Source](https://example.com)',
        },
      ],
    });

    const host = document.getElementById(OVERLAY_ROOT_ID);
    const card = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-selection-result"]'
    ) as HTMLElement;
    const body = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-selection-result-body"]'
    ) as HTMLElement;

    expect(card.style.display).toBe('flex');
    expect(body.querySelector('strong')?.textContent).toBe('Verdict:');
    expect(body.querySelector('li')?.textContent).toBe('Point one');
    expect(body.querySelector('a')?.getAttribute('href')).toBe('https://example.com');
    expect(body.querySelector('a')?.getAttribute('target')).toBe('_blank');

    const codeCopyBtn = body.querySelector('.gemini-code-copy') as HTMLButtonElement;
    expect(codeCopyBtn).toBeTruthy();
    codeCopyBtn.click();
    await Promise.resolve();
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('console.log(42)');

    // Expand toggle
    const expandBtn = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-selection-expand"]'
    ) as HTMLButtonElement;
    expandBtn.click();
    expect(card.classList.contains('is-expanded')).toBe(true);
    expect(expandBtn.getAttribute('aria-label')).toBe('Compact');
    expect(expandBtn.getAttribute('data-tip')).toBe('Compact');

    // Follow-up submission -> shows Stop button while streaming
    const input = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-inline-followup-input"]'
    ) as HTMLInputElement;
    const sendBtn = host?.shadowRoot?.querySelector(
      '[data-testid="gemini-inline-followup-send"]'
    ) as HTMLButtonElement;
    input.value = 'Give one takeaway';
    sendBtn.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(sendMessageMock).toHaveBeenCalledWith({
      type: 'INLINE_FOLLOWUP',
      conversationId: 'conv_md_1',
      question: 'Give one takeaway',
    });
    expect(body.querySelector('.sel-turn-user')?.textContent).toBe('Give one takeaway');
    expect(sendBtn.getAttribute('data-testid')).toBe('gemini-inline-stop');

    // Stop streaming sends ABORT_INLINE_RUN
    sendBtn.click();
    expect(sendMessageMock).toHaveBeenCalledWith({
      type: 'ABORT_INLINE_RUN',
      runId: 'followup_2',
    });

    // Escape closes the card
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', bubbles: true }));
    expect(card.style.display).toBe('none');
  });

  it('blocks host page keydown/keyup/keypress hijacking and handles failed INLINE_FOLLOWUP cleanly', async () => {
    const docKeyHits: string[] = [];
    const onDocKey = (e: Event) => docKeyHits.push(e.type);
    document.addEventListener('keydown', onDocKey);
    document.addEventListener('keyup', onDocKey);
    document.addEventListener('keypress', onDocKey);

    try {
      sendMessageMock.mockResolvedValueOnce({ ok: false });
      showQuickCardConversation({
        conversationId: 'conv_key_test',
        title: 'Test',
        messages: [{ role: 'model', text: 'Initial answer.' }],
      });

      const host = document.getElementById(OVERLAY_ROOT_ID);
      const input = host?.shadowRoot?.querySelector(
        '[data-testid="gemini-inline-followup-input"]'
      ) as HTMLInputElement;
      const sendBtn = host?.shadowRoot?.querySelector(
        '[data-testid="gemini-inline-followup-send"]'
      ) as HTMLButtonElement;

      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true, composed: true }));
      input.dispatchEvent(new KeyboardEvent('keypress', { key: 'j', bubbles: true, composed: true }));
      input.dispatchEvent(new KeyboardEvent('keyup', { key: 'j', bubbles: true, composed: true }));
      expect(docKeyHits).toEqual([]);

      // Submit follow-up that fails -> displays visible error instead of hanging
      input.value = 'Follow-up that fails';
      sendBtn.click();
      await Promise.resolve();
      await Promise.resolve();

      const body = host?.shadowRoot?.querySelector(
        '[data-testid="gemini-selection-result-body"]'
      ) as HTMLElement;
      expect(body.textContent).toContain('Could not send follow-up');
      expect(sendBtn.getAttribute('data-testid')).toBe('gemini-inline-followup-send');
    } finally {
      document.removeEventListener('keydown', onDocKey);
      document.removeEventListener('keyup', onDocKey);
      document.removeEventListener('keypress', onDocKey);
    }
  });
});
