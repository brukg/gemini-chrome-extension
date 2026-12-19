import type {
  StreamGenerateCallbacks,
  StreamGenerateParams,
  StreamGenerateResult,
} from '../gemini/client';
import {
  buildBatchExecuteRequest,
  buildRenameChatRequest,
  buildStreamGenerateRequest,
  computeSapisidHash,
  DEFAULT_GEMINI_LANGUAGE,
  DEFAULT_GEMINI_PUSH_ID,
  extractJsonFrames,
  extractStreamErrorCode,
  type GeminiEndpoints,
  GeminiStreamFrameParser,
  getNestedValue,
  normalizeGeminiCid,
  parseCandidateData,
  parseInitPageHtml,
  parseRenameChatResponse,
  parseUserStatusRpc,
  resolveGeminiEndpoints,
  resolveWebModel,
} from '../gemini/web-http';
import {
  buildWebAgentBootstrapPrompt,
  buildWebAgentTurnReminder,
  formatWebToolResultPrompt,
  parseWebToolResponse,
} from '../gemini/web-protocol';
import { DEFAULT_WEB_MODELS } from '../shared/models';
import { DEFAULT_GEMINI_WEB_URL } from '../shared/storage';
import type {
  GeminiContent,
  GeminiPart,
  WebChatMetadata,
  WebModelOption,
  WebSessionStatus,
  WebToolMode,
} from '../shared/types';

export { DEFAULT_WEB_MODELS };

const SESSION_CACHE_TTL_MS = 15 * 60 * 1000;
const PROBE_TIMEOUT_MS = 10_000;
const DNR_RULE_ID_BASE = 9001;

const TOOL_MODE_HINTS: Record<WebToolMode, string> = {
  deep_research:
    '[Mode: Deep Research] Conduct thorough, multi-step analysis with structured findings and cited sources.',
  canvas:
    '[Mode: Canvas] Produce a well-structured, complete document or runnable HTML/code artifact inside a clean code block so the user can preview/edit it in Canvas.',
  create_image:
    '[Mode: Create Image] Generate the requested image clearly.',
  guided_learning:
    '[Mode: Guided Learning] Teach step-by-step with clear explanations, intuition, and check-in questions.',
};

interface CachedWebSession {
  geminiWebUrl: string;
  endpoints: GeminiEndpoints;
  accessToken: string;
  buildLabel?: string;
  sessionId?: string;
  language: string;
  pushId: string;
  pctx?: string;
  clientSessionUuid: string;
  reqId: number;
  fetchedAt: number;
  models: WebModelOption[];
}

let cachedSession: CachedWebSession | null = null;
let dnrConfiguredForReferer: string | null = null;
let lastWebStatus: WebSessionStatus = {
  state: 'unknown',
  availableModels: DEFAULT_WEB_MODELS,
};

export function __resetWebClientStateForTests(): void {
  cachedSession = null;
  dnrConfiguredForReferer = null;
  lastWebStatus = { state: 'unknown', availableModels: DEFAULT_WEB_MODELS };
}

export function getLastWebSessionStatus(): WebSessionStatus {
  return lastWebStatus;
}

