import { isRestrictedUrl, isSafeNavigationUrl } from '../shared/safety';
import type { ContentRequest, ContentResponse, Rect, TabInfo } from '../shared/types';
import { cdpCaptureScreenshot } from './cdp';
import { getBridgeTabId } from './gemini-web';

function getOwnExtensionPrefix(): string {
  try {
    return chrome.runtime.getURL('');
  } catch {
    return 'chrome-extension://';
  }
}

export function toTabInfo(tab: chrome.tabs.Tab): TabInfo {
  const url = tab.url || tab.pendingUrl || '';
  return {
    id: tab.id ?? -1,
    windowId: tab.windowId ?? -1,
    title: tab.title || 'Untitled tab',
    url,
    favIconUrl: tab.favIconUrl,
    active: Boolean(tab.active),
    groupId: tab.groupId ?? -1,
    restricted: isRestrictedUrl(url),
  };
}

export async function listWindowTabs(): Promise<TabInfo[]> {
  const ownPrefix = getOwnExtensionPrefix();
  const bridgeId = getBridgeTabId();
  let tabs: chrome.tabs.Tab[] = [];
  try {
    const win = await chrome.windows.getLastFocused({ populate: true, windowTypes: ['normal'] });
    tabs = win.tabs ?? [];
  } catch {
    tabs = await chrome.tabs.query({ currentWindow: true });
  }
  if (tabs.length === 0) {
    tabs = await chrome.tabs.query({});
  }
  return tabs
    .filter(
      (t) =>
        typeof t.id === 'number' &&
        t.id !== bridgeId &&
        !(t.url || '').startsWith(ownPrefix)
    )
    .map(toTabInfo);
}

export async function getTargetTab(preferredTabId?: number): Promise<TabInfo | null> {
  const ownPrefix = getOwnExtensionPrefix();
  const bridgeId = getBridgeTabId();

  if (typeof preferredTabId === 'number' && preferredTabId > 0) {
    try {
      const tab = await chrome.tabs.get(preferredTabId);
      if (tab && tab.id !== bridgeId && !(tab.url || '').startsWith(ownPrefix)) {
        return toTabInfo(tab);
      }
    } catch {
      // Tab may have closed; fall through
    }
  }

  let candidateTabs: chrome.tabs.Tab[] = [];
  try {
    const lastWin = await chrome.windows.getLastFocused({ populate: true, windowTypes: ['normal'] });
    candidateTabs = lastWin.tabs ?? [];
  } catch {
    candidateTabs = [];
  }

  const pickBestFromList = (list: chrome.tabs.Tab[]): chrome.tabs.Tab | undefined => {
    const nonSelf = list.filter(
      (t) =>
        typeof t.id === 'number' &&
        t.id !== bridgeId &&
        !(t.url || '').startsWith(ownPrefix)
    );
    const activeNonSelf = nonSelf.find((t) => t.active);
    if (activeNonSelf && !isRestrictedUrl(activeNonSelf.url)) {
      return activeNonSelf;
    }
    const httpTabs = nonSelf
      .filter((t) => !isRestrictedUrl(t.url))
      .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));
    if (httpTabs[0]) return httpTabs[0];
    return activeNonSelf ?? nonSelf[0];
  };

  let chosen = pickBestFromList(candidateTabs);
  if (!chosen) {
    const allTabs = await chrome.tabs.query({});
    chosen = pickBestFromList(allTabs);
  }

  return chosen ? toTabInfo(chosen) : null;
}

export async function ensureContentScript(tabId: number): Promise<void> {
  const tab = await chrome.tabs.get(tabId);
  const url = tab.url || '';
  if (isRestrictedUrl(url)) {
    throw new Error(`Cannot access restricted browser page (${url}).`);
  }
  try {
    const ping = (await chrome.tabs.sendMessage(tabId, { type: 'PING' })) as ContentResponse;
    if (ping?.ok) return;
  } catch {
    // Inject content script dynamically if not yet present
  }

  await chrome.scripting.executeScript({
    target: { tabId },
    files: ['content.js'],
  });
  await new Promise((r) => setTimeout(r, 60));
}

export async function sendToContent<T = Record<string, unknown>>(
  tabId: number,
  request: ContentRequest
): Promise<T> {
  try {
    const response = (await chrome.tabs.sendMessage(tabId, request)) as ContentResponse<T>;
    if (!response) {
      throw new Error('No response from page content script.');
    }
    if (!response.ok) {
      throw new Error(response.error || 'Content script action failed.');
    }
    return (response.data ?? {}) as T;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/receiving end does not exist|could not establish connection/i.test(message)) {
      await ensureContentScript(tabId);
      const retry = (await chrome.tabs.sendMessage(tabId, request)) as ContentResponse<T>;
      if (!retry?.ok) {
        throw new Error(retry?.error || 'Content script action failed after injection.');
      }
      return (retry.data ?? {}) as T;
    }
    throw err;
  }
}

export async function waitForTabComplete(tabId: number, timeoutMs = 15000): Promise<void> {
  try {
    const tab = await chrome.tabs.get(tabId);
    if (tab.status === 'complete') return;
  } catch {
    return;
  }

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
      resolve();
    };

    const onUpdated = (updatedTabId: number, changeInfo: { status?: string }) => {
      if (updatedTabId === tabId && changeInfo.status === 'complete') {
        finish();
      }
    };

    const timer = setTimeout(finish, timeoutMs);
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

