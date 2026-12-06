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

const BRIDGE_SESSION_KEY = 'gemini_web_bridge_state';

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
let hydrated = false;
let lastWebStatus: WebSessionStatus = {
  state: 'unknown',
  availableModels: DEFAULT_WEB_MODELS,
};

export function __resetBridgeStateForTests(): void {
  bridgeTabId = null;
  bridgeConversationId = null;
  hydrated = false;
  lastWebStatus = { state: 'unknown', availableModels: DEFAULT_WEB_MODELS };
}

async function hydrateBridgeState(): Promise<void> {
  if (hydrated) return;
  hydrated = true;
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      const data = await chrome.storage.session.get(BRIDGE_SESSION_KEY);
      const saved = data[BRIDGE_SESSION_KEY] as
        | { bridgeTabId?: number | null; bridgeConversationId?: string | null }
        | undefined;
      if (saved) {
        if (typeof saved.bridgeTabId === 'number') bridgeTabId = saved.bridgeTabId;
        if (typeof saved.bridgeConversationId === 'string') {
          bridgeConversationId = saved.bridgeConversationId;
        }
      }
    }
  } catch {
    // session storage unavailable in test env
  }
}

async function persistBridgeState(): Promise<void> {
  try {
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      await chrome.storage.session.set({
        [BRIDGE_SESSION_KEY]: { bridgeTabId, bridgeConversationId },
      });
    }
  } catch {
    // ignore
  }
}

export async function handleBridgeTabRemoved(closedTabId: number): Promise<void> {
  await hydrateBridgeState();
  if (bridgeTabId === closedTabId) {
    bridgeTabId = null;
    bridgeConversationId = null;
    lastWebStatus = {
      ...lastWebStatus,
      state: 'unknown',
      tabId: undefined,
    };
    await persistBridgeState();
  }
}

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

function normalizeUrlCompare(url: string): string {
  return url.replace(/\/+$/, '');
}

async function ensureBridgeScriptInjected(tabId: number): Promise<void> {
  try {
    const ping = (await chrome.tabs.sendMessage(tabId, { type: 'GEMINI_WEB_CHECK' })) as {
      ok?: boolean;
    };
    if (ping?.ok) return;
  } catch {
    // Inject bridge dynamically if tab uses custom URL or bridge isn't loaded yet
  }
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['gemini-web-bridge.js'],
  });
  await new Promise((r) => setTimeout(r, 80));
}

async function checkTabSession(tabId: number): Promise<{
  status: WebSessionStatus;
  responseCount: number;
  url: string;
}> {
  try {
    const tab = await chrome.tabs.get(tabId);
    const tabUrl = tab.url || '';
    if (tabUrl.includes('accounts.google.com')) {
      return {
        status: {
          ...lastWebStatus,
          state: 'needs_signin',
          tabId,
          message: 'Sign in to your Google account on gemini.google.com to continue.',
        },
        responseCount: 0,
        url: tabUrl,
      };
    }

    await ensureBridgeScriptInjected(tabId);
    const res = (await chrome.tabs.sendMessage(tabId, { type: 'GEMINI_WEB_CHECK' })) as {
      ok?: boolean;
      data?: {
        signedIn?: boolean;
        ready?: boolean;
        currentModel?: string;
        responseCount?: number;
        url?: string;
      };
    };

    if (res?.ok && res.data?.signedIn && res.data?.ready) {
      return {
        status: {
          ...lastWebStatus,
          state: 'connected',
          tabId,
          currentModel: res.data.currentModel || lastWebStatus.currentModel,
          message: 'Connected via dedicated Chrome Gemini Web tab.',
        },
        responseCount: res.data.responseCount ?? 0,
        url: res.data.url || tabUrl,
      };
    }

    return {
      status: {
        ...lastWebStatus,
        state: 'needs_signin',
        tabId,
        message: 'Sign in to Gemini in Chrome to connect.',
      },
      responseCount: 0,
      url: tabUrl,
    };
  } catch (err) {
    return {
      status: {
        ...lastWebStatus,
        state: 'error',
        tabId,
        message: err instanceof Error ? err.message : String(err),
      },
      responseCount: 0,
      url: '',
    };
  }
}

// IMPORTANT: Never hijack arbitrary user-opened gemini.google.com tabs!
// Only inspect the dedicated tab created and owned by this extension.
async function findOwnedBridgeTab(geminiWebUrl: string): Promise<chrome.tabs.Tab | null> {
  await hydrateBridgeState();
  if (bridgeTabId === null) return null;

  try {
    const existing = await chrome.tabs.get(bridgeTabId);
    const expectedOrigin = getOriginSafe(geminiWebUrl);
    const tabUrl = existing.url || existing.pendingUrl || '';
    if (
      existing &&
      (!expectedOrigin ||
        tabUrl.startsWith(expectedOrigin) ||
        tabUrl.includes('accounts.google.com'))
    ) {
      return existing;
    }
  } catch {
    // Tab was closed
  }

  bridgeTabId = null;
  bridgeConversationId = null;
  await persistBridgeState();
  return null;
}

export async function probeExistingWebSession(
  geminiWebUrl = DEFAULT_GEMINI_WEB_URL
): Promise<WebSessionStatus> {
  const existing = await findOwnedBridgeTab(geminiWebUrl);
  if (!existing || typeof existing.id !== 'number') {
    lastWebStatus = {
      ...lastWebStatus,
      state: 'unknown',
      tabId: undefined,
      availableModels: lastWebStatus.availableModels ?? DEFAULT_WEB_MODELS,
    };
    return lastWebStatus;
  }
  const checked = await checkTabSession(existing.id);
  lastWebStatus = checked.status;
  return lastWebStatus;
}