function createUuidLower(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().toLowerCase();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function nextReqId(session: CachedWebSession): number {
  const current = session.reqId;
  session.reqId += 100000;
  return current;
}

export async function ensureGeminiDnrRules(
  geminiWebUrl = DEFAULT_GEMINI_WEB_URL
): Promise<void> {
  if (
    typeof chrome === 'undefined' ||
    !chrome.declarativeNetRequest?.updateSessionRules ||
    !chrome.runtime?.id
  ) {
    return;
  }

  const endpoints = resolveGeminiEndpoints(geminiWebUrl);
  let geminiHost = 'gemini.google.com';
  try {
    geminiHost = new URL(endpoints.origin).host;
  } catch {
    // keep default
  }

  if (dnrConfiguredForReferer === endpoints.refererUrl) {
    return;
  }

  const resourceTypes = [
    'xmlhttprequest',
    'other',
  ] as chrome.declarativeNetRequest.ResourceType[];

  const rules: chrome.declarativeNetRequest.Rule[] = [
    {
      id: DNR_RULE_ID_BASE,
      priority: 1,
      action: {
        type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType,
        requestHeaders: [
          {
            header: 'Origin',
            operation: 'set' as chrome.declarativeNetRequest.HeaderOperation,
            value: endpoints.origin,
          },
          {
            header: 'Referer',
            operation: 'set' as chrome.declarativeNetRequest.HeaderOperation,
            value: endpoints.refererUrl,
          },
        ],
      },
      condition: {
        initiatorDomains: [chrome.runtime.id],
        urlFilter: `||${geminiHost}/`,
        resourceTypes,
      },
    },
    {
      id: DNR_RULE_ID_BASE + 1,
      priority: 1,
      action: {
        type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType,
        requestHeaders: [
          {
            header: 'Origin',
            operation: 'set' as chrome.declarativeNetRequest.HeaderOperation,
            value: endpoints.origin,
          },
          {
            header: 'Referer',
            operation: 'set' as chrome.declarativeNetRequest.HeaderOperation,
            value: `${endpoints.origin}/`,
          },
        ],
      },
      condition: {
        initiatorDomains: [chrome.runtime.id],
        urlFilter: '||content-push.googleapis.com/',
        resourceTypes,
      },
    },
    {
      id: DNR_RULE_ID_BASE + 2,
      priority: 1,
      action: {
        type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType,
        requestHeaders: [
          {
            header: 'Origin',
            operation: 'set' as chrome.declarativeNetRequest.HeaderOperation,
            value: endpoints.origin,
          },
          {
            header: 'Referer',
            operation: 'set' as chrome.declarativeNetRequest.HeaderOperation,
            value: `${endpoints.origin}/`,
          },
        ],
      },
      condition: {
        initiatorDomains: [chrome.runtime.id],
        urlFilter: '||push.clients6.google.com/',
        resourceTypes,
      },
    },
  ];

  try {
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [DNR_RULE_ID_BASE, DNR_RULE_ID_BASE + 1, DNR_RULE_ID_BASE + 2],
      addRules: rules,
    });
    dnrConfiguredForReferer = endpoints.refererUrl;
  } catch {
    // Safe fallback if DNR rules cannot be registered in current context
  }
}

async function getAuthHeaderForOrigin(origin: string): Promise<string | undefined> {
  if (typeof chrome === 'undefined' || !chrome.cookies?.get) {
    return undefined;
  }
  for (const name of ['SAPISID', '__Secure-3PAPISID']) {
    try {
      const cookie = await chrome.cookies.get({ url: origin, name });
      if (cookie?.value) {
        const hash = await computeSapisidHash(cookie.value, origin);
        if (hash) return hash;
      }
    } catch {
      // Ignore cookie read errors in restricted contexts
    }
  }
  return undefined;
}

async function fetchUserStatusModels(
  session: CachedWebSession,
  signal?: AbortSignal
): Promise<{ unauthenticated: boolean; models: WebModelOption[] }> {
  const authHeader = await getAuthHeaderForOrigin(session.endpoints.origin);
  const req = buildBatchExecuteRequest({
    endpoints: session.endpoints,
    rpcId: 'otAQ7b',
    payload: '[]',
    accessToken: session.accessToken,
    buildLabel: session.buildLabel,
    sessionId: session.sessionId,
    language: session.language,
    reqId: nextReqId(session),
    clientSessionUuid: session.clientSessionUuid,
    authHeader,
  });

  const res = await fetch(req.url, {
    method: 'POST',
    credentials: 'include',
    headers: req.headers,
    body: req.body,
    signal,
  });

  if (!res.ok) {
    throw new Error(`Gemini status check failed (HTTP ${res.status}).`);
  }

  const text = await res.text();
  const parsed = parseUserStatusRpc(text);
  return {
    unauthenticated: parsed.unauthenticated,
    models: parsed.models.length > 0 ? parsed.models : DEFAULT_WEB_MODELS,
  };
}

