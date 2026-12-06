import { afterEach, describe, expect, it, vi } from 'vitest';
import { listModels, streamGenerateContent, validateConnection } from '../../src/gemini/client';

function sseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('gemini client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('parses chunked SSE thoughts, text, usage, and preserves thoughtSignature on functionCall', async () => {
    let capturedHeaders: Record<string, string> = {};
    let capturedUrl = '';

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      return sseResponse([
        'data: {"candidates":[{"content":{"role":"model","parts":[{"thought":true,"text":"Plan"}]}}]}\n\n',
        'data: {"candidates":[{"content":{"role":"model","parts":[{"thought":true,"text":" step 1"}]}}]}\n',
        '\ndata: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"id":"call_1","name":"read_page","args":{}},"thoughtSignature":"SIG_ABC_123"}]}}],"usageMetadata":{"totalTokenCount":42}}\n\n',
        'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Done!"}]},"finishReason":"STOP"}]}\n\n',
      ]);
    });

    let thoughts = '';
    let texts = '';
    const calls: string[] = [];

    const result = await streamGenerateContent(
      {
        apiKey: 'test-key-99',
        baseUrl: 'https://mock.gemini.local/',
        model: 'gemini-3.8-flash',
        contents: [{ role: 'user', parts: [{ text: 'hi' }] }],
        thinkingLevel: 'medium',
      },
      {
        onThoughtDelta: (d) => {
          thoughts += d;
        },
        onTextDelta: (d) => {
          texts += d;
        },
        onFunctionCall: (c) => calls.push(c.name),
      }
    );

    expect(capturedUrl).toBe(
      'https://mock.gemini.local/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse'
    );
    expect(capturedHeaders['x-goog-api-key']).toBe('test-key-99');
    expect(thoughts).toBe('Plan step 1');
    expect(texts).toBe('Done!');
    expect(calls).toEqual(['read_page']);
    expect(result.usage?.totalTokenCount).toBe(42);
    expect(result.functionCalls).toEqual([{ id: 'call_1', name: 'read_page', args: {} }]);

    const fcPart = result.rawModelParts.find((p) => p.functionCall);
    expect(fcPart?.thoughtSignature).toBe('SIG_ABC_123');
    expect(fcPart?.functionCall?.id).toBe('call_1');
  });

  it('retries automatically without thinkingConfig if model returns HTTP 400 for thinking', async () => {
    const requestBodies: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const body = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      requestBodies.push(body);
      if (requestBodies.length === 1) {
        return new Response(
          JSON.stringify({ error: { message: 'thinkingConfig is not supported for this model' } }),
          { status: 400 }
        );
      }
      return sseResponse([
        'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Retried OK"}]},"finishReason":"STOP"}]}\n\n',
      ]);
    });

    const result = await streamGenerateContent({
      apiKey: 'key',
      model: 'gemini-3.5-flash-lite',
      contents: [{ role: 'user', parts: [{ text: 'hello' }] }],
      thinkingLevel: 'high',
    });

    expect(requestBodies).toHaveLength(2);
    expect((requestBodies[0].generationConfig as Record<string, unknown>).thinkingConfig).toBeDefined();
    expect((requestBodies[1].generationConfig as Record<string, unknown>).thinkingConfig).toBeUndefined();
    expect(result.text).toBe('Retried OK');
  });

  it('lists generateContent-capable models and validates connection', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            models: [
              {
                name: 'models/gemini-4-carbon',
                displayName: 'Gemini 4 Carbon',
                supportedGenerationMethods: ['generateContent'],
              },
              {
                name: 'models/embedding-001',
                displayName: 'Embedding',
                supportedGenerationMethods: ['embedContent'],
              },
            ],
          }),
          { status: 200 }
        )
    );

    const models = await listModels('abc', 'https://mock.local');
    expect(models).toHaveLength(1);
    expect(models[0].id).toBe('gemini-4-carbon');

    const check = await validateConnection('abc', 'https://mock.local');
    expect(check.ok).toBe(true);
    expect(check.models[0].name).toBe('Gemini 4 Carbon');
  });
});