export async function ensureGeminiWebSession(
  geminiWebUrl = DEFAULT_GEMINI_WEB_URL
): Promise<WebSessionStatus> {
  const existing = await findOwnedBridgeTab(geminiWebUrl);
  if (existing && typeof existing.id === 'number') {
    if (existing.status !== 'complete') {
      await waitForTabComplete(existing.id, 15000);
    }
    const checked = await checkTabSession(existing.id);
    lastWebStatus = checked.status;
    return lastWebStatus;
  }

  // Create a quiet, dedicated pinned background tab so user's existing Gemini tabs are NEVER touched
  const created = await chrome.tabs.create({
    url: geminiWebUrl,
    active: false,
    pinned: true,
  });

  if (typeof created.id !== 'number') {
    lastWebStatus = {
      ...lastWebStatus,
      state: 'error',
      message: 'Failed to open dedicated Gemini background tab.',
    };
    return lastWebStatus;
  }

  bridgeTabId = created.id;
  bridgeConversationId = null;
  await persistBridgeState();

  await waitForTabComplete(created.id, 15000);
  await new Promise((r) => setTimeout(r, 350));
  const checked = await checkTabSession(created.id);
  lastWebStatus = checked.status;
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
): Promise<{
  selected: boolean;
  currentModel: string;
  models: WebModelOption[];
  status: WebSessionStatus;
}> {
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
  const existing = await findOwnedBridgeTab(geminiWebUrl);
  if (existing && typeof existing.id === 'number') {
    await chrome.tabs.update(existing.id, { active: true, pinned: false });
    if (existing.windowId) {
      await chrome.windows.update(existing.windowId, { focused: true }).catch(() => {});
    }
    const checked = await checkTabSession(existing.id);
    lastWebStatus = checked.status;
    return lastWebStatus;
  }

  const created = await chrome.tabs.create({ url: geminiWebUrl, active: true });
  if (typeof created.id === 'number') {
    bridgeTabId = created.id;
    bridgeConversationId = null;
    await persistBridgeState();
    await waitForTabComplete(created.id, 15000);
    const checked = await checkTabSession(created.id);
    lastWebStatus = checked.status;
    return lastWebStatus;
  }
  return { ...lastWebStatus, state: 'error', message: 'Could not open Gemini sign-in tab.' };
}

export async function startNewGeminiWebChat(geminiWebUrl = DEFAULT_GEMINI_WEB_URL): Promise<void> {
  bridgeConversationId = null;
  await persistBridgeState();

  const existing = await findOwnedBridgeTab(geminiWebUrl);
  if (existing && typeof existing.id === 'number') {
    try {
      await ensureBridgeScriptInjected(existing.id);
      const res = (await chrome.tabs.sendMessage(existing.id, { type: 'GEMINI_WEB_NEW_CHAT' })) as {
        data?: { reset?: boolean; url?: string };
      };
      if (!res?.data?.reset || (res.data.url && normalizeUrlCompare(res.data.url) !== normalizeUrlCompare(geminiWebUrl))) {
        await chrome.tabs.update(existing.id, { url: geminiWebUrl });
        await waitForTabComplete(existing.id, 15000);
        await new Promise((r) => setTimeout(r, 250));
        await ensureBridgeScriptInjected(existing.id);
      }
    } catch {
      await chrome.tabs.update(existing.id, { url: geminiWebUrl }).catch(() => {});
      await waitForTabComplete(existing.id, 15000);
    }
  }
}

async function prepareThreadOnBridgeTab(
  tabId: number,
  geminiWebUrl: string,
  conversationId: string,
  existingWebThreadUrl?: string
): Promise<{ isFreshThread: boolean }> {
  await hydrateBridgeState();

  // Case 1: Already active on the exact same conversation in the owned bridge tab
  if (bridgeConversationId === conversationId) {
    return { isFreshThread: false };
  }

  const checked = await checkTabSession(tabId);

  // Case 2: Resuming an earlier Side Panel conversation from History with a saved thread URL
  if (existingWebThreadUrl) {
    if (normalizeUrlCompare(checked.url) !== normalizeUrlCompare(existingWebThreadUrl)) {
      await chrome.tabs.update(tabId, { url: existingWebThreadUrl });
      await waitForTabComplete(tabId, 15000);
      await new Promise((r) => setTimeout(r, 300));
      await ensureBridgeScriptInjected(tabId);
    }
    bridgeConversationId = conversationId;
    await persistBridgeState();
    return { isFreshThread: false };
  }

  // Case 3: Brand-new Side Panel conversation -> ALWAYS ensure a clean, empty Gemini thread
  const needsReset =
    checked.responseCount > 0 ||
    normalizeUrlCompare(checked.url) !== normalizeUrlCompare(geminiWebUrl);

  if (needsReset) {
    await startNewGeminiWebChat(geminiWebUrl);
  }

  bridgeConversationId = conversationId;
  await persistBridgeState();
  return { isFreshThread: true };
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
    existingWebThreadUrl?: string;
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
    message: 'Connecting to dedicated Gemini Web tab...',
  });

  const status = await ensureGeminiWebSession(webUrl);
  opts.onStatusChange?.(status);

  if (status.state !== 'connected' || typeof status.tabId !== 'number') {
    throw new Error(
      status.message || 'Sign in to Gemini at gemini.google.com in Chrome, then retry.'
    );
  }

  const tabId = status.tabId;
  const { isFreshThread } = await prepareThreadOnBridgeTab(
    tabId,
    webUrl,
    opts.conversationId,
    opts.existingWebThreadUrl
  );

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
        threadUrl?: string;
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
          webThreadUrl: m.threadUrl,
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
