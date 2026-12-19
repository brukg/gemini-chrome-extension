import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runAgentTurn } from '../../src/background/agent-loop';
import {
  __resetWebClientStateForTests,
  ensureGeminiWebSession,
  listGeminiWebModels,
  renameGeminiWebChat,
  selectGeminiWebModel,
  streamViaGeminiWeb,
} from '../../src/background/gemini-web';
import { createStreamProvider } from '../../src/background/provider';
import { ALL_TOOL_DECLARATIONS } from '../../src/gemini/tools';
import { DEFAULT_SETTINGS } from '../../src/shared/storage';
import type { Conversation } from '../../src/shared/types';

function framePayload(payload: unknown): string {
  const json = JSON.stringify(payload);
  return `)]}'\n\n${json.length + 1}\n${json}\n`;
}

describe('gemini-web zero-tab background isolation', () => {
  let tabsCreateSpy: ReturnType<typeof vi.fn>;
  let fetchSpy: ReturnType<typeof vi.fn>;
  let sentPrompts: Array<{ prompt: string; metadata: unknown[]; modelHeader: string | null }> = [];
  let chatCounter = 0;

  beforeEach(() => {
    __resetWebClientStateForTests();
    sentPrompts = [];
    chatCounter = 0;

    tabsCreateSpy = vi.fn();
    fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.includes('/gemini-web') || url === 'https://gemini.google.com/app') {
        return new Response(
          `<html><script>window.WIZ_global_data={"SNlM0e":"test_at_token","cfb2h":"boq_1","FdrFJe":"sid_1","TuX5cc":"en","qKIAYe":"feeds/mcudyrk2a4khkz"};</script></html>`,
          { status: 200, headers: { 'Content-Type': 'text/html' } }
        );
      }

      if (url.includes('/batchexecute')) {
        const rpcBody: unknown[] = new Array(18).fill(null);
        rpcBody[14] = 1000;
        rpcBody[15] = [
          ['fbb127bbb056c959', 'Flash', null, null, null, null, null, null, null, 1, null, 'Fast', 'Quick', null, null, null, null, 1],
          ['9d8ca3786ebdfbea', 'Pro', null, null, null, null, null, null, null, 3, null, 'Pro', 'Deep', null, null, null, null, 3],
        ];
        return new Response(
          framePayload([['wrb.fr', 'otAQ7b', JSON.stringify(rpcBody), null, null, null, 'generic']]),
          { status: 200 }
        );
      }

      if (url.includes('/StreamGenerate')) {
        const bodyParams = new URLSearchParams(String(init?.body || ''));
        const fReq = JSON.parse(bodyParams.get('f.req') || '[]') as [null, string];
        const inner = JSON.parse(fReq[1]) as unknown[];
        const prompt = (inner[0] as unknown[])[0] as string;
        const meta = inner[2] as unknown[];
        const headersObj = (init?.headers || {}) as Record<string, string>;
        const modelHeader = headersObj['x-goog-ext-525001261-jspb'] || null;

        sentPrompts.push({ prompt, metadata: meta, modelHeader });

        const existingCid = typeof meta[0] === 'string' && meta[0] ? meta[0] : '';
        const cid = existingCid || `c_bg_${++chatCounter}`;
        const rid = `r_${chatCounter}`;
        const rcid = `rc_${chatCounter}`;

        const innerResp: unknown[] = new Array(26).fill(null);
        innerResp[1] = [cid, rid];
        innerResp[4] = [[rcid, [`Reply for ${cid}: ${prompt}`]]];

        return new Response(
          framePayload([['wrb.fr', null, JSON.stringify(innerResp)]]),
          { status: 200 }
        );
      }

      return new Response('Not found', { status: 404 });
    });

    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('chrome', {
      runtime: { id: 'ext_test_id' },
      declarativeNetRequest: {
        updateSessionRules: vi.fn(async () => {}),
      },
      tabs: {
        create: tabsCreateSpy,
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('connects, lists models, switches models, and streams without EVER creating a tab', async () => {
    const status = await ensureGeminiWebSession('https://gemini.google.com/app');
    expect(status.state).toBe('connected');
    expect(tabsCreateSpy).not.toHaveBeenCalled();

    const modelsRes = await listGeminiWebModels('https://gemini.google.com/app');
    expect(modelsRes.models.map((m) => m.name)).toEqual(['Fast', 'Pro']);

    const sel = await selectGeminiWebModel('https://gemini.google.com/app', 'Pro');
    expect(sel.selected).toBe(true);
    expect(sel.currentModel).toBe('Pro');
    expect(tabsCreateSpy).not.toHaveBeenCalled();
  });

  it('isolates conversations with independent cids and preserves metadata across turns', async () => {
    const res1 = await streamViaGeminiWeb(
      { conversationId: 'conv_1', webModel: 'Pro' },
      {
        apiKey: '',
        model: 'gemini-web',
        contents: [{ role: 'user', parts: [{ text: 'First chat turn 1' }] }],
      }
    );

    expect(res1.text).toContain('c_bg_1');
    expect(res1.webThreadUrl).toBe('https://gemini.google.com/app/bg_1');
    expect(res1.webChatMetadata?.cid).toBe('c_bg_1');
    expect(sentPrompts[0].metadata[0]).toBe('');
    expect(sentPrompts[0].modelHeader).toContain('9d8ca3786ebdfbea');

    // Second unrelated conversation starts with empty metadata -> new cid!
    const res2 = await streamViaGeminiWeb(
      { conversationId: 'conv_2', webModel: 'Fast' },
      {
        apiKey: '',
        model: 'gemini-web',
        contents: [{ role: 'user', parts: [{ text: 'Second chat turn 1' }] }],
      }
    );

    expect(res2.webChatMetadata?.cid).toBe('c_bg_2');
    expect(sentPrompts[1].metadata[0]).toBe('');

    // Continue conversation 1 using its saved webChatMetadata
    await streamViaGeminiWeb(
      {
        conversationId: 'conv_1',
        existingWebChatMetadata: res1.webChatMetadata,
        existingWebThreadUrl: res1.webThreadUrl,
      },
      {
        apiKey: '',
        model: 'gemini-web',
        contents: [{ role: 'user', parts: [{ text: 'First chat turn 2' }] }],
      }
    );

    expect(sentPrompts[2].metadata[0]).toBe('c_bg_1');
    expect(sentPrompts[2].metadata[1]).toBe('r_1');
    expect(sentPrompts[2].metadata[2]).toBe('rc_1');
    expect(tabsCreateSpy).not.toHaveBeenCalled();
  });

  it('falls back to account default model if Gemini rejects model header with error 1052', async () => {
    let callNum = 0;
    fetchSpy.mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://gemini.google.com/app') {
        return new Response(`"SNlM0e":"tok"`, { status: 200 });
      }
      if (url.includes('/batchexecute')) {
        const rpcBody: unknown[] = new Array(18).fill(null);
        rpcBody[14] = 1000;
        rpcBody[15] = [['bad_id', 'Pro', null, null, null, null, null, null, null, 3, null, 'Pro', 'Pro', null, null, null, null, 3]];
        return new Response(framePayload([['wrb.fr', 'otAQ7b', JSON.stringify(rpcBody)]]), { status: 200 });
      }
      if (url.includes('/StreamGenerate')) {
        callNum++;
        if (callNum === 1) {
          return new Response(
            framePayload([['wrb.fr', null, null, null, null, [null, null, [[null, [1052]]]]]]),
            { status: 200 }
          );
        }
        const innerResp: unknown[] = new Array(5).fill(null);
        innerResp[1] = ['c_fallback', 'r_fb'];
        innerResp[4] = [['rc_fb', ['Fallback succeeded']]];
        return new Response(framePayload([['wrb.fr', null, JSON.stringify(innerResp)]]), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    const res = await streamViaGeminiWeb(
      { conversationId: 'conv_fb', webModel: 'Pro' },
      {
        apiKey: '',
        model: 'gemini-web',
        contents: [{ role: 'user', parts: [{ text: 'Hello' }] }],
      }
    );

    expect(callNum).toBe(2);
    expect(res.text).toBe('Fallback succeeded');
    expect(tabsCreateSpy).not.toHaveBeenCalled();
  });

  it('ignores trailing BardErrorInfo (1096/1100) when valid content frames were already received', async () => {
    fetchSpy.mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://gemini.google.com/app') {
        return new Response(`"SNlM0e":"tok"`, { status: 200 });
      }
      if (url.includes('/batchexecute')) {
        const rpcBody: unknown[] = new Array(18).fill(null);
        rpcBody[14] = 1000;
        rpcBody[15] = [];
        return new Response(framePayload([['wrb.fr', 'otAQ7b', JSON.stringify(rpcBody)]]), { status: 200 });
      }
      if (url.includes('/StreamGenerate')) {
        const innerResp: unknown[] = new Array(5).fill(null);
        innerResp[1] = ['c_ok', 'r_ok'];
        innerResp[4] = [['rc_ok', ['Valid answer']]];
        return new Response(
          framePayload([
            ['wrb.fr', null, JSON.stringify(innerResp)],
            ['wrb.fr', null, null, null, null, [null, null, [[null, [1096]]]]],
          ]),
          { status: 200 }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const res = await streamViaGeminiWeb(
      { conversationId: 'conv_trailing' },
      { apiKey: '', model: 'gemini-web', contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] }
    );
    expect(res.text).toBe('Valid answer');
  });

  it('retries cleanly on empty 1100 error (refreshing session & dropping model header) and on 1061 (workspaceCompat)', async () => {
    let calls1100 = 0;
    fetchSpy.mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://gemini.google.com/app') {
        return new Response(`"SNlM0e":"tok"`, { status: 200 });
      }
      if (url.includes('/batchexecute')) {
        const rpcBody: unknown[] = new Array(18).fill(null);
        rpcBody[14] = 1000;
        rpcBody[15] = [['e6fa609c3fa255c0', 'Pro', null, null, null, null, null, null, null, 3, null, 'Pro', 'Pro', null, null, null, null, 3]];
        return new Response(framePayload([['wrb.fr', 'otAQ7b', JSON.stringify(rpcBody)]]), { status: 200 });
      }
      if (url.includes('/StreamGenerate')) {
        calls1100++;
        if (calls1100 === 1) {
          return new Response(
            framePayload([['wrb.fr', null, null, null, null, [null, null, [[null, [1100]]]]]]),
            { status: 200 }
          );
        }
        const innerResp: unknown[] = new Array(5).fill(null);
        innerResp[1] = ['c_1100_ok', 'r_1'];
        innerResp[4] = [['rc_1', ['Recovered from 1100']]];
        return new Response(framePayload([['wrb.fr', null, JSON.stringify(innerResp)]]), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    const res1100 = await streamViaGeminiWeb(
      { conversationId: 'conv_1100', webModel: 'Pro' },
      { apiKey: '', model: 'gemini-web', contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] }
    );
    expect(calls1100).toBe(2);
    expect(res1100.text).toBe('Recovered from 1100');

    __resetWebClientStateForTests();
    let calls1061 = 0;
    let sawSlot49Zero = false;
    fetchSpy.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://gemini.google.com/app') {
        return new Response(`"SNlM0e":"tok"`, { status: 200 });
      }
      if (url.includes('/batchexecute')) {
        const rpcBody: unknown[] = new Array(18).fill(null);
        rpcBody[14] = 1000;
        rpcBody[15] = [['e6fa609c3fa255c0', 'Pro', null, null, null, null, null, null, null, 3, null, 'Pro', 'Pro', null, null, null, null, 3]];
        return new Response(framePayload([['wrb.fr', 'otAQ7b', JSON.stringify(rpcBody)]]), { status: 200 });
      }
      if (url.includes('/StreamGenerate')) {
        calls1061++;
        const bodyParams = new URLSearchParams(String(init?.body || ''));
        const fReq = JSON.parse(bodyParams.get('f.req') || '[]') as [null, string];
        const inner = JSON.parse(fReq[1]) as unknown[];
        if (calls1061 === 1) {
          return new Response(
            framePayload([['wrb.fr', null, null, null, null, [null, null, [[null, [1061]]]]]]),
            { status: 200 }
          );
        }
        sawSlot49Zero = inner[49] === 0;
        const innerResp: unknown[] = new Array(5).fill(null);
        innerResp[1] = ['c_1061_ok', 'r_1'];
        innerResp[4] = [['rc_1', ['Workspace compat OK']]];
        return new Response(framePayload([['wrb.fr', null, JSON.stringify(innerResp)]]), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    const res1061 = await streamViaGeminiWeb(
      { conversationId: 'conv_1061', webModel: 'Pro' },
      { apiKey: '', model: 'gemini-web', contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] }
    );
    expect(calls1061).toBe(2);
    expect(sawSlot49Zero).toBe(true);
    expect(res1061.text).toBe('Workspace compat OK');
  });

  it('follows /u/1/app redirect and routes StreamGenerate with X-Goog-AuthUser: 1', async () => {
    let seenUrl = '';
    let seenAuthUser = '';
    fetchSpy.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://gemini.google.com/app') {
        const resp = new Response(`"SNlM0e":"tok_u1"`, { status: 200 });
        Object.defineProperty(resp, 'url', { value: 'https://gemini.google.com/u/1/app' });
        return resp;
      }
      if (url.includes('/batchexecute')) {
        const rpcBody: unknown[] = new Array(18).fill(null);
        rpcBody[14] = 1000;
        rpcBody[15] = [];
        return new Response(framePayload([['wrb.fr', 'otAQ7b', JSON.stringify(rpcBody)]]), { status: 200 });
      }
      if (url.includes('/StreamGenerate')) {
        seenUrl = url;
        seenAuthUser = ((init?.headers || {}) as Record<string, string>)['X-Goog-AuthUser'] || '';
        const innerResp: unknown[] = new Array(5).fill(null);
        innerResp[1] = ['c_u1', 'r_u1'];
        innerResp[4] = [['rc_u1', ['Account 1 OK']]];
        return new Response(framePayload([['wrb.fr', null, JSON.stringify(innerResp)]]), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    const res = await streamViaGeminiWeb(
      { conversationId: 'conv_u1' },
      { apiKey: '', model: 'gemini-web', contents: [{ role: 'user', parts: [{ text: 'Hi' }] }] }
    );
    expect(seenUrl).toContain('https://gemini.google.com/u/1/_/BardChatUi/data/assistant.lamda.BardFrontendService/StreamGenerate');
    expect(seenAuthUser).toBe('1');
    expect(res.webThreadUrl).toBe('https://gemini.google.com/u/1/app/u1');
  });

  it('keeps the exact same Gemini thread across multi-step Agent tool calls via getWebChatMetadata', async () => {
    const conv: Conversation = {
      id: 'conv_multi_step',
      title: 'Multi-step',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      mode: 'agent',
      model: 'gemini-web',
      uiMessages: [],
      apiContents: [],
    };

    const provider = createStreamProvider(
      { ...DEFAULT_SETTINGS, authProvider: 'web' },
      conv.id,
      {
        getWebThreadUrl: () => conv.webThreadUrl,
        getWebChatMetadata: () => conv.webChatMetadata,
      }
    );

    let step = 0;
    fetchSpy.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://gemini.google.com/app') {
        return new Response(`"SNlM0e":"tok"`, { status: 200 });
      }
      if (url.includes('/batchexecute')) {
        const rpcBody: unknown[] = new Array(18).fill(null);
        rpcBody[14] = 1000;
        rpcBody[15] = [];
        return new Response(framePayload([['wrb.fr', 'otAQ7b', JSON.stringify(rpcBody)]]), { status: 200 });
      }
      if (url.includes('/StreamGenerate')) {
        const bodyParams = new URLSearchParams(String(init?.body || ''));
        const fReq = JSON.parse(bodyParams.get('f.req') || '[]') as [null, string];
        const inner = JSON.parse(fReq[1]) as unknown[];
        const prompt = (inner[0] as unknown[])[0] as string;
        const meta = inner[2] as unknown[];
        sentPrompts.push({ prompt, metadata: meta, modelHeader: null });

        step++;
        const innerResp: unknown[] = new Array(5).fill(null);
        innerResp[1] = ['c_agent_thread_1', `r_${step}`];
        if (step === 1) {
          innerResp[4] = [[`rc_${step}`, ['```gemini_tool\n{"name":"read_page","args":{}}\n```']]];
        } else {
          innerResp[4] = [[`rc_${step}`, ['Clicked after reading page!']]];
        }
        return new Response(framePayload([['wrb.fr', null, JSON.stringify(innerResp)]]), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    const controller = new AbortController();
    const finalConv = await runAgentTurn(
      {
        streamGenerate: provider,
        executeTool: async () => ({ ok: true, risk: 'read', data: { tree: '[e1] button "Save"' } }),
        setOverlay: async () => {},
        saveConversation: async () => {},
      },
      {
        conversation: conv,
        userText: 'Click Save on this page',
        attachments: [],
        mode: 'agent',
        model: 'gemini-web',
        settings: DEFAULT_SETTINGS,
        activeTab: null,
        attachedTabs: [],
        signal: controller.signal,
      }
    );

    expect(step).toBe(2);
    expect(sentPrompts[0].metadata[0]).toBe('');
    expect(sentPrompts[0].prompt).toContain('AVAILABLE TOOLS:');
    expect(sentPrompts[1].metadata[0]).toBe('c_agent_thread_1');
    expect(sentPrompts[1].metadata[1]).toBe('r_1');
    expect(sentPrompts[1].metadata[2]).toBe('rc_1');
    expect(sentPrompts[1].prompt).toContain('[Tool Result: read_page]');
    expect(finalConv.webChatMetadata?.toolsBootstrapped).toBe(true);
  });

  it('bootstraps tools when switching from Ask to Agent mid-chat, reminds on Turn 2+, and rebuilds prompt on 1100 retry', async () => {
    // 1. Ask -> Agent switch (cid exists, toolsBootstrapped=false) -> must inject full AVAILABLE TOOLS
    await streamViaGeminiWeb(
      {
        conversationId: 'conv_switch',
        existingWebChatMetadata: { cid: 'c_ask_1', rid: 'r_1', rcid: 'rc_1', toolsBootstrapped: false },
      },
      {
        apiKey: '',
        model: 'gemini-web',
        tools: ALL_TOOL_DECLARATIONS,
        contents: [{ role: 'user', parts: [{ text: 'Now click the button' }] }],
      }
    );
    expect(sentPrompts[0].metadata[0]).toBe('c_ask_1');
    expect(sentPrompts[0].prompt).toContain('AVAILABLE TOOLS:');

    // 2. Subsequent Agent turn (toolsBootstrapped=true) -> includes compact Agent Mode reminder
    await streamViaGeminiWeb(
      {
        conversationId: 'conv_remind',
        existingWebChatMetadata: { cid: 'c_agent_2', rid: 'r_2', rcid: 'rc_2', toolsBootstrapped: true },
      },
      {
        apiKey: '',
        model: 'gemini-web',
        tools: ALL_TOOL_DECLARATIONS,
        contents: [{ role: 'user', parts: [{ text: 'Click Domains tab' }] }],
      }
    );
    expect(sentPrompts[1].prompt).toContain('[Agent Mode Active - Live Browser Tools Enabled]');

    // 3. 1100 retry that clears activeMetadata -> rebuilds prompt WITH full AVAILABLE TOOLS!
    let retryCount = 0;
    const retryPrompts: string[] = [];
    fetchSpy.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://gemini.google.com/app') {
        return new Response(`"SNlM0e":"tok"`, { status: 200 });
      }
      if (url.includes('/batchexecute')) {
        const rpcBody: unknown[] = new Array(18).fill(null);
        rpcBody[14] = 1000;
        rpcBody[15] = [];
        return new Response(framePayload([['wrb.fr', 'otAQ7b', JSON.stringify(rpcBody)]]), { status: 200 });
      }
      if (url.includes('/StreamGenerate')) {
        retryCount++;
        const bodyParams = new URLSearchParams(String(init?.body || ''));
        const fReq = JSON.parse(bodyParams.get('f.req') || '[]') as [null, string];
        const inner = JSON.parse(fReq[1]) as unknown[];
        retryPrompts.push((inner[0] as unknown[])[0] as string);
        if (retryCount === 1) {
          return new Response(
            framePayload([['wrb.fr', null, null, null, null, [null, null, [[null, [1100]]]]]]),
            { status: 200 }
          );
        }
        const innerResp: unknown[] = new Array(5).fill(null);
        innerResp[1] = ['c_fresh_after_1100', 'r_1'];
        innerResp[4] = [['rc_1', ['Recovered with tools!']]];
        return new Response(framePayload([['wrb.fr', null, JSON.stringify(innerResp)]]), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    await streamViaGeminiWeb(
      {
        conversationId: 'conv_retry_tools',
        existingWebChatMetadata: { cid: 'c_old', rid: 'r_old', rcid: 'rc_old', toolsBootstrapped: true },
      },
      {
        apiKey: '',
        model: 'gemini-web',
        tools: ALL_TOOL_DECLARATIONS,
        contents: [
          {
            role: 'user',
            parts: [{ functionResponse: { id: '1', name: 'read_page', response: { ok: true } } }],
          },
        ],
      }
    );
    expect(retryCount).toBe(2);
    expect(retryPrompts[0]).not.toContain('AVAILABLE TOOLS:');
    expect(retryPrompts[1]).toContain('AVAILABLE TOOLS:');
    expect(retryPrompts[1]).toContain('[Tool Result: read_page]');
  });

  it('renames Gemini web chats via MUAZcd, retries on 401, and never throws on HTTP 500', async () => {
    let renameCalls = 0;
    let lastFreq: string | null = null;
    fetchSpy.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://gemini.google.com/app') {
        return new Response(`"SNlM0e":"tok_rename"`, { status: 200 });
      }
      if (url.includes('rpcids=MUAZcd')) {
        renameCalls++;
        const params = new URLSearchParams(String(init?.body || ''));
        lastFreq = params.get('f.req');
        if (renameCalls === 1) {
          return new Response('Unauthorized', { status: 401 });
        }
        if (renameCalls === 3) {
          return new Response('Server error', { status: 500 });
        }
        return new Response(
          framePayload([
            [
              'wrb.fr',
              'MUAZcd',
              JSON.stringify([null, ['c_abc123', '[Panel] Hello world']]),
              null,
              null,
              null,
              'generic',
            ],
          ]),
          { status: 200 }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const okRes = await renameGeminiWebChat({ cid: 'abc123', title: '[Panel] Hello world' });
    expect(okRes).toEqual({
      ok: true,
      conversationId: 'c_abc123',
      title: '[Panel] Hello world',
    });
    expect(renameCalls).toBe(2);
    const outer = JSON.parse(lastFreq || '[]') as [[[string, string]]];
    expect(outer[0][0][0]).toBe('MUAZcd');
    expect(JSON.parse(outer[0][0][1])).toEqual([
      null,
      [['title']],
      ['c_abc123', '[Panel] Hello world'],
    ]);

    const failRes = await renameGeminiWebChat({ cid: 'abc123', title: '[Panel] Hello world' });
    expect(failRes).toEqual({ ok: false });
  });

  it('preserves syncedWebTitle across turns with the same cid and clears it when cid changes', async () => {
    const conv: Conversation = {
      id: 'conv_sync_title',
      title: 'Initial chat',
      createdAt: 1,
      updatedAt: 1,
      mode: 'ask',
      model: 'gemini-web',
      webChatMetadata: {
        cid: 'c_same_id',
        rid: 'r_1',
        rcid: 'rc_1',
        syncedWebTitle: '[Panel] Initial chat',
      },
      uiMessages: [],
      apiContents: [],
    };

    let nextCid = 'c_same_id';
    const provider = createStreamProvider(
      { ...DEFAULT_SETTINGS, authProvider: 'web' },
      conv.id,
      { getWebChatMetadata: () => conv.webChatMetadata }
    );

    fetchSpy.mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://gemini.google.com/app') {
        return new Response(`"SNlM0e":"tok_sync"`, { status: 200 });
      }
      if (url.includes('/batchexecute')) {
        const rpcBody: unknown[] = new Array(18).fill(null);
        rpcBody[14] = 1000;
        rpcBody[15] = [];
        return new Response(framePayload([['wrb.fr', 'otAQ7b', JSON.stringify(rpcBody)]]), { status: 200 });
      }
      if (url.includes('/StreamGenerate')) {
        const innerResp: unknown[] = new Array(5).fill(null);
        innerResp[1] = [nextCid, 'r_2'];
        innerResp[4] = [['rc_2', ['Answer']]];
        return new Response(framePayload([['wrb.fr', null, JSON.stringify(innerResp)]]), { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    });

    await runAgentTurn(
      {
        streamGenerate: provider,
        executeTool: async () => ({ ok: true, risk: 'read' }),
        setOverlay: async () => {},
        saveConversation: async () => {},
      },
      {
        conversation: conv,
        userText: 'Turn 2',
        attachments: [],
        mode: 'ask',
        model: 'gemini-web',
        settings: DEFAULT_SETTINGS,
        activeTab: null,
        attachedTabs: [],
        signal: new AbortController().signal,
      }
    );
    expect(conv.webChatMetadata?.syncedWebTitle).toBe('[Panel] Initial chat');

    nextCid = 'c_different_id';
    await runAgentTurn(
      {
        streamGenerate: provider,
        executeTool: async () => ({ ok: true, risk: 'read' }),
        setOverlay: async () => {},
        saveConversation: async () => {},
      },
      {
        conversation: conv,
        userText: 'Turn 3',
        attachments: [],
        mode: 'ask',
        model: 'gemini-web',
        settings: DEFAULT_SETTINGS,
        activeTab: null,
        attachedTabs: [],
        signal: new AbortController().signal,
      }
    );
    expect(conv.webChatMetadata?.syncedWebTitle).toBeUndefined();
  });
});
