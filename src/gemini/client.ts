import { DEFAULT_BASE_URL, normalizeModelId } from '../shared/models';
import type {
  GeminiContent,
  GeminiFunctionCall,
  GeminiFunctionDeclaration,
  GeminiPart,
  GeminiUsageMetadata,
  ModelOption,
  ThinkingLevel,
  WebChatMetadata,
} from '../shared/types';

export interface StreamGenerateParams {
  apiKey: string;
  baseUrl?: string;
  model: string;
  contents: GeminiContent[];
  systemPrompt?: string;
  tools?: GeminiFunctionDeclaration[];
  thinkingLevel?: ThinkingLevel;
  temperature?: number;
  remainingSteps?: number;
}

export interface StreamGenerateCallbacks {
  onTextDelta?: (delta: string) => void;
  onThoughtDelta?: (delta: string) => void;
  onFunctionCall?: (call: GeminiFunctionCall) => void;
  onUsage?: (usage: GeminiUsageMetadata) => void;
}

export interface StreamGenerateResult {
  rawModelParts: GeminiPart[];
  functionCalls: GeminiFunctionCall[];
  text: string;
  thought: string;
  finishReason?: string;
  usage?: GeminiUsageMetadata;
  generatedImages?: Array<{ url: string; alt?: string }>;
  webThreadUrl?: string;
  webChatMetadata?: WebChatMetadata;
}

interface RawGeminiSseChunk {
  candidates?: Array<{
    content?: {
      role?: string;
      parts?: GeminiPart[];
    };
    finishReason?: string;
  }>;
  usageMetadata?: GeminiUsageMetadata;
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

function cleanBaseUrl(baseUrl?: string): string {
  const raw = (baseUrl || DEFAULT_BASE_URL).trim();
  return raw.replace(/\/+$/, '');
}

function clonePart(part: GeminiPart): GeminiPart {
  return structuredClone(part);
}

function mergeIncomingPart(rawModelParts: GeminiPart[], incoming: GeminiPart): void {
  if (incoming.functionCall) {
    rawModelParts.push(clonePart(incoming));
    return;
  }

  if (incoming.thought && typeof incoming.text === 'string') {
    const last = rawModelParts[rawModelParts.length - 1];
    const canMerge =
      last &&
      last.thought === true &&
      typeof last.text === 'string' &&
      !last.functionCall &&
      (!last.thoughtSignature || !incoming.thoughtSignature || last.thoughtSignature === incoming.thoughtSignature);
    if (canMerge) {
      last.text += incoming.text;
      if (incoming.thoughtSignature) {
        last.thoughtSignature = incoming.thoughtSignature;
      }
      return;
    }
    rawModelParts.push(clonePart(incoming));
    return;
  }

  if (typeof incoming.text === 'string' && !incoming.inlineData) {
    const last = rawModelParts[rawModelParts.length - 1];
    const canMerge =
      last &&
      !last.thought &&
      !last.functionCall &&
      !last.inlineData &&
      typeof last.text === 'string' &&
      (!last.thoughtSignature || !incoming.thoughtSignature || last.thoughtSignature === incoming.thoughtSignature);
    if (canMerge) {
      last.text += incoming.text;
      if (incoming.thoughtSignature) {
        last.thoughtSignature = incoming.thoughtSignature;
      }
      return;
    }
    rawModelParts.push(clonePart(incoming));
    return;
  }

  // Fallback: e.g. standalone thoughtSignature or inlineData
  if (incoming.thoughtSignature && !incoming.text && !incoming.functionCall && rawModelParts.length > 0) {
    const last = rawModelParts[rawModelParts.length - 1];
    if (!last.thoughtSignature) {
      last.thoughtSignature = incoming.thoughtSignature;
      return;
    }
  }

  rawModelParts.push(clonePart(incoming));
}

function buildRequestBody(params: StreamGenerateParams, includeThinking: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {
    contents: params.contents,
  };

  if (params.systemPrompt && params.systemPrompt.trim()) {
    body.systemInstruction = {
      parts: [{ text: params.systemPrompt }],
    };
  }

  if (params.tools && params.tools.length > 0) {
    body.tools = [{ functionDeclarations: params.tools }];
  }

  const generationConfig: Record<string, unknown> = {
    temperature: params.temperature ?? 0.7,
  };

  if (includeThinking && params.thinkingLevel && params.thinkingLevel !== 'off') {
    generationConfig.thinkingConfig = {
      includeThoughts: true,
      thinkingLevel: params.thinkingLevel,
    };
  }

  body.generationConfig = generationConfig;
  return body;
}

async function parseErrorMessage(response: Response): Promise<string> {
  const text = await response.text().catch(() => '');
  if (!text) {
    return `Gemini API returned HTTP ${response.status} (${response.statusText})`;
  }
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string; status?: string } };
    if (parsed.error?.message) {
      return `${parsed.error.message} (HTTP ${response.status})`;
    }
  } catch {
    // plain text fallback
  }
  return `${text.slice(0, 300)} (HTTP ${response.status})`;
}