async function initGeminiWebSession(
  geminiWebUrl = DEFAULT_GEMINI_WEB_URL,
  forceRefresh = false,
  signal?: AbortSignal
): Promise<CachedWebSession | null> {
  await ensureGeminiDnrRules(geminiWebUrl);

  const now = Date.now();
  if (
    !forceRefresh &&
    cachedSession &&
    cachedSession.geminiWebUrl === geminiWebUrl &&
    now - cachedSession.fetchedAt < SESSION_CACHE_TTL_MS
  ) {
    return cachedSession;
  }

  const endpoints = resolveGeminiEndpoints(geminiWebUrl);
  const res = await fetch(endpoints.initUrl, {
    method: 'GET',
    credentials: 'include',
    redirect: 'follow',
    signal,
  });

  if (res.status === 429) {
    lastWebStatus = {
      ...lastWebStatus,
      state: 'error',
      message: 'Rate limited by Gemini (HTTP 429). Please try again shortly.',
    };
    return null;
  }

  const html = await res.text();
  const finalUrl = res.url || endpoints.initUrl;
  const parsed = parseInitPageHtml(html, finalUrl);

  if (!parsed.signedIn || !parsed.accessToken) {
    cachedSession = null;
    lastWebStatus = {
      ...lastWebStatus,
      state: 'needs_signin',
      availableModels: DEFAULT_WEB_MODELS,
      message: 'Sign in to Gemini at gemini.google.com in Chrome, then click Refresh.',
    };
    return null;
  }

  let resolvedEndpoints = endpoints;
  if (res.url) {
    try {
      const redirected = new URL(res.url);
      if (redirected.origin === endpoints.origin) {
        resolvedEndpoints = resolveGeminiEndpoints(res.url);
        await ensureGeminiDnrRules(res.url);
      }
    } catch {
      // keep initial endpoints
    }
  }

  const session: CachedWebSession = {
    geminiWebUrl,
    endpoints: resolvedEndpoints,
    accessToken: parsed.accessToken,
    buildLabel: parsed.buildLabel,
    sessionId: parsed.sessionId,
    language: parsed.language || DEFAULT_GEMINI_LANGUAGE,
    pushId: parsed.pushId || DEFAULT_GEMINI_PUSH_ID,
    pctx: parsed.pctx,
    clientSessionUuid: cachedSession?.clientSessionUuid || createUuidLower(),
    reqId: cachedSession?.reqId ?? Math.floor(10000 + Math.random() * 80000),
    fetchedAt: now,
    models: DEFAULT_WEB_MODELS,
  };

  try {
    const statusRpc = await fetchUserStatusModels(session, signal);
    if (statusRpc.unauthenticated) {
      cachedSession = null;
      lastWebStatus = {
        ...lastWebStatus,
        state: 'needs_signin',
        availableModels: DEFAULT_WEB_MODELS,
        message: 'Your Gemini web session expired. Sign in at gemini.google.com, then click Refresh.',
      };
      return null;
    }
    session.models = statusRpc.models;
  } catch {
    // Keep DEFAULT_WEB_MODELS if otAQ7b fails temporarily (we still have SNlM0e)
  }

  cachedSession = session;
  const activeModel =
    lastWebStatus.currentModel &&
    session.models.some((m) => m.name.toLowerCase() === lastWebStatus.currentModel!.toLowerCase())
      ? lastWebStatus.currentModel
      : session.models.find((m) => m.active)?.name || session.models[0]?.name;

  lastWebStatus = {
    state: 'connected',
    currentModel: activeModel,
    availableModels: session.models,
    message: 'Connected directly to Gemini Web in the background (zero tabs).',
  };

  return session;
}

export async function probeExistingWebSession(
  geminiWebUrl = DEFAULT_GEMINI_WEB_URL
): Promise<WebSessionStatus> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    await initGeminiWebSession(geminiWebUrl, false, controller.signal);
    return lastWebStatus;
  } catch (err) {
    lastWebStatus = {
      ...lastWebStatus,
      state: 'error',
      availableModels: lastWebStatus.availableModels ?? DEFAULT_WEB_MODELS,
      message: err instanceof Error ? err.message : String(err),
    };
    return lastWebStatus;
  } finally {
    clearTimeout(timer);
  }
}

export async function ensureGeminiWebSession(
  geminiWebUrl = DEFAULT_GEMINI_WEB_URL,
  forceRefresh = false
): Promise<WebSessionStatus> {
  try {
    await initGeminiWebSession(geminiWebUrl, forceRefresh);
    return lastWebStatus;
  } catch (err) {
    lastWebStatus = {
      ...lastWebStatus,
      state: 'error',
      availableModels: lastWebStatus.availableModels ?? DEFAULT_WEB_MODELS,
      message: err instanceof Error ? err.message : String(err),
    };
    return lastWebStatus;
  }
}

export async function listGeminiWebModels(
  geminiWebUrl = DEFAULT_GEMINI_WEB_URL,
  forceRefresh = true
): Promise<{ currentModel?: string; models: WebModelOption[]; status: WebSessionStatus }> {
  const session = await initGeminiWebSession(geminiWebUrl, forceRefresh).catch(() => null);
  if (!session) {
    return {
      currentModel: lastWebStatus.currentModel,
      models: lastWebStatus.availableModels ?? DEFAULT_WEB_MODELS,
      status: lastWebStatus,
    };
  }

  return {
    currentModel: lastWebStatus.currentModel || session.models[0]?.name,
    models: session.models,
    status: lastWebStatus,
  };
}

