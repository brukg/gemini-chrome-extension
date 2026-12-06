import type { StreamGenerateCallbacks, StreamGenerateParams, StreamGenerateResult } from '../gemini/client';
import { formatWebToolResultPrompt, buildWebAgentBootstrapPrompt, parseWebToolResponse } from '../gemini/web-protocol';
import { createId } from '../shared/messaging';
import { DEFAULT_GEMINI_WEB_URL } from '../shared/storage';
import type { GeminiContent, GeminiPart, WebSessionStatus } from '../shared/types';
import { waitForTabComplete } from './tab-manager';

let bridgeTabId: number | null = null;
let bridgeConversationId: string | null = null;
let lastWebStatus: WebSessionStatus = { state: 'unknown' };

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
        state: 'needs_signin',
        tabId,
        message: 'Sign in to your Google account on gemini.google.com to continue.',
      };
    }

    await ensureBridgeScriptInjected(tabId);
    const res = (await chrome.tabs.sendMessage(tabId, { type: 'GEMINI_WEB_CHECK' })) as {
      ok?: boolean;
      data?: { signedIn?: boolean; ready?: boolean; reason?: string };
    };

    if (res?.ok && res.data?.signedIn && res.data?.ready) {
      return {
        state: 'connected',
        tabId,
        message: 'Connected via signed-in Chrome Gemini session.',
      };
    }

    return {
      state: 'needs_signin',
      tabId,
      message: 'Sign in to Gemini in Chrome to connect.',
    };
  } catch (err) {
    return {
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
        (!expectedOrigin || (existing.url || '').startsWith(expectedOrigin) || (existing.url || '').includes('accounts.google.com'))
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
      (geminiWebUrl === DEFAULT_GEMINI_WEB_URL || (t.url || '').includes(new URL(geminiWebUrl).pathname))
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
    lastWebStatus = { state: 'unknown' };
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

  // Create a quiet background pinned tab in the user's current session so their cookies are reused without stealing focus
  const created = await chrome.tabs.create({
    url: geminiWebUrl,
    active: false,
    pinned: true,
  });

  if (typeof created.id !== 'number') {
    lastWebStatus = { state: 'error', message: 'Failed to open Gemini background tab.' };
    return lastWebStatus;
  }

  bridgeTabId = created.id;
  await waitForTabComplete(created.id, 15000);
  // Allow SPA hydration a brief moment
  await new Promise((r) => setTimeout(r, 350));
  lastWebStatus = await checkTabSession(created.id);
  return lastWebStatus;
}

export async function openGeminiSignInTab(geminiWebUrl = DEFAULT_GEMINI_WEB_URL): Promise<WebSessionStatus> {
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
  return { state: 'error', message: 'Could not open Gemini sign-in tab.' };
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
  isFreshThread: boolean
): {
  prompt: string;
  images: Array<{ mimeType: string; data: string; name: string }>;
} {
  const contents: GeminiContent[] = params.contents;
  const lastTurn = contents[contents.length - 1];
  const images: Array<{ mimeType: string; data: string; name: string }> = [];

  if (!lastTurn) {
    return { prompt: '', images };
  }

  for (const part of lastTurn.parts) {
    if (part.inlineData) {
      images.push({
        mimeType: part.inlineData.mimeType,
        data: part.inlineData.data,
        name: 'attachment.jpg',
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
      images,
    };
  }

  const userText = lastTurn.parts
    .filter((p) => typeof p.text === 'string')
    .map((p) => p.text!)
    .join('\n\n');

  if (!isFreshThread) {
    return { prompt: userText, images };
  }

  const hasTools = Boolean(params.tools && params.tools.length > 0);
  if (hasTools && params.tools) {
    const bootstrap = buildWebAgentBootstrapPrompt(params.tools, params.systemPrompt || '');
    return {
      prompt: `${bootstrap}\n\n---\n${userText}`,
      images,
    };
  }

  if (params.systemPrompt?.trim()) {
    return {
      prompt: `${params.systemPrompt.trim()}\n\n---\n${userText}`,
      images,
    };
  }

  return { prompt: userText, images };
}

export async function streamViaGeminiWeb(
  opts: {
    conversationId: string;
    geminiWebUrl?: string;
    onStatusChange?: (status: WebSessionStatus) => void;
    stabilityMs?: number;
  },
  params: StreamGenerateParams,
  callbacks: StreamGenerateCallbacks = {},
  signal?: AbortSignal
): Promise<StreamGenerateResult> {
  const webUrl = opts.geminiWebUrl || DEFAULT_GEMINI_WEB_URL;
  opts.onStatusChange?.({ state: 'connecting', message: 'Connecting to Gemini in Chrome...' });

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

  const { prompt, images } = buildWebPromptForTurn(params, isFreshThread);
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
          // Hold back fenced tool JSON blocks so raw JSON doesn't flash into the chat bubble
          const fenceStart = m.fullText.indexOf('```gemini_tool');
          const safePrefix = fenceStart === -1 ? m.fullText : m.fullText.slice(0, fenceStart).trimEnd();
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
        });
      } else if (m.type === 'GEMINI_WEB_ERROR') {
        if (settled) return;
        settled = true;
        cleanup();
        if (m.needsSignIn) {
          lastWebStatus = {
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
        images,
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
