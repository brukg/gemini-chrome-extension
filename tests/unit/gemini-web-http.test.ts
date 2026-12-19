import { describe, expect, it } from 'vitest';
import {
  buildModelSelectionHeaders,
  buildRenameChatRequest,
  buildStreamGenerateRequest,
  computeAccountCapacity,
  computeSapisidHash,
  extractJsonFrames,
  extractStreamErrorCode,
  formatPrefixedWebChatTitle,
  GEMINI_RENAME_CHAT_RPC_ID,
  GeminiStreamFrameParser,
  getJspbField,
  normalizeGeminiCid,
  parseCandidateData,
  parseInitPageHtml,
  parseRenameChatResponse,
  parseUserStatusRpc,
  resolveGeminiEndpoints,
  resolveWebModel,
} from '../../src/gemini/web-http';

function frameLine(payload: unknown): string {
  const json = JSON.stringify(payload);
  return `${json.length + 1}\n${json}\n`;
}

describe('gemini web-http protocol & parsers', () => {
  it('resolves endpoints for default, multi-account /u/N, and custom URLs', () => {
    const def = resolveGeminiEndpoints('https://gemini.google.com/app');
    expect(def.authUser).toBe(0);
    expect(def.refererUrl).toBe('https://gemini.google.com/app');
    expect(def.batchExecUrl).toBe('https://gemini.google.com/_/BardChatUi/data/batchexecute');
    expect(def.streamGenerateUrl).toBe(
      'https://gemini.google.com/_/BardChatUi/data/assistant.lamda.BardFrontendService/StreamGenerate'
    );
    expect(def.uploadUrl).toBe('https://push.clients6.google.com/upload/');
    expect(def.threadUrlForCid('c_abc123')).toBe('https://gemini.google.com/app/abc123');

    const multi = resolveGeminiEndpoints('https://gemini.google.com/u/2/app');
    expect(multi.authUser).toBe(2);
    expect(multi.refererUrl).toBe('https://gemini.google.com/u/2/app');
    expect(multi.batchExecUrl).toBe(
      'https://gemini.google.com/u/2/_/BardChatUi/data/batchexecute'
    );
    expect(multi.uploadUrl).toBe('https://push.clients6.google.com/upload/?authuser=2');
    expect(multi.threadUrlForCid('c_xyz789')).toBe('https://gemini.google.com/u/2/app/xyz789');

    const local = resolveGeminiEndpoints('http://127.0.0.1:4321/gemini-web');
    expect(local.uploadUrl).toBe('http://127.0.0.1:4321/upload');
  });

  it('parses SNlM0e, cfb2h, FdrFJe, TuX5cc, and qKIAYe from init HTML and detects login redirects', () => {
    const redirected = parseInitPageHtml('<html></html>', 'https://accounts.google.com/v3/signin');
    expect(redirected.signedIn).toBe(false);
    expect(redirected.reason).toBe('accounts_login_redirect');

    const missing = parseInitPageHtml('<html><body>Sign in</body></html>', 'https://gemini.google.com/app');
    expect(missing.signedIn).toBe(false);
    expect(missing.reason).toBe('missing_access_token');

    const valid = parseInitPageHtml(
      `<script>window.WIZ_global_data = {"SNlM0e":"tok_123","cfb2h":"boq_bard","FdrFJe":"sid_456","TuX5cc":"en-US","qKIAYe":"feeds/custom","Ylro7b":"pctx_abc"};</script>`,
      'https://gemini.google.com/app'
    );
    expect(valid).toEqual({
      signedIn: true,
      accessToken: 'tok_123',
      buildLabel: 'boq_bard',
      sessionId: 'sid_456',
      language: 'en-US',
      pushId: 'feeds/custom',
      pctx: 'pctx_abc',
    });
  });

  it('incrementally parses length-prefixed Google rt=c frames across fragmented chunks', () => {
    const f1 = [['wrb.fr', null, JSON.stringify([null, ['c_1', 'r_1'], null, null, [['rc_1', ['Hello 🌍']]]])]];
    const f2 = [['wrb.fr', null, JSON.stringify([null, ['c_1', 'r_1'], null, null, [['rc_1', ['Hello 🌍 world']]]])]];
    const fullStream = `)]}'\n\n${frameLine(f1)}${frameLine(f2)}`;

    const parser = new GeminiStreamFrameParser();
    const collected: unknown[] = [];
    // Feed in tiny 7-char chunks to test boundary handling + multi-byte emoji
    for (let i = 0; i < fullStream.length; i += 7) {
      collected.push(...parser.feed(fullStream.slice(i, i + 7)));
    }
    collected.push(...parser.flush());

    expect(collected).toHaveLength(2);
    expect(extractJsonFrames(fullStream)).toHaveLength(2);
  });

  it('computes account capacity and parses otAQ7b model registry', () => {
    expect(computeAccountCapacity([], [])).toEqual({ capacity: 1, capacityField: 12 });
    expect(computeAccountCapacity([8], [])).toEqual({ capacity: 2, capacityField: 12 });
    expect(computeAccountCapacity([], [115])).toEqual({ capacity: 4, capacityField: 12 });
    expect(computeAccountCapacity([21], [])).toEqual({ capacity: 1, capacityField: 13 });

    const rpcBody: unknown[] = new Array(18).fill(null);
    rpcBody[14] = 1000;
    rpcBody[15] = [
      ['56fdd199312815e2', 'Flash', null, null, null, null, null, null, null, 1, null, 'Fast', 'Answers quickly', null, null, null, null, 1],
      ['e6fa609c3fa255c0', 'Pro', null, null, null, null, null, null, null, 3, null, 'Pro', 'Advanced reasoning', null, null, null, null, 3],
    ];
    rpcBody[16] = [8];
    rpcBody[17] = [19];

    const raw = `)]}'\n\n${frameLine([['wrb.fr', 'otAQ7b', JSON.stringify(rpcBody), null, null, null, 'generic']])}`;
    const status = parseUserStatusRpc(raw);
    expect(status.unauthenticated).toBe(false);
    expect(status.models).toHaveLength(2);
    expect(status.models[0]).toMatchObject({
      id: '56fdd199312815e2',
      name: 'Fast',
      capacity: 2,
      modelNumber: 1,
    });

    const pro = resolveWebModel(status.models, 'pro');
    expect(pro?.id).toBe('e6fa609c3fa255c0');
    const hdrs = buildModelSelectionHeaders(pro, 'model-uuid-1', false);
    expect(hdrs.modelNumber).toBe(3);
    const parsedHeader = JSON.parse(hdrs.headers['x-goog-ext-525001261-jspb']) as unknown[];
    expect(parsedHeader).toHaveLength(17);
    expect(parsedHeader[4]).toBe('e6fa609c3fa255c0');
    expect(parsedHeader[11]).toBe(1);
    expect(parsedHeader[14]).toBe(3);
    expect(parsedHeader[15]).toBe(1);
    expect(parsedHeader[16]).toBe('model-uuid-1');
  });

  it('computes SAPISIDHASH and builds 99-slot StreamGenerate requests', async () => {
    const hash = await computeSapisidHash('my_sapisid', 'https://gemini.google.com', 1700000000);
    expect(hash).toMatch(/^SAPISIDHASH 1700000000_[0-9a-f]{40}$/);

    const endpoints = resolveGeminiEndpoints('https://gemini.google.com/app');

    const fresh = buildStreamGenerateRequest({
      endpoints,
      prompt: 'Hello fresh',
      uploadedFiles: [{ uploadId: '/contrib_service/img1', fileName: 'pic.png', mimeType: 'image/png' }],
      model: { id: 'e6fa609c3fa255c0', name: 'Pro', modelId: 'e6fa609c3fa255c0', modelNumber: 3 },
      accessToken: 'tok',
      language: 'en',
      reqId: 10000,
      clientSessionUuid: 'S1',
      modelHeaderUuid: 'm-uuid',
      requestUuid: 'r-uuid',
      authHeader: hash,
    });
    expect(fresh.url).not.toContain('f.sid=');
    expect(fresh.headers.Authorization).toBe(hash);
    expect(fresh.headers['X-Goog-AuthUser']).toBe('0');

    const freshOuter = JSON.parse(fresh.body.get('f.req') || '[]') as [null, string];
    const freshInner = JSON.parse(freshOuter[1]) as unknown[];
    expect(freshInner).toHaveLength(99);
    expect(freshInner[0]).toEqual([
      'Hello fresh',
      0,
      null,
      [[['/contrib_service/img1', 1, null, 'image/png'], 'pic.png', null, null, null, null, null, null, [0]]],
      null,
      null,
      0,
    ]);
    expect(freshInner[2]).toEqual(['', '', '', null, null, null, null, null, null, '']);
    expect(freshInner[6]).toEqual([0]);
    expect(freshInner[17]).toEqual([[0]]);
    expect(freshInner[49]).toBe(40);
    expect(freshInner[79]).toBe(3);

    const cont = buildStreamGenerateRequest({
      endpoints,
      prompt: 'Follow up',
      existingMetadata: { cid: 'c_123', rid: 'r_456', rcid: 'rc_789', contextStr: 'ctx_1', turnIndex: 2 },
      model: { id: 'e6fa609c3fa255c0', name: 'Pro', modelId: 'e6fa609c3fa255c0', modelNumber: 3 },
      accessToken: 'tok',
      language: 'en',
      reqId: 110000,
      clientSessionUuid: 'S1',
      requestUuid: 'R2',
      workspaceCompat: true,
    });
    const contOuter = JSON.parse(cont.body.get('f.req') || '[]') as [null, string];
    const contInner = JSON.parse(contOuter[1]) as unknown[];
    expect(contInner[2]).toEqual(['c_123', 'r_456', 'rc_789', null, null, null, null, null, null, 'ctx_1']);
    expect(contInner[17]).toEqual([[2]]);
    expect(contInner[49]).toBe(0);
  });

  it('parses candidate text, thoughts, generated images (positional & sparse), and error codes', () => {
    const richBlock: unknown[] = new Array(8).fill(null);
    richBlock[7] = [[[[null, null, null, [null, null, 'A cat', 'https://lh3.googleusercontent.com/img1.png']]]]];

    const cand: unknown[] = new Array(38).fill(null);
    cand[0] = 'rc_abc';
    cand[1] = ['Here is your image:\nhttps://googleusercontent.com/image_generation_content/0\nDone!'];
    cand[12] = richBlock;
    cand[37] = [['Step 1: sketch cat']];

    const parsed = parseCandidateData(cand);
    expect(parsed.rcid).toBe('rc_abc');
    expect(parsed.text).toBe('Here is your image:\nDone!');
    expect(parsed.thought).toBe('Step 1: sketch cat');
    expect(parsed.generatedImages).toEqual([
      { url: 'https://lh3.googleusercontent.com/img1.png', alt: 'A cat' },
    ]);

    // Sparse JSPB bundle lookup
    const sparse = [null, { '8': [[[[null, null, null, [null, null, 'Sparse', 'https://lh3.googleusercontent.com/sparse.png']]]]] }];
    expect(getJspbField(sparse, 7)).toBeTruthy();

    expect(extractStreamErrorCode(['wrb.fr', null, null, null, null, [null, null, [[null, [1052]]]]])).toBe(1052);
  });

  it('formats prefixed titles, builds MUAZcd rename requests, and parses rename responses', () => {
    expect(normalizeGeminiCid('abc123')).toBe('c_abc123');
    expect(normalizeGeminiCid('c_abc123')).toBe('c_abc123');
    expect(normalizeGeminiCid('   ')).toBe('');

    expect(formatPrefixedWebChatTitle('  Revenue   report ', '[Panel]')).toBe(
      '[Panel] Revenue report'
    );
    expect(formatPrefixedWebChatTitle('[panel] Already prefixed', '[Panel]')).toBe(
      '[panel] Already prefixed'
    );
    expect(formatPrefixedWebChatTitle('Something', '   ')).toBeNull();
    expect(formatPrefixedWebChatTitle('A'.repeat(120), '[Panel]', 40)?.length).toBeLessThanOrEqual(40);

    const endpoints = resolveGeminiEndpoints('https://gemini.google.com/app');
    const req = buildRenameChatRequest({
      endpoints,
      cid: 'e314bf90da4c7254',
      title: '[Panel] TP-Link password',
      accessToken: 'tok_xyz',
      buildLabel: 'boq_1',
      sessionId: 'sid_1',
      language: 'en',
      reqId: 10000,
      clientSessionUuid: 'uuid-1',
    });

    const parsedUrl = new URL(req.url);
    expect(parsedUrl.searchParams.get('rpcids')).toBe(GEMINI_RENAME_CHAT_RPC_ID);
    const outer = JSON.parse(req.body.get('f.req') || '[]') as [[[string, string, null, string]]];
    expect(outer[0][0][0]).toBe('MUAZcd');
    expect(JSON.parse(outer[0][0][1])).toEqual([
      null,
      [['title']],
      ['c_e314bf90da4c7254', '[Panel] TP-Link password'],
    ]);

    const validResp = `)]}'\n\n${frameLine([
      [
        'wrb.fr',
        'MUAZcd',
        JSON.stringify([null, ['c_e314bf90da4c7254', '[Panel] TP-Link password']]),
        null,
        null,
        null,
        'generic',
      ],
    ])}`;
    expect(parseRenameChatResponse(validResp)).toEqual({
      ok: true,
      conversationId: 'c_e314bf90da4c7254',
      title: '[Panel] TP-Link password',
    });

    const wrongRpcResp = `)]}'\n\n${frameLine([
      ['wrb.fr', 'otAQ7b', JSON.stringify([null, ['c_1', 'Wrong']]), null, null, null, 'generic'],
    ])}`;
    expect(parseRenameChatResponse(wrongRpcResp)).toEqual({ ok: false });
    expect(parseRenameChatResponse('not json')).toEqual({ ok: false });
  });
});
