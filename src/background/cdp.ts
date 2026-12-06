import type { ConsoleLogEntry } from '../shared/types';

const attachedTabs = new Set<number>();
const cdpLogsByTab = new Map<number, ConsoleLogEntry[]>();
let listenersInstalled = false;

const MAX_LOGS_PER_TAB = 80;

function pushCdpLog(tabId: number, entry: ConsoleLogEntry): void {
  const existing = cdpLogsByTab.get(tabId) ?? [];
  existing.push(entry);
  if (existing.length > MAX_LOGS_PER_TAB) {
    existing.splice(0, existing.length - MAX_LOGS_PER_TAB);
  }
  cdpLogsByTab.set(tabId, existing);
}

export function installCdpListeners(): void {
  if (listenersInstalled || typeof chrome === 'undefined' || !chrome.debugger) return;
  listenersInstalled = true;

  chrome.debugger.onDetach.addListener((source) => {
    if (typeof source.tabId === 'number') {
      attachedTabs.delete(source.tabId);
    }
  });

  chrome.debugger.onEvent.addListener((source, method, params) => {
    if (typeof source.tabId !== 'number') return;
    const tabId = source.tabId;
    const p = (params ?? {}) as Record<string, unknown>;

    if (method === 'Runtime.consoleAPICalled') {
      const type = String(p.type || 'log');
      const level = type === 'error' ? 'error' : type === 'warning' ? 'warn' : 'info';
      const args = Array.isArray(p.args) ? p.args : [];
      const text = args
        .map((a) => {
          const obj = a as { value?: unknown; description?: string };
          return obj.value !== undefined ? String(obj.value) : obj.description || '';
        })
        .filter(Boolean)
        .join(' ');
      if (text) {
        pushCdpLog(tabId, {
          level,
          source: 'cdp',
          text: text.slice(0, 600),
          timestamp: Date.now(),
        });
      }
    } else if (method === 'Log.entryAdded') {
      const entry = (p.entry ?? {}) as { level?: string; text?: string; url?: string };
      if (entry.text) {
        const lvl = entry.level === 'error' ? 'error' : entry.level === 'warning' ? 'warn' : 'info';
        pushCdpLog(tabId, {
          level: lvl,
          source: 'cdp',
          text: entry.text.slice(0, 600),
          timestamp: Date.now(),
          url: entry.url,
        });
      }
    } else if (method === 'Network.responseReceived') {
      const response = (p.response ?? {}) as { status?: number; statusText?: string; url?: string };
      if (typeof response.status === 'number' && response.status >= 400) {
        pushCdpLog(tabId, {
          level: 'error',
          source: 'network',
          text: `HTTP ${response.status} ${response.statusText || ''} — ${response.url || ''}`.trim(),
          timestamp: Date.now(),
          url: response.url,
        });
      }
    }
  });
}

export async function attachDebugger(tabId: number): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.permissions?.contains) {
    const hasPerm = await chrome.permissions.contains({ permissions: ['debugger'] });
    if (!hasPerm) {
      throw new Error(
        "Enhanced CDP permission not granted. Enable 'Enhanced CDP Debugger' in Settings to authorize chrome.debugger."
      );
    }
  }
  if (typeof chrome === 'undefined' || !chrome.debugger) {
    throw new Error(
      "Enhanced CDP debugger API is unavailable. Enable 'Enhanced CDP Debugger' in Settings first."
    );
  }
  installCdpListeners();
  if (attachedTabs.has(tabId)) return;

  await chrome.debugger.attach({ tabId }, '1.3');
  attachedTabs.add(tabId);

  try {
    await chrome.debugger.sendCommand({ tabId }, 'Runtime.enable');
    await chrome.debugger.sendCommand({ tabId }, 'Log.enable');
    await chrome.debugger.sendCommand({ tabId }, 'Network.enable');
  } catch {
    // Some pages may disallow certain domains; continue gracefully
  }
}

export async function detachDebugger(tabId: number): Promise<void> {
  if (!attachedTabs.has(tabId)) return;
  attachedTabs.delete(tabId);
  try {
    await chrome.debugger.detach({ tabId });
  } catch {
    // Already detached or tab closed
  }
}

export async function detachAllDebuggers(): Promise<void> {
  const ids = Array.from(attachedTabs);
  for (const id of ids) {
    await detachDebugger(id);
  }
}

export async function withDebugger<T>(tabId: number, fn: () => Promise<T>): Promise<T> {
  const wasAttached = attachedTabs.has(tabId);
  await attachDebugger(tabId);
  try {
    return await fn();
  } finally {
    if (!wasAttached) {
      await detachDebugger(tabId);
    }
  }
}

export async function cdpCaptureScreenshot(tabId: number): Promise<string> {
  return withDebugger(tabId, async () => {
    const res = (await chrome.debugger.sendCommand({ tabId }, 'Page.captureScreenshot', {
      format: 'jpeg',
      quality: 82,
    })) as { data: string };
    return `data:image/jpeg;base64,${res.data}`;
  });
}

export async function cdpGetFullAXTree(
  tabId: number,
  maxNodes = 200
): Promise<{ tree: string; nodeCount: number }> {
  return withDebugger(tabId, async () => {
    await chrome.debugger.sendCommand({ tabId }, 'Accessibility.enable');
    const result = (await chrome.debugger.sendCommand({ tabId }, 'Accessibility.getFullAXTree', {
      depth: 8,
    })) as {
      nodes?: Array<{
        ignored?: boolean;
        role?: { value?: string };
        name?: { value?: string };
        value?: { value?: unknown };
      }>;
    };

    const rawNodes = result.nodes ?? [];
    const lines: string[] = [];
    for (const node of rawNodes) {
      if (node.ignored) continue;
      const role = node.role?.value || 'unknown';
      const name = node.name?.value || '';
      if (!name && ['generic', 'none', 'InlineTextBox', 'StaticText'].includes(role)) continue;
      const valStr =
        node.value?.value !== undefined && node.value.value !== ''
          ? ` value=${JSON.stringify(String(node.value.value).slice(0, 80))}`
          : '';
      lines.push(`${role}${name ? ` ${JSON.stringify(name.slice(0, 100))}` : ''}${valStr}`);
      if (lines.length >= maxNodes) break;
    }

    return {
      tree: lines.join('\n'),
      nodeCount: rawNodes.length,
    };
  });
}

export async function cdpEvaluateJs(tabId: number, code: string): Promise<unknown> {
  return withDebugger(tabId, async () => {
    const expression = `(async () => { ${code.includes('return ') ? code : `return (${code});`} })()`;
    const result = (await chrome.debugger.sendCommand({ tabId }, 'Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })) as {
      result?: { value?: unknown; description?: string; type?: string };
      exceptionDetails?: { text?: string; exception?: { description?: string } };
    };

    if (result.exceptionDetails) {
      const msg =
        result.exceptionDetails.exception?.description ||
        result.exceptionDetails.text ||
        'JavaScript evaluation failed';
      throw new Error(msg);
    }

    return result.result?.value ?? result.result?.description ?? null;
  });
}

export function getCdpLogs(tabId: number, levelFilter?: string): ConsoleLogEntry[] {
  const entries = cdpLogsByTab.get(tabId) ?? [];
  if (!levelFilter || levelFilter === 'all') {
    return [...entries];
  }
  return entries.filter((e) => e.level === levelFilter);
}