export async function selectGeminiWebModel(
  geminiWebUrl = DEFAULT_GEMINI_WEB_URL,
  modelName: string
): Promise<{
  selected: boolean;
  currentModel: string;
  models: WebModelOption[];
  status: WebSessionStatus;
}> {
  const session = await initGeminiWebSession(geminiWebUrl, false).catch(() => null);
  const models = session?.models ?? lastWebStatus.availableModels ?? DEFAULT_WEB_MODELS;
  const resolved = resolveWebModel(models, modelName);
  const matchedFallback = models.find(
    (m) => m.name.toLowerCase() === modelName.trim().toLowerCase()
  );
  const chosenName = resolved?.name || matchedFallback?.name || modelName;

  const updatedModels = models.map((m) => ({
    ...m,
    active: m.name === chosenName,
  }));

  if (session) {
    session.models = updatedModels;
  }

  lastWebStatus = {
    ...lastWebStatus,
    currentModel: chosenName,
    availableModels: updatedModels,
  };

  return {
    selected: Boolean(resolved || matchedFallback),
    currentModel: chosenName,
    models: updatedModels,
    status: lastWebStatus,
  };
}

export async function openGeminiDrivePicker(
  _geminiWebUrl = DEFAULT_GEMINI_WEB_URL
): Promise<{ opened: boolean }> {
  if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    await chrome.tabs.create({ url: 'https://drive.google.com', active: true });
    return { opened: true };
  }
  return { opened: false };
}

export async function openGeminiSignInTab(
  geminiWebUrl = DEFAULT_GEMINI_WEB_URL
): Promise<WebSessionStatus> {
  if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    await chrome.tabs.create({ url: geminiWebUrl, active: true });
  }
  return lastWebStatus;
}

export async function startNewGeminiWebChat(_geminiWebUrl = DEFAULT_GEMINI_WEB_URL): Promise<void> {
  // Background HTTP requests are naturally isolated per conversation via webChatMetadata.
  // Nothing to reset in any tab.
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
}

async function uploadFileToGeminiWeb(
  session: CachedWebSession,
  file: { mimeType: string; data: string; name: string },
  signal?: AbortSignal
): Promise<{ uploadId: string; fileName: string; mimeType: string }> {
  const blob = base64ToBlob(file.data, file.mimeType);
  const fileName = (file.name || 'attachment.bin').replace(/[\r\n]/g, '').trim() || 'attachment.bin';
  const mimeType = file.mimeType || 'application/octet-stream';

  if (session.endpoints.origin === 'https://gemini.google.com') {
    const baseHeaders: Record<string, string> = {
      'X-Tenant-Id': 'bard-storage',
      'Push-ID': session.pushId,
    };
    if (session.pctx) {
      baseHeaders['X-Client-Pctx'] = session.pctx;
    }

    const startRes = await fetch(session.endpoints.uploadUrl, {
      method: 'POST',
      credentials: 'include',
      headers: {
        ...baseHeaders,
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Header-Content-Length': String(blob.size),
        'X-Goog-Upload-Header-Content-Type': mimeType,
      },
      body: `File name: ${fileName}`,
      signal,
    });

    if (!startRes.ok) {
      throw new Error(`Failed to initialize upload for "${fileName}" (HTTP ${startRes.status}).`);
    }

    const putUrl = startRes.headers.get('x-goog-upload-url');
    if (!putUrl) {
      throw new Error(`Missing x-goog-upload-url for "${fileName}".`);
    }

    const finRes = await fetch(putUrl, {
      method: 'POST',
      credentials: 'include',
      headers: {
        ...baseHeaders,
        'Content-Type': mimeType,
        'X-Goog-Upload-Command': 'upload, finalize',
        'X-Goog-Upload-Offset': '0',
      },
      body: blob,
      signal,
    });

    if (!finRes.ok) {
      throw new Error(`Failed to finalize upload for "${fileName}" (HTTP ${finRes.status}).`);
    }

    const uploadId = (await finRes.text()).trim();
    if (!uploadId.startsWith('/')) {
      throw new Error(`Invalid upload identifier returned for "${fileName}".`);
    }
    return { uploadId, fileName, mimeType };
  }

  const formData = new FormData();
  formData.append('file', blob, fileName);

  const res = await fetch(session.endpoints.uploadUrl, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'X-Tenant-Id': 'bard-storage',
      'Push-ID': session.pushId,
    },
    body: formData,
    signal,
  });

  if (!res.ok) {
    throw new Error(`Failed to upload attachment "${fileName}" (HTTP ${res.status}).`);
  }

  const uploadId = (await res.text()).trim();
  if (!uploadId) {
    throw new Error(`Empty upload identifier returned for "${fileName}".`);
  }

  return { uploadId, fileName, mimeType };
}