function extractSsePayloads(buffer: string): { events: string[]; rest: string } {
  const normalized = buffer.replace(/\r\n/g, '\n');
  const blocks = normalized.split('\n\n');
  const rest = blocks.pop() ?? '';
  const events: string[] = [];

  for (const block of blocks) {
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    if (dataLines.length > 0) {
      events.push(dataLines.join('\n'));
    }
  }

  return { events, rest };
}

export async function streamGenerateContent(
  params: StreamGenerateParams,
  callbacks: StreamGenerateCallbacks = {},
  signal?: AbortSignal
): Promise<StreamGenerateResult> {
  if (!params.apiKey?.trim()) {
    throw new Error('Gemini API key is required.');
  }

  const baseUrl = cleanBaseUrl(params.baseUrl);
  const modelId = normalizeModelId(params.model);
  const url = `${baseUrl}/v1beta/models/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse`;

  const tryThinking = Boolean(params.thinkingLevel && params.thinkingLevel !== 'off');
  let response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': params.apiKey.trim(),
    },
    body: JSON.stringify(buildRequestBody(params, tryThinking)),
    signal,
  });

  if (!response.ok && response.status === 400 && tryThinking) {
    const errorMsg = await parseErrorMessage(response);
    if (/thinking|thinkingConfig|thinkingLevel/i.test(errorMsg)) {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': params.apiKey.trim(),
        },
        body: JSON.stringify(buildRequestBody(params, false)),
        signal,
      });
    } else {
      throw new Error(errorMsg);
    }
  }

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  if (!response.body) {
    throw new Error('Gemini API response body stream was empty.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let text = '';
  let thought = '';
  let finishReason: string | undefined;
  let usage: GeminiUsageMetadata | undefined;
  const rawModelParts: GeminiPart[] = [];
  const functionCalls: GeminiFunctionCall[] = [];

  const handleEventPayload = (payload: string) => {
    const trimmed = payload.trim();
    if (!trimmed || trimmed === '[DONE]') return;

    const chunk = JSON.parse(trimmed) as RawGeminiSseChunk;
    if (chunk.error?.message) {
      throw new Error(chunk.error.message);
    }

    if (chunk.usageMetadata) {
      usage = chunk.usageMetadata;
      callbacks.onUsage?.(chunk.usageMetadata);
    }

    const candidate = chunk.candidates?.[0];
    if (!candidate) return;

    if (candidate.finishReason) {
      finishReason = candidate.finishReason;
    }

    const parts = candidate.content?.parts ?? [];
    for (const part of parts) {
      mergeIncomingPart(rawModelParts, part);

      if (part.thought && typeof part.text === 'string') {
        thought += part.text;
        callbacks.onThoughtDelta?.(part.text);
      } else if (typeof part.text === 'string') {
        text += part.text;
        callbacks.onTextDelta?.(part.text);
      }

      if (part.functionCall) {
        functionCalls.push(structuredClone(part.functionCall));
        callbacks.onFunctionCall?.(part.functionCall);
      }
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      buffer += decoder.decode();
      if (buffer.trim()) {
        const trailing = extractSsePayloads(buffer + '\n\n');
        for (const payload of trailing.events) {
          handleEventPayload(payload);
        }
      }
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const { events, rest } = extractSsePayloads(buffer);
    buffer = rest;
    for (const payload of events) {
      handleEventPayload(payload);
    }
  }

  return {
    rawModelParts,
    functionCalls,
    text,
    thought,
    finishReason,
    usage,
  };
}

interface RawListModelsResponse {
  models?: Array<{
    name?: string;
    displayName?: string;
    description?: string;
    supportedGenerationMethods?: string[];
  }>;
}

export async function listModels(apiKey: string, baseUrl?: string): Promise<ModelOption[]> {
  if (!apiKey?.trim()) {
    throw new Error('Gemini API key is required.');
  }
  const cleanUrl = cleanBaseUrl(baseUrl);
  const response = await fetch(`${cleanUrl}/v1beta/models?pageSize=100`, {
    method: 'GET',
    headers: {
      'x-goog-api-key': apiKey.trim(),
    },
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  const data = (await response.json()) as RawListModelsResponse;
  const models = data.models ?? [];

  return models
    .filter((m) => {
      if (!m.name) return false;
      if (!m.supportedGenerationMethods) return true;
      return m.supportedGenerationMethods.includes('generateContent');
    })
    .map((m) => {
      const id = normalizeModelId(m.name || '');
      return {
        id,
        name: m.displayName || id,
        description: m.description || 'Gemini model from API',
        supportsThinking: !/lite|1\.5|1\.0/i.test(id),
      };
    });
}

export async function validateConnection(
  apiKey: string,
  baseUrl?: string
): Promise<{ ok: boolean; models: ModelOption[]; error?: string }> {
  try {
    const models = await listModels(apiKey, baseUrl);
    return { ok: true, models };
  } catch (err) {
    return {
      ok: false,
      models: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
