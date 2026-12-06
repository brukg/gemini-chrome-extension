import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetBridgeStateForTests,
  ensureGeminiWebSession,
  getBridgeTabId,
  streamViaGeminiWeb,
} from '../../src/background/gemini-web';

describe('gemini-web tab and thread isolation', () => {
  let tabsById: Map<number, { id: number; url: string; status: string; windowId: number; active: boolean; pinned: boolean }>;
  let nextTabId: number;
  let sessionStore: Record<string, unknown>;
  let messageHandlers: Array<(msg: unknown) => void>;
  let sendMessageSpy: ReturnType<typeof vi.fn>;
  let tabsCreateSpy: ReturnType<typeof vi.fn>;
  let tabsUpdateSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    __resetBridgeStateForTests();
    tabsById = new Map([
      // User's already-open personal Gemini chat tab — MUST NEVER BE HIJACKED
      [
        10,
        {
          id: 10,
          url: 'https://gemini.google.com/app/user-personal-thread-999',
          status: 'complete',
          windowId: 1,
          active: true,
          pinned: false,
        },
      ],
    ]);
    nextTabId = 200;
    sessionStore = {};
    messageHandlers = [];

    sendMessageSpy = vi.fn(async (tabId: number, msg: { type: string; requestId?: string }) => {
      const tab = tabsById.get(tabId);
      if (msg.type === 'GEMINI_WEB_CHECK') {
        return {
          ok: true,
          data: {
            signedIn: true,
            ready: true,
            currentModel: 'Fast',
            responseCount: tab?.url.includes('?thread=') ? 2 : 0,
            url: tab?.url,
          },
        };
      }
      if (msg.type === 'GEMINI_WEB_NEW_CHAT') {
        if (tab) tab.url = 'https://gemini.google.com/app';
        return { ok: true, data: { reset: true, url: 'https://gemini.google.com/app' } };
      }
      if (msg.type === 'GEMINI_WEB_SEND' && msg.requestId) {
        if (tab && tab.url === 'https://gemini.google.com/app') {
          tab.url = `https://gemini.google.com/app?thread=${msg.requestId}`;
        }
        const capturedUrl = tab?.url;
        setTimeout(() => {
          for (const h of messageHandlers) {
            h({
              type: 'GEMINI_WEB_DONE',
              requestId: msg.requestId,
              fullText: 'Reply from isolated tab',
              threadUrl: capturedUrl,
            });
          }
        }, 5);
        return { ok: true };
      }
      return { ok: true };
    });

    tabsCreateSpy = vi.fn(async (opts: { url: string; active?: boolean; pinned?: boolean }) => {
      const id = nextTabId++;
      const tab = {
        id,
        url: opts.url,
        status: 'complete',
        windowId: 1,
        active: Boolean(opts.active),
        pinned: Boolean(opts.pinned),
      };
      tabsById.set(id, tab);
      return tab;
    });

    tabsUpdateSpy = vi.fn(async (tabId: number, opts: { url?: string }) => {
      const tab = tabsById.get(tabId);
      if (tab && opts.url) tab.url = opts.url;
      return tab;
    });

    (globalThis as unknown as { chrome: unknown }).chrome = {
      tabs: {
        get: vi.fn(async (tabId: number) => {
          const t = tabsById.get(tabId);
          if (!t) throw new Error('Tab not found');
          return t;
        }),
        query: vi.fn(async () => Array.from(tabsById.values())),
        create: tabsCreateSpy,
        update: tabsUpdateSpy,
        sendMessage: sendMessageSpy,
        onUpdated: { addListener: vi.fn(), removeListener: vi.fn() },
      },
      scripting: {
        executeScript: vi.fn(async () => []),
      },
      storage: {
        session: {
          get: vi.fn(async (key: string) => ({ [key]: sessionStore[key] })),
          set: vi.fn(async (obj: Record<string, unknown>) => {
            Object.assign(sessionStore, obj);
          }),
        },
      },
      runtime: {
        onMessage: {
          addListener: vi.fn((fn: (msg: unknown) => void) => messageHandlers.push(fn)),
          removeListener: vi.fn((fn: (msg: unknown) => void) => {
            messageHandlers = messageHandlers.filter((h) => h !== fn);
          }),
        },
      },
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('never hijacks the user personal gemini.google.com tab and creates a dedicated pinned tab', async () => {
    const status = await ensureGeminiWebSession('https://gemini.google.com/app');
    expect(status.state).toBe('connected');
    expect(status.tabId).toBe(200);
    expect(getBridgeTabId()).toBe(200);

    // Ensure user tab 10 was never messaged or modified
    expect(sendMessageSpy.mock.calls.every(([tid]) => tid !== 10)).toBe(true);
    expect(tabsCreateSpy).toHaveBeenCalledWith({
      url: 'https://gemini.google.com/app',
      active: false,
      pinned: true,
    });
  });

  it('starts a clean chat for new conversations and navigates to saved webThreadUrl when resuming history', async () => {
    // Conversation 1
    const res1 = await streamViaGeminiWeb(
      { conversationId: 'conv_1', geminiWebUrl: 'https://gemini.google.com/app' },
      {
        apiKey: '',
        model: 'gemini-3.8-flash',
        contents: [{ role: 'user', parts: [{ text: 'First chat' }] }],
      }
    );
    const threadUrl1 = res1.webThreadUrl;
    expect(threadUrl1).toContain('?thread=');

    // Conversation 2 (fresh conversation -> must reset owned bridge tab before sending)
    const res2 = await streamViaGeminiWeb(
      { conversationId: 'conv_2', geminiWebUrl: 'https://gemini.google.com/app' },
      {
        apiKey: '',
        model: 'gemini-3.8-flash',
        contents: [{ role: 'user', parts: [{ text: 'Second chat' }] }],
      }
    );
    expect(res2.webThreadUrl).not.toBe(threadUrl1);
    expect(
      sendMessageSpy.mock.calls.some(([, m]) => (m as { type: string }).type === 'GEMINI_WEB_NEW_CHAT')
    ).toBe(true);

    // Resume Conversation 1 -> must navigate owned bridge tab (200) back to threadUrl1
    await streamViaGeminiWeb(
      {
        conversationId: 'conv_1',
        existingWebThreadUrl: threadUrl1,
        geminiWebUrl: 'https://gemini.google.com/app',
      },
      {
        apiKey: '',
        model: 'gemini-3.8-flash',
        contents: [{ role: 'user', parts: [{ text: 'Follow up in chat 1' }] }],
      }
    );

    expect(tabsUpdateSpy).toHaveBeenCalledWith(200, { url: threadUrl1 });
    expect(sendMessageSpy.mock.calls.every(([tid]) => tid !== 10)).toBe(true);
  });
});