function extractTurnFiles(params: StreamGenerateParams): Array<{ mimeType: string; data: string; name: string }> {
  const lastTurn = params.contents[params.contents.length - 1];
  const files: Array<{ mimeType: string; data: string; name: string }> = [];
  if (!lastTurn) return files;

  for (const part of lastTurn.parts) {
    if (part.inlineData) {
      const ext =
        part.inlineData.mimeType === 'application/pdf'
          ? 'pdf'
          : part.inlineData.mimeType === 'image/png'
            ? 'png'
            : 'jpg';
      files.push({
        mimeType: part.inlineData.mimeType,
        data: part.inlineData.data,
        name: `attachment.${ext}`,
      });
    }
  }
  return files;
}

function buildWebPromptForTurn(
  params: StreamGenerateParams,
  opts: {
    needsFullBootstrap: boolean;
    activeTools?: WebToolMode[];
  }
): string {
  const contents: GeminiContent[] = params.contents;
  const lastTurn = contents[contents.length - 1];
  if (!lastTurn) return '';

  const hasTools = Boolean(params.tools && params.tools.length > 0);
  const toolResults = lastTurn.parts
    .filter((p) => p.functionResponse)
    .map((p) => ({
      id: p.functionResponse!.id,
      name: p.functionResponse!.name,
      response: p.functionResponse!.response,
    }));

  if (toolResults.length > 0) {
    const resultPrompt = formatWebToolResultPrompt(toolResults, params.remainingSteps);
    if (opts.needsFullBootstrap && hasTools && params.tools) {
      const bootstrap = buildWebAgentBootstrapPrompt(params.tools, params.systemPrompt || '');
      return `${bootstrap}\n\n---\n${resultPrompt}`;
    }
    return resultPrompt;
  }

  const userText = lastTurn.parts
    .filter((p) => typeof p.text === 'string')
    .map((p) => p.text!)
    .join('\n\n');

  const toolModeNotes = (opts.activeTools ?? [])
    .map((t) => TOOL_MODE_HINTS[t])
    .filter(Boolean)
    .join('\n');
  const decoratedUserText = toolModeNotes ? `${toolModeNotes}\n\n${userText}` : userText;

  if (hasTools && params.tools) {
    if (opts.needsFullBootstrap) {
      const bootstrap = buildWebAgentBootstrapPrompt(params.tools, params.systemPrompt || '');
      return `${bootstrap}\n\n---\n${decoratedUserText}`;
    }
    const reminder = buildWebAgentTurnReminder(params.tools);
    return `${reminder}\n\n---\n${decoratedUserText}`;
  }

  if (opts.needsFullBootstrap && params.systemPrompt?.trim()) {
    return `${params.systemPrompt.trim()}\n\n---\n${decoratedUserText}`;
  }

  return decoratedUserText;
}

class RetryableStreamError extends Error {
  constructor(
    message: string,
    public readonly kind: 'auth' | 'model_header' | 'workspace_compat' | 'session_or_transient'
  ) {
    super(message);
  }
}

