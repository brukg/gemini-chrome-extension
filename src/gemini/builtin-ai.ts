import type { StreamGenerateCallbacks, StreamGenerateParams, StreamGenerateResult } from './client';
import { buildWebAgentBootstrapPrompt, formatWebToolResultPrompt, parseWebToolResponse } from './web-protocol';
import type { GeminiContent, GeminiPart } from '../shared/types';

interface LanguageModelSessionLike {
  prompt(input: string, options?: { signal?: AbortSignal }): Promise<string>;
  promptStreaming?(input: string, options?: { signal?: AbortSignal }): AsyncIterable<string>;
  destroy?(): void;
}

interface LanguageModelFactoryLike {
  availability?(options?: unknown): Promise<string>;
  capabilities?(): Promise<{ available?: string }>;
  create(options?: { systemPrompt?: string; signal?: AbortSignal }): Promise<LanguageModelSessionLike>;
}

function getLanguageModelFactory(): LanguageModelFactoryLike | null {
  const g = globalThis as unknown as {
    LanguageModel?: LanguageModelFactoryLike;
    ai?: { languageModel?: LanguageModelFactoryLike };
  };
  return g.LanguageModel ?? g.ai?.languageModel ?? null;
}

export async function checkBuiltinAiAvailability(): Promise<{
  available: boolean;
  status: string;
}> {
  const factory = getLanguageModelFactory();
  if (!factory) {
    return { available: false, status: 'unavailable' };
  }
  try {
    if (typeof factory.availability === 'function') {
      const status = await factory.availability();
      return {
        available: status === 'readily' || status === 'available' || status === 'downloadable' || status === 'after-download',
        status,
      };
    }
    if (typeof factory.capabilities === 'function') {
      const caps = await factory.capabilities();
      const status = caps.available || 'no';
      return {
        available: status === 'readily' || status === 'after-download',
        status,
      };
    }
  } catch {
    return { available: false, status: 'error' };
  }
  return { available: false, status: 'unavailable' };
}

function serializeContentsToPrompt(contents: GeminiContent[]): string {
  const lines: string[] = [];
  for (const turn of contents) {
    const label = turn.role === 'model' ? 'Assistant' : 'User';
    const textParts: string[] = [];
    const toolResults = [];
    for (const part of turn.parts) {
      if (part.text) textParts.push(part.text);
      if (part.functionCall) {
        textParts.push(
          `\`\`\`gemini_tool\n${JSON.stringify({ name: part.functionCall.name, args: part.functionCall.args })}\n\`\`\``
        );
      }
      if (part.functionResponse) {
        toolResults.push({
          name: part.functionResponse.name,
          response: part.functionResponse.response,
        });
      }
    }
    if (toolResults.length > 0) {
      lines.push(`${label}:\n${formatWebToolResultPrompt(toolResults)}`);
    } else if (textParts.length > 0) {
      lines.push(`${label}:\n${textParts.join('\n')}`);
    }
  }
  return lines.join('\n\n');
}

export async function streamBuiltinAi(
  params: StreamGenerateParams,
  callbacks: StreamGenerateCallbacks = {},
  signal?: AbortSignal
): Promise<StreamGenerateResult> {
  const factory = getLanguageModelFactory();
  if (!factory) {
    throw new Error(
      'Chrome Built-in AI (Gemini Nano) is not enabled in this Chrome browser. Switch to Signed-in Gemini Web or Gemini API Key in Settings.'
    );
  }

  const avail = await checkBuiltinAiAvailability();
  if (!avail.available) {
    throw new Error(
      `Chrome Built-in AI status is "${avail.status}". Switch to Signed-in Gemini Web or enable Chrome Prompt API flags.`
    );
  }

  const systemPrompt =
    params.tools && params.tools.length > 0
      ? buildWebAgentBootstrapPrompt(params.tools, params.systemPrompt || '')
      : params.systemPrompt || '';

  const session = await factory.create({ systemPrompt, signal });
  try {
    const promptInput = serializeContentsToPrompt(params.contents);
    let fullText = '';

    if (typeof session.promptStreaming === 'function') {
      let previous = '';
      for await (const chunk of session.promptStreaming(promptInput, { signal })) {
        // Chrome promptStreaming can yield cumulative or delta strings depending on version
        const delta = chunk.startsWith(previous) ? chunk.slice(previous.length) : chunk;
        previous = chunk.startsWith(previous) ? chunk : previous + chunk;
        fullText += delta;
      }
    } else {
      fullText = await session.prompt(promptInput, { signal });
    }

    const parsed =
      params.tools && params.tools.length > 0
        ? parseWebToolResponse(fullText)
        : { cleanText: fullText, functionCalls: [] };

    if (parsed.cleanText) {
      callbacks.onTextDelta?.(parsed.cleanText);
    }
    for (const fc of parsed.functionCalls) {
      callbacks.onFunctionCall?.(fc);
    }

    const rawModelParts: GeminiPart[] = [];
    if (parsed.cleanText) rawModelParts.push({ text: parsed.cleanText });
    for (const fc of parsed.functionCalls) {
      rawModelParts.push({ functionCall: fc });
    }

    return {
      rawModelParts,
      functionCalls: parsed.functionCalls,
      text: parsed.cleanText,
      thought: '',
      finishReason: 'STOP',
    };
  } finally {
    session.destroy?.();
  }
}
