import type { StreamGenerateCallbacks, StreamGenerateParams, StreamGenerateResult } from '../gemini/client';
import {
  buildWebAgentBootstrapPrompt,
  formatWebToolResultPrompt,
  parseWebToolResponse,
} from '../gemini/web-protocol';
import { createId } from '../shared/messaging';
import { DEFAULT_GEMINI_WEB_URL } from '../shared/storage';
import type {
  GeminiContent,
  GeminiPart,
  WebModelOption,
  WebSessionStatus,
  WebToolMode,
} from '../shared/types';
import { waitForTabComplete } from './tab-manager';

export const DEFAULT_WEB_MODELS: WebModelOption[] = [
  { id: 'fast', name: 'Fast', description: 'Answers quickly (everyday tasks)' },
  { id: 'thinking', name: 'Thinking', description: 'Solves complex problems & reasoning' },
  { id: 'pro', name: 'Pro', description: 'Advanced math, code & deep analysis' },
];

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

let bridgeTabId: number | null = null;
let bridgeConversationId: string | null = null;
let lastWebStatus: WebSessionStatus = {
  state: 'unknown',
  availableModels: DEFAULT_WEB_MODELS,
};

export function getBridgeTabId(): number | null {
  return bridgeTabId;
}

export function getLastWebSessionStatus(): WebSessionStatus {
  return lastWebStatus;
}

function getOriginSafe(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

async function ensureBridgeScriptInjected(tabId: number): Promise<void> {
  try {
    const ping = (await chrome.tabs.sendMessage(tabId, { type: 'GEMINI_WEB_CHECK' })) as {
      ok?: boolean;
    };
    if (ping?.ok) return;
  } catch {
    // Inject bridge dynamically if tab was already open before install or uses a custom URL
  }
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['gemini-web-bridge.js'],
  });
  await new Promise((r) => setTimeout(r, 80));
}