async function executeStreamAttempt(opts: {
  session: CachedWebSession;
  prompt: string;
  uploadedFiles: Array<{ uploadId: string; fileName: string; mimeType?: string }>;
  existingMetadata?: WebChatMetadata;
  model: WebModelOption | null;
  workspaceCompat?: boolean;
  activeTools?: WebToolMode[];
  hasTools: boolean;
  callbacks: StreamGenerateCallbacks;
  signal?: AbortSignal;
}): Promise<{
  fullText: string;
  fullThought: string;
  generatedImages: Array<{ url: string; alt?: string }>;
  metadata?: WebChatMetadata;
}> {
  const { session } = opts;
  const deepResearch = Boolean(opts.activeTools?.includes('deep_research'));
  const extendedThinking =
    Boolean(opts.model?.name.toLowerCase().includes('thinking')) ||
    Boolean(opts.model?.id.toLowerCase().includes('thinking'));
  const authHeader = await getAuthHeaderForOrigin(session.endpoints.origin);

  const req = buildStreamGenerateRequest({
    endpoints: session.endpoints,
    prompt: opts.prompt,
    uploadedFiles: opts.uploadedFiles,
    existingMetadata: opts.existingMetadata,
    model: opts.model,
    accessToken: session.accessToken,
    buildLabel: session.buildLabel,
    sessionId: session.sessionId,
    language: session.language,
    reqId: nextReqId(session),
    clientSessionUuid: session.clientSessionUuid,
    modelHeaderUuid: createUuidLower(),
    requestUuid: createUuidLower(),
    authHeader,
    workspaceCompat: opts.workspaceCompat,
    deepResearch,
    extendedThinking,
  });

  const res = await fetch(req.url, {
    method: 'POST',
    credentials: 'include',
    headers: req.headers,
    body: req.body,
    signal: opts.signal,
  });

  if (res.status === 401 || res.status === 403) {
    throw new RetryableStreamError(`Session unauthorized (HTTP ${res.status}).`, 'auth');
  }

  if (!res.ok) {
    throw new Error(`Gemini Web request failed (HTTP ${res.status}).`);
  }

  const parser = new GeminiStreamFrameParser();
  let fullText = '';
  let fullThought = '';
  let streamedCleanLength = 0;
  let streamedThoughtLength = 0;
  let generatedImages: Array<{ url: string; alt?: string }> = [];
  let lastErrorCode: number | null = null;

  let cid = opts.existingMetadata?.cid || '';
  let rid = opts.existingMetadata?.rid || '';
  let rcid = opts.existingMetadata?.rcid || '';
  let contextStr = opts.existingMetadata?.contextStr;

  const processFrames = (frames: unknown[]) => {
    for (const part of frames) {
      if (!Array.isArray(part)) continue;

      const errorCode = extractStreamErrorCode(part);
      if (errorCode !== null) {
        lastErrorCode = errorCode;
      }

      const innerJsonStr = getNestedValue<unknown>(part, [2]);
      if (typeof innerJsonStr !== 'string' || !innerJsonStr) continue;

      let partJson: unknown;
      try {
        partJson = JSON.parse(innerJsonStr);
      } catch {
        continue;
      }

      const mData = getNestedValue<unknown[]>(partJson, [1]);
      if (Array.isArray(mData)) {
        const newCid = getNestedValue<string>(mData, [0]);
        const newRid = getNestedValue<string>(mData, [1]);
        if (typeof newCid === 'string' && newCid) cid = newCid;
        if (typeof newRid === 'string' && newRid) rid = newRid;
      }

      const newContextStr = getNestedValue<unknown>(partJson, [25]);
      if (typeof newContextStr === 'string' && newContextStr) {
        contextStr = newContextStr;
      }

      const candidates = getNestedValue<unknown[]>(partJson, [4], []);
      if (!Array.isArray(candidates) || candidates.length === 0) continue;

      const firstCandidate = candidates[0];
      if (!Array.isArray(firstCandidate)) continue;

      const parsed = parseCandidateData(firstCandidate);
      if (parsed.rcid) rcid = parsed.rcid;

      if (parsed.thought && parsed.thought.length > streamedThoughtLength) {
        const thoughtDelta = parsed.thought.startsWith(fullThought)
          ? parsed.thought.slice(streamedThoughtLength)
          : parsed.thought;
        fullThought = parsed.thought;
        streamedThoughtLength = parsed.thought.length;
        if (thoughtDelta) {
          opts.callbacks.onThoughtDelta?.(thoughtDelta);
        }
      }

      if (parsed.text) {
        fullText = parsed.text;
        if (!opts.hasTools) {
          if (fullText.length > streamedCleanLength) {
            const delta = fullText.slice(streamedCleanLength);
            streamedCleanLength = fullText.length;
            if (delta) opts.callbacks.onTextDelta?.(delta);
          }
        } else {
          const fenceStart = fullText.indexOf('```gemini_tool');
          const safePrefix =
            fenceStart === -1 ? fullText : fullText.slice(0, fenceStart).trimEnd();
          if (safePrefix.length > streamedCleanLength) {
            const delta = safePrefix.slice(streamedCleanLength);
            streamedCleanLength = safePrefix.length;
            if (delta) opts.callbacks.onTextDelta?.(delta);
          }
        }
      }

      if (parsed.generatedImages.length > 0) {
        generatedImages = parsed.generatedImages;
      }
    }
  };

  if (res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunkText = decoder.decode(value, { stream: true });
      const frames = parser.feed(chunkText);
      if (frames.length > 0) processFrames(frames);
    }
    const tail = decoder.decode();
    const tailFrames = [...parser.feed(tail), ...parser.flush()];
    if (tailFrames.length > 0) processFrames(tailFrames);
  } else {
    const rawText = await res.text();
    const frames = extractJsonFrames(rawText);
    processFrames(frames);
  }

  if (!fullText.trim() && !fullThought.trim() && generatedImages.length === 0) {
    if (lastErrorCode === 1050 || lastErrorCode === 1052) {
      throw new RetryableStreamError(
        `Model header rejected by Gemini (code ${lastErrorCode}).`,
        'model_header'
      );
    }
    if (lastErrorCode === 1061) {
      throw new RetryableStreamError(
        'Gemini returned error code 1061 (Workspace compatibility required).',
        'workspace_compat'
      );
    }
    if (
      lastErrorCode === 1100 ||
      lastErrorCode === 1155 ||
      lastErrorCode === 1013 ||
      lastErrorCode === null
    ) {
      throw new RetryableStreamError(
        lastErrorCode !== null
          ? `Gemini returned transient/session error code ${lastErrorCode}.`
          : 'Gemini returned an empty response.',
        'session_or_transient'
      );
    }
    if (lastErrorCode === 1037) {
      throw new Error('Gemini usage limit exceeded for this model. Try switching models or waiting.');
    }
    if (lastErrorCode === 1060) {
      throw new Error('Request temporarily blocked by Gemini (error 1060).');
    }
    throw new Error(`Gemini returned error code ${lastErrorCode}.`);
  }

  const nextTurnIndex = opts.existingMetadata?.cid
    ? (opts.existingMetadata.turnIndex ?? 1) + 1
    : 1;
  const toolsBootstrapped = Boolean(opts.hasTools || opts.existingMetadata?.toolsBootstrapped);
  const syncedWebTitle =
    cid && cid === opts.existingMetadata?.cid ? opts.existingMetadata?.syncedWebTitle : undefined;

  return {
    fullText,
    fullThought,
    generatedImages,
    metadata: cid
      ? { cid, rid, rcid, contextStr, turnIndex: nextTurnIndex, toolsBootstrapped, syncedWebTitle }
      : opts.existingMetadata,
  };
}

