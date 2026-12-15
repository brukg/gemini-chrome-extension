import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetWebClientStateForTests,
  ensureGeminiWebSession,
  listGeminiWebModels,
  selectGeminiWebModel,
  streamViaGeminiWeb,
} from '../../src/background/gemini-web';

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
});