export async function navigateTab(
  tabId: number,
  opts: { url?: string; action?: 'back' | 'forward' | 'reload' }
): Promise<TabInfo> {
  if (opts.url) {
    if (!isSafeNavigationUrl(opts.url)) {
      throw new Error(`Blocked navigation to unsafe URL "${opts.url}". Only http:// and https:// are allowed.`);
    }
    await chrome.tabs.update(tabId, { url: opts.url });
  } else if (opts.action === 'back') {
    await chrome.tabs.goBack(tabId);
  } else if (opts.action === 'forward') {
    await chrome.tabs.goForward(tabId);
  } else if (opts.action === 'reload') {
    await chrome.tabs.reload(tabId);
  } else {
    throw new Error('navigate requires either url or action.');
  }

  await waitForTabComplete(tabId, 15000);
  const updated = await chrome.tabs.get(tabId);
  return toTabInfo(updated);
}

export async function openNewTab(opts: {
  url: string;
  active?: boolean;
  groupInGemini?: boolean;
}): Promise<TabInfo> {
  if (!isSafeNavigationUrl(opts.url)) {
    throw new Error(`Blocked opening unsafe URL "${opts.url}". Only http:// and https:// are allowed.`);
  }
  const created = await chrome.tabs.create({
    url: opts.url,
    active: opts.active !== false,
  });
  if (typeof created.id === 'number') {
    await waitForTabComplete(created.id, 15000);
    if (opts.groupInGemini) {
      await groupTabsInGeminiGroup([created.id], 'Gemini').catch(() => {});
    }
    const fresh = await chrome.tabs.get(created.id);
    return toTabInfo(fresh);
  }
  return toTabInfo(created);
}

export async function switchToTab(tabId: number): Promise<TabInfo> {
  const updated =
    (await chrome.tabs.update(tabId, { active: true })) ?? (await chrome.tabs.get(tabId));
  if (updated.windowId) {
    await chrome.windows.update(updated.windowId, { focused: true }).catch(() => {});
  }
  return toTabInfo(updated);
}

export async function closeTabById(tabId: number): Promise<void> {
  await chrome.tabs.remove(tabId);
}

export async function groupTabsInGeminiGroup(
  tabIds: number[],
  title = 'Gemini'
): Promise<number> {
  const validIds: number[] = [];
  for (const id of tabIds) {
    try {
      const t = await chrome.tabs.get(id);
      if (typeof t.id === 'number' && !isRestrictedUrl(t.url)) {
        validIds.push(t.id);
      }
    } catch {
      // skip invalid tab
    }
  }

  if (validIds.length === 0) {
    throw new Error('No groupable HTTP(S) tabs selected.');
  }

  const firstTab = await chrome.tabs.get(validIds[0]);
  const existingGroups = await chrome.tabGroups.query({
    windowId: firstTab.windowId,
    title,
  });

  const groupId =
    existingGroups.length > 0
      ? await chrome.tabs.group({ groupId: existingGroups[0].id, tabIds: validIds as [number, ...number[]] })
      : await chrome.tabs.group({ tabIds: validIds as [number, ...number[]] });

  await chrome.tabGroups.update(groupId, {
    title,
    color: 'blue',
    collapsed: false,
  });

  return groupId;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function processCapturedImage(
  dataUrl: string,
  options: { crop?: Rect & { devicePixelRatio?: number }; maxWidth?: number }
): Promise<{ mimeType: string; data: string; previewDataUrl: string }> {
  const fallbackSplit = () => {
    const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
    if (!match) {
      throw new Error('Unexpected screenshot data URL format.');
    }
    return { mimeType: match[1], data: match[2], previewDataUrl: dataUrl };
  };

  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
    return fallbackSplit();
  }

  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    const bitmap = await createImageBitmap(blob);

    let sx = 0;
    let sy = 0;
    let sw = bitmap.width;
    let sh = bitmap.height;

    if (options.crop) {
      const dpr = options.crop.devicePixelRatio || 1;
      sx = Math.max(0, Math.round(options.crop.x * dpr));
      sy = Math.max(0, Math.round(options.crop.y * dpr));
      sw = Math.max(1, Math.min(bitmap.width - sx, Math.round(options.crop.width * dpr)));
      sh = Math.max(1, Math.min(bitmap.height - sy, Math.round(options.crop.height * dpr)));
    }

    const maxWidth = options.maxWidth ?? 1280;
    const scale = sw > maxWidth ? maxWidth / sw : 1;
    const dw = Math.max(1, Math.round(sw * scale));
    const dh = Math.max(1, Math.round(sh * scale));

    const canvas = new OffscreenCanvas(dw, dh);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return fallbackSplit();
    }

    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, dw, dh);
    bitmap.close();

    const outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
    const outBuffer = await outBlob.arrayBuffer();
    const base64 = arrayBufferToBase64(outBuffer);
    return {
      mimeType: 'image/jpeg',
      data: base64,
      previewDataUrl: `data:image/jpeg;base64,${base64}`,
    };
  } catch {
    return fallbackSplit();
  }
}

export async function captureTabScreenshot(
  tabId: number,
  options: { crop?: Rect & { devicePixelRatio?: number }; enableCdp?: boolean; maxWidth?: number } = {}
): Promise<{ mimeType: string; data: string; previewDataUrl: string }> {
  const tab = await chrome.tabs.get(tabId);
  let rawDataUrl: string;

  if (tab.active) {
    rawDataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  } else if (options.enableCdp) {
    rawDataUrl = await cdpCaptureScreenshot(tabId);
  } else {
    // Briefly activate tab if it isn't active in its window (e.g., if user popped out panel)
    await chrome.tabs.update(tabId, { active: true });
    await new Promise((r) => setTimeout(r, 80));
    rawDataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
  }

  return processCapturedImage(rawDataUrl, options);
}