async function checkTabSession(tabId: number): Promise<WebSessionStatus> {
  try {
    const tab = await chrome.tabs.get(tabId);
    if ((tab.url || '').includes('accounts.google.com')) {
      return {
        ...lastWebStatus,
        state: 'needs_signin',
        tabId,
        message: 'Sign in to your Google account on gemini.google.com to continue.',
      };
    }

    await ensureBridgeScriptInjected(tabId);
    const res = (await chrome.tabs.sendMessage(tabId, { type: 'GEMINI_WEB_CHECK' })) as {
      ok?: boolean;
      data?: { signedIn?: boolean; ready?: boolean; currentModel?: string };
    };

    if (res?.ok && res.data?.signedIn && res.data?.ready) {
      return {
        ...lastWebStatus,
        state: 'connected',
        tabId,
        currentModel: res.data.currentModel || lastWebStatus.currentModel,
        message: 'Connected via signed-in Chrome Gemini session.',
      };
    }

    return {
      ...lastWebStatus,
      state: 'needs_signin',
      tabId,
      message: 'Sign in to Gemini in Chrome to connect.',
    };
  } catch (err) {
    return {
      ...lastWebStatus,
      state: 'error',
      tabId,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

async function findExistingBridgeTab(geminiWebUrl: string): Promise<chrome.tabs.Tab | null> {
  if (bridgeTabId !== null) {
    try {
      const existing = await chrome.tabs.get(bridgeTabId);
      const expectedOrigin = getOriginSafe(geminiWebUrl);
      if (
        existing &&
        (!expectedOrigin ||
          (existing.url || '').startsWith(expectedOrigin) ||
          (existing.url || '').includes('accounts.google.com'))
      ) {
        return existing;
      }
    } catch {
      bridgeTabId = null;
    }
  }

  const targetOrigin = getOriginSafe(geminiWebUrl) || 'https://gemini.google.com';
  const allTabs = await chrome.tabs.query({});
  const match = allTabs.find(
    (t) =>
      typeof t.id === 'number' &&
      (t.url || '').startsWith(targetOrigin) &&
      (geminiWebUrl === DEFAULT_GEMINI_WEB_URL ||
        (t.url || '').includes(new URL(geminiWebUrl).pathname))
  );
  if (match && typeof match.id === 'number') {
    bridgeTabId = match.id;
    return match;
  }
  return null;
}

export async function probeExistingWebSession(
  geminiWebUrl = DEFAULT_GEMINI_WEB_URL
): Promise<WebSessionStatus> {
  const existing = await findExistingBridgeTab(geminiWebUrl);
  if (!existing || typeof existing.id !== 'number') {
    lastWebStatus = {
      ...lastWebStatus,
      state: 'unknown',
      availableModels: lastWebStatus.availableModels ?? DEFAULT_WEB_MODELS,
    };
    return lastWebStatus;
  }
  lastWebStatus = await checkTabSession(existing.id);
  return lastWebStatus;
}

export async function ensureGeminiWebSession(
  geminiWebUrl = DEFAULT_GEMINI_WEB_URL
): Promise<WebSessionStatus> {
  const existing = await findExistingBridgeTab(geminiWebUrl);
  if (existing && typeof existing.id === 'number') {
    if (existing.status !== 'complete') {
      await waitForTabComplete(existing.id, 15000);
    }
    lastWebStatus = await checkTabSession(existing.id);
    return lastWebStatus;
  }

  const created = await chrome.tabs.create({
    url: geminiWebUrl,
    active: false,
    pinned: true,
  });

  if (typeof created.id !== 'number') {
    lastWebStatus = { ...lastWebStatus, state: 'error', message: 'Failed to open Gemini background tab.' };
    return lastWebStatus;
  }

  bridgeTabId = created.id;
  await waitForTabComplete(created.id, 15000);
  await new Promise((r) => setTimeout(r, 350));
  lastWebStatus = await checkTabSession(created.id);
  return lastWebStatus;
}

export async function listGeminiWebModels(
  geminiWebUrl = DEFAULT_GEMINI_WEB_URL,
  openMenu = true
): Promise<{ currentModel?: string; models: WebModelOption[]; status: WebSessionStatus }> {
  const status = await ensureGeminiWebSession(geminiWebUrl);
  if (status.state !== 'connected' || typeof status.tabId !== 'number') {
    return {
      currentModel: status.currentModel,
      models: status.availableModels ?? DEFAULT_WEB_MODELS,
      status,
    };
  }

  try {
    const res = (await chrome.tabs.sendMessage(status.tabId, {
      type: 'GEMINI_WEB_LIST_MODELS',
      openMenu,
    })) as { ok?: boolean; data?: { currentModel?: string; models?: WebModelOption[] } };

    const models =
      res?.ok && res.data?.models && res.data.models.length > 0
        ? res.data.models
        : DEFAULT_WEB_MODELS;
    const currentModel = res?.data?.currentModel || status.currentModel || models[0]?.name;

    lastWebStatus = {
      ...status,
      currentModel,
      availableModels: models,
    };
    return { currentModel, models, status: lastWebStatus };
  } catch {
    return {
      currentModel: status.currentModel,
      models: DEFAULT_WEB_MODELS,
      status,
    };
  }
}

export async function selectGeminiWebModel(
  geminiWebUrl = DEFAULT_GEMINI_WEB_URL,
  modelName: string
): Promise<{ selected: boolean; currentModel: string; models: WebModelOption[]; status: WebSessionStatus }> {
  const status = await ensureGeminiWebSession(geminiWebUrl);
  if (status.state !== 'connected' || typeof status.tabId !== 'number') {
    return {
      selected: false,
      currentModel: modelName,
      models: status.availableModels ?? DEFAULT_WEB_MODELS,
      status,
    };
  }

  const res = (await chrome.tabs.sendMessage(status.tabId, {
    type: 'GEMINI_WEB_SELECT_MODEL',
    modelName,
  })) as {
    ok?: boolean;
    data?: { selected?: boolean; currentModel?: string; models?: WebModelOption[] };
  };

  const models =
    res?.ok && res.data?.models && res.data.models.length > 0
      ? res.data.models
      : status.availableModels ?? DEFAULT_WEB_MODELS;
  const currentModel = res?.data?.currentModel || modelName;

  lastWebStatus = {
    ...status,
    currentModel,
    availableModels: models,
  };

  return {
    selected: Boolean(res?.data?.selected),
    currentModel,
    models,
    status: lastWebStatus,
  };
}

export async function openGeminiDrivePicker(
  geminiWebUrl = DEFAULT_GEMINI_WEB_URL
): Promise<{ opened: boolean }> {
  const status = await ensureGeminiWebSession(geminiWebUrl);
  if (status.state !== 'connected' || typeof status.tabId !== 'number') {
    return { opened: false };
  }

  // Focus the Gemini tab so the user can interact with the native Google Drive picker modal
  await chrome.tabs.update(status.tabId, { active: true, pinned: false });
  const tab = await chrome.tabs.get(status.tabId);
  if (tab.windowId) {
    await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
  }

  try {
    const res = (await chrome.tabs.sendMessage(status.tabId, {
      type: 'GEMINI_WEB_OPEN_DRIVE',
    })) as { ok?: boolean; data?: { opened?: boolean } };
    return { opened: Boolean(res?.data?.opened) };
  } catch {
    return { opened: false };
  }
}

export async function openGeminiSignInTab(
  geminiWebUrl = DEFAULT_GEMINI_WEB_URL
): Promise<WebSessionStatus> {
  const existing = await findExistingBridgeTab(geminiWebUrl);
  if (existing && typeof existing.id === 'number') {
    await chrome.tabs.update(existing.id, { active: true, pinned: false });
    if (existing.windowId) {
      await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
    }
    lastWebStatus = await checkTabSession(existing.id);
    return lastWebStatus;
  }

  const created = await chrome.tabs.create({ url: geminiWebUrl, active: true });
  if (typeof created.id === 'number') {
    bridgeTabId = created.id;
    await waitForTabComplete(created.id, 15000);
    lastWebStatus = await checkTabSession(created.id);
    return lastWebStatus;
  }
  return { ...lastWebStatus, state: 'error', message: 'Could not open Gemini sign-in tab.' };
}

export async function startNewGeminiWebChat(geminiWebUrl = DEFAULT_GEMINI_WEB_URL): Promise<void> {
  bridgeConversationId = null;
  const existing = await findExistingBridgeTab(geminiWebUrl);
  if (existing && typeof existing.id === 'number') {
    try {
      await ensureBridgeScriptInjected(existing.id);
      const res = (await chrome.tabs.sendMessage(existing.id, { type: 'GEMINI_WEB_NEW_CHAT' })) as {
        data?: { reset?: boolean };
      };
      if (!res?.data?.reset) {
        await chrome.tabs.update(existing.id, { url: geminiWebUrl });
        await waitForTabComplete(existing.id, 15000);
      }
    } catch {
      // Ignore if tab closed
    }
  }
}

function buildWebPromptForTurn(
  params: StreamGenerateParams,
  isFreshThread: boolean,
  activeTools: WebToolMode[] = []
): {
  prompt: string;
  files: Array<{ mimeType: string; data: string; name: string }>;
} {
  const contents: GeminiContent[] = params.contents;
  const lastTurn = contents[contents.length - 1];
  const files: Array<{ mimeType: string; data: string; name: string }> = [];

  if (!lastTurn) {
    return { prompt: '', files };
  }

  for (const part of lastTurn.parts) {
    if (part.inlineData) {
      const ext = part.inlineData.mimeType === 'application/pdf' ? 'pdf' : 'jpg';
      files.push({
        mimeType: part.inlineData.mimeType,
        data: part.inlineData.data,
        name: `attachment.${ext}`,
      });
    }
  }

  const toolResults = lastTurn.parts
    .filter((p) => p.functionResponse)
    .map((p) => ({
      id: p.functionResponse!.id,
      name: p.functionResponse!.name,
      response: p.functionResponse!.response,
    }));

  if (toolResults.length > 0) {
    return {
      prompt: formatWebToolResultPrompt(toolResults),
      files,
    };
  }

  const userText = lastTurn.parts
    .filter((p) => typeof p.text === 'string')
    .map((p) => p.text!)
    .join('\n\n');

  const toolModeNotes = activeTools.map((t) => TOOL_MODE_HINTS[t]).filter(Boolean).join('\n');
  const decoratedUserText = toolModeNotes ? `${toolModeNotes}\n\n${userText}` : userText;

  if (!isFreshThread) {
    return { prompt: decoratedUserText, files };
  }

  const hasTools = Boolean(params.tools && params.tools.length > 0);
  if (hasTools && params.tools) {
    const bootstrap = buildWebAgentBootstrapPrompt(params.tools, params.systemPrompt || '');
    return {
      prompt: `${bootstrap}\n\n---\n${decoratedUserText}`,
      files,
    };
  }

  if (params.systemPrompt?.trim()) {
    return {
      prompt: `${params.systemPrompt.trim()}\n\n---\n${decoratedUserText}`,
      files,
    };
  }

  return { prompt: decoratedUserText, files };
}

export async function streamViaGeminiWeb(
  opts: {
    conversationId: string;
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
    message: 'Connecting to Gemini in Chrome...',
  });

  const status = await ensureGeminiWebSession(webUrl);
  opts.onStatusChange?.(status);

  if (status.state !== 'connected' || typeof status.tabId !== 'number') {
    throw new Error(
      status.message || 'Sign in to Gemini at gemini.google.com in Chrome, then retry.'
    );
  }

  const tabId = status.tabId;
  const isFreshThread = bridgeConversationId !== opts.conversationId;
  if (isFreshThread && bridgeConversationId !== null) {
    await startNewGeminiWebChat(webUrl);
  }
  bridgeConversationId = opts.conversationId;

  const { prompt, files } = buildWebPromptForTurn(params, isFreshThread, opts.activeTools);
  const requestId = createId('webreq');
  const hasTools = Boolean(params.tools && params.tools.length > 0);

  return new Promise<StreamGenerateResult>((resolve, reject) => {
    let settled = false;
    let streamedCleanLength = 0;

    const cleanup = () => {
      chrome.runtime.onMessage.removeListener(onMessage);
      signal?.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      chrome.tabs.sendMessage(tabId, { type: 'GEMINI_WEB_ABORT', requestId }).catch(() => {});
      reject(new DOMException('Aborted', 'AbortError'));
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    const onMessage = (msg: unknown) => {
      if (!msg || typeof msg !== 'object') return;
      const m = msg as {
        type?: string;
        requestId?: string;
        delta?: string;
        fullText?: string;
        generatedImages?: Array<{ url: string; alt?: string }>;
        error?: string;
        needsSignIn?: boolean;
      };
      if (m.requestId !== requestId) return;

      if (m.type === 'GEMINI_WEB_DELTA' && typeof m.fullText === 'string') {
        if (!hasTools) {
          const delta = m.fullText.slice(streamedCleanLength);
          if (delta) {
            streamedCleanLength = m.fullText.length;
            callbacks.onTextDelta?.(delta);
          }
        } else {
          const fenceStart = m.fullText.indexOf('```gemini_tool');
          const safePrefix =
            fenceStart === -1 ? m.fullText : m.fullText.slice(0, fenceStart).trimEnd();
          if (safePrefix.length > streamedCleanLength) {
            const delta = safePrefix.slice(streamedCleanLength);
            streamedCleanLength = safePrefix.length;
            callbacks.onTextDelta?.(delta);
          }
        }
      } else if (m.type === 'GEMINI_WEB_DONE') {
        if (settled) return;
        settled = true;
        cleanup();

        const fullText = m.fullText || '';
        const parsed = hasTools
          ? parseWebToolResponse(fullText)
          : { cleanText: fullText.trim(), functionCalls: [] };

        if (parsed.cleanText.length > streamedCleanLength) {
          callbacks.onTextDelta?.(parsed.cleanText.slice(streamedCleanLength));
        }

        for (const fc of parsed.functionCalls) {
          callbacks.onFunctionCall?.(fc);
        }

        const rawModelParts: GeminiPart[] = [];
        if (parsed.cleanText) rawModelParts.push({ text: parsed.cleanText });
        for (const fc of parsed.functionCalls) {
          rawModelParts.push({ functionCall: fc });
        }

        resolve({
          rawModelParts,
          functionCalls: parsed.functionCalls,
          text: parsed.cleanText,
          thought: '',
          finishReason: 'STOP',
          generatedImages: m.generatedImages,
        });
      } else if (m.type === 'GEMINI_WEB_ERROR') {
        if (settled) return;
        settled = true;
        cleanup();
        if (m.needsSignIn) {
          lastWebStatus = {
            ...lastWebStatus,
            state: 'needs_signin',
            tabId,
            message: m.error || 'Please sign in to Gemini in Chrome.',
          };
          opts.onStatusChange?.(lastWebStatus);
        }
        reject(new Error(m.error || 'Gemini Web bridge failed.'));
      }
    };

    chrome.runtime.onMessage.addListener(onMessage);

    chrome.tabs
      .sendMessage(tabId, {
        type: 'GEMINI_WEB_SEND',
        requestId,
        prompt,
        files,
        modelName: opts.webModel,
        tools: opts.activeTools,
        stabilityMs: opts.stabilityMs ?? (webUrl !== DEFAULT_GEMINI_WEB_URL ? 250 : 900),
      })
      .catch((err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err instanceof Error ? err : new Error(String(err)));
      });
  });
}