export async function renameGeminiWebChat(opts: {
  cid: string;
  title: string;
  geminiWebUrl?: string;
  signal?: AbortSignal;
}): Promise<{ ok: boolean; conversationId?: string; title?: string }> {
  try {
    const normalizedCid = normalizeGeminiCid(opts.cid);
    const cleanTitle = opts.title.trim();
    if (!normalizedCid || !cleanTitle) {
      return { ok: false };
    }

    const webUrl = opts.geminiWebUrl || DEFAULT_GEMINI_WEB_URL;
    let session = await initGeminiWebSession(webUrl, false, opts.signal);
    if (!session) {
      return { ok: false };
    }

    const sendOnce = async (activeSession: CachedWebSession): Promise<Response> => {
      const authHeader = await getAuthHeaderForOrigin(activeSession.endpoints.origin);
      const req = buildRenameChatRequest({
        endpoints: activeSession.endpoints,
        cid: normalizedCid,
        title: cleanTitle,
        accessToken: activeSession.accessToken,
        buildLabel: activeSession.buildLabel,
        sessionId: activeSession.sessionId,
        language: activeSession.language,
        reqId: nextReqId(activeSession),
        clientSessionUuid: activeSession.clientSessionUuid,
        authHeader,
      });

      return fetch(req.url, {
        method: 'POST',
        credentials: 'include',
        headers: req.headers,
        body: req.body,
        signal: opts.signal,
      });
    };

    let res = await sendOnce(session);
    if (res.status === 401 || res.status === 403) {
      cachedSession = null;
      const refreshed = await initGeminiWebSession(webUrl, true, opts.signal);
      if (!refreshed) {
        return { ok: false };
      }
      session = refreshed;
      res = await sendOnce(session);
    }

    if (!res.ok) {
      return { ok: false };
    }

    return parseRenameChatResponse(await res.text());
  } catch {
    return { ok: false };
  }
}

export async function streamViaGeminiWeb(
  opts: {
    conversationId: string;
    existingWebThreadUrl?: string;
    existingWebChatMetadata?: WebChatMetadata;
    geminiWebUrl?: string;
    webModel?: string;
    activeTools?: WebToolMode[];
    onStatusChange?: (status: WebSessionStatus) => void;
    stabilityMs?: number;
  },
  params: StreamGenerateParams,
  callbacks: StreamGenerateCallbacks = {},
  signal?: AbortSignal
): Promise<StreamGenerateResult> {
  const webUrl = opts.geminiWebUrl || DEFAULT_GEMINI_WEB_URL;
  opts.onStatusChange?.({
    ...lastWebStatus,
    state: 'connecting',
    message: 'Connecting to Gemini Web in background...',
  });

  let session = await initGeminiWebSession(webUrl, false, signal);
  opts.onStatusChange?.(lastWebStatus);

  if (!session) {
    throw new Error(
      lastWebStatus.message || 'Sign in to Gemini at gemini.google.com in Chrome, then retry.'
    );
  }

  let activeMetadata = opts.existingWebChatMetadata;
  let workspaceCompat = false;
  const files = extractTurnFiles(params);
  const hasTools = Boolean(params.tools && params.tools.length > 0);

  const uploadedFiles: Array<{ uploadId: string; fileName: string; mimeType?: string }> = [];
  if (files.length > 0) {
    for (const file of files) {
      uploadedFiles.push(await uploadFileToGeminiWeb(session, file, signal));
    }
  }

  let selectedModel = resolveWebModel(session.models, opts.webModel);
  let lastError: unknown;

  for (let attempt = 0; attempt < 3; attempt++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const needsFullBootstrap =
      !activeMetadata?.cid || (hasTools && !activeMetadata.toolsBootstrapped);
    const prompt = buildWebPromptForTurn(params, {
      needsFullBootstrap,
      activeTools: opts.activeTools,
    });

    try {
      const attemptResult = await executeStreamAttempt({
        session,
        prompt,
        uploadedFiles,
        existingMetadata: activeMetadata,
        model: selectedModel,
        workspaceCompat,
        activeTools: opts.activeTools,
        hasTools,
        callbacks,
        signal,
      });

      const parsed = hasTools
        ? parseWebToolResponse(attemptResult.fullText)
        : { cleanText: attemptResult.fullText.trim(), functionCalls: [] };

      for (const fc of parsed.functionCalls) {
        callbacks.onFunctionCall?.(fc);
      }

      const rawModelParts: GeminiPart[] = [];
      if (parsed.cleanText) rawModelParts.push({ text: parsed.cleanText });
      for (const fc of parsed.functionCalls) {
        rawModelParts.push({ functionCall: fc });
      }

      const cid = attemptResult.metadata?.cid;
      const finalMetadata = attemptResult.metadata
        ? {
            ...attemptResult.metadata,
            toolsBootstrapped: Boolean(hasTools || attemptResult.metadata.toolsBootstrapped),
          }
        : undefined;

      return {
        rawModelParts,
        functionCalls: parsed.functionCalls,
        text: parsed.cleanText,
        thought: attemptResult.fullThought,
        finishReason: 'STOP',
        generatedImages: attemptResult.generatedImages,
        webThreadUrl: cid ? session.endpoints.threadUrlForCid(cid) : opts.existingWebThreadUrl,
        webChatMetadata: finalMetadata,
      };
    } catch (err) {
      lastError = err;
      if (err instanceof RetryableStreamError) {
        if (err.kind === 'auth' && attempt < 2) {
          cachedSession = null;
          const refreshed = await initGeminiWebSession(webUrl, true, signal);
          opts.onStatusChange?.(lastWebStatus);
          if (!refreshed) {
            throw new Error(
              lastWebStatus.message || 'Sign in to Gemini at gemini.google.com in Chrome, then retry.'
            );
          }
          session = refreshed;
          continue;
        }
        if (err.kind === 'model_header') {
          selectedModel = null;
          continue;
        }
        if (err.kind === 'workspace_compat') {
          workspaceCompat = true;
          continue;
        }
        if (err.kind === 'session_or_transient' && attempt < 2) {
          cachedSession = null;
          const refreshed = await initGeminiWebSession(webUrl, true, signal).catch(() => null);
          if (refreshed) {
            session = refreshed;
          }
          selectedModel = null;
          if (activeMetadata?.cid) {
            activeMetadata = undefined;
          }
          await new Promise((r) => setTimeout(r, 300));
          continue;
        }
      }
      throw err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Gemini Web request failed.');
}
