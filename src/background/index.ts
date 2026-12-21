import { validateConnection } from '../gemini/client';
import { formatPrefixedWebChatTitle } from '../gemini/web-http';
import { buildAttachmentsContextBlock } from '../shared/attachments';
import {
  COMMAND_IDS,
  CONTEXT_MENU_IDS,
  createId,
  QUEUED_ACTION_KEY,
  SCHEDULE_ALARM_PREFIX,
  SIDEPANEL_PORT_NAME,
} from '../shared/messaging';
import { mergeModels, CURATED_MODELS } from '../shared/models';
import {
  buildQuickCheckPrompt,
  buildQuickCheckTitle,
  QUICK_CHECK_ACTION_LABELS,
} from '../shared/quick-check-prompts';
import { isRestrictedUrl } from '../shared/safety';
import {
  deleteConversation,
  deleteSchedule,
  deleteShortcut,
  getConversation,
  getSettings,
  getStoredActiveConversationId,
  listConversations,
  listScheduleLogs,
  listSchedules,
  listShortcuts,
  resolveActiveConversationId,
  saveConversation,
  saveSchedule,
  saveSettings,
  saveShortcut,
  setActiveConversationId,
  updateSitePermission,
} from '../shared/storage';
import type {
  ActiveRunInfo,
  ApprovalDecision,
  Attachment,
  BackgroundToPanelEvent,
  ConsoleLogEntry,
  Conversation,
  ExtensionSettings,
  ExtensionStateSnapshot,
  HumanHandoffRequest,
  PageSnapshot,
  PanelToBackgroundMessage,
  PendingApproval,
  QueuedPanelAction,
  QuickCheckAction,
  QuickCheckTarget,
  RecordedStep,
  TabInfo,
} from '../shared/types';
import { runAgentTurn } from './agent-loop';
import { detachAllDebuggers, getCdpLogs, installCdpListeners } from './cdp';
import {
  ensureGeminiDnrRules,
  ensureGeminiWebSession,
  listGeminiWebModels,
  openGeminiDrivePicker,
  openGeminiSignInTab,
  probeExistingWebSession,
  renameGeminiWebChat,
  selectGeminiWebModel,
  startNewGeminiWebChat,
} from './gemini-web';
import { createStreamProvider } from './provider';
import { executeScheduledTask, syncSchedulesToAlarms } from './scheduler';
import {
  captureTabScreenshot,
  getTargetTab,
  groupTabsInGeminiGroup,
  listWindowTabs,
  sendToContent,
} from './tab-manager';
import { executeBrowserTool } from './tool-executor';

const connectedPorts = new Set<chrome.runtime.Port>();

let currentSettingsCache: ExtensionSettings | null = null;
let activeRunController: AbortController | null = null;
let activeRunInfo: ActiveRunInfo | null = null;
let activeOverlayTabId: number | undefined;
let detachedPopupWindowId: number | null = null;
let activeInlineController: AbortController | null = null;
let activeInlineRunId: string | null = null;
let activeInlineLiveState: { conversation: Conversation; runId: string } | null = null;

function abortInlineRun(runId?: string): void {
  if (activeInlineController && (!runId || activeInlineRunId === runId)) {
    activeInlineController.abort();
    activeInlineController = null;
    activeInlineRunId = null;
  }
}

let pendingApprovalState: {
  approval: PendingApproval;
  resolve: (decision: ApprovalDecision) => void;
} | null = null;

let pendingHandoffState: {
  handoff: HumanHandoffRequest;
  resolve: (res: { resumed: boolean; note?: string }) => void;
} | null = null;

let recordingState: {
  active: boolean;
  tabId: number | null;
  steps: RecordedStep[];
} = {
  active: false,
  tabId: null,
  steps: [],
};

function broadcast(event: BackgroundToPanelEvent): void {
  for (const port of connectedPorts) {
    try {
      port.postMessage(event);
    } catch {
      connectedPorts.delete(port);
    }
  }
}

async function getQueuedAction(): Promise<QueuedPanelAction | null> {
  const res = await chrome.storage.local.get(QUEUED_ACTION_KEY);
  return (res[QUEUED_ACTION_KEY] as QueuedPanelAction | undefined) ?? null;
}

async function setQueuedAction(action: QueuedPanelAction | null): Promise<void> {
  if (action) {
    await chrome.storage.local.set({ [QUEUED_ACTION_KEY]: action });
    broadcast({ type: 'QUEUED_ACTION', action });
  } else {
    await chrome.storage.local.remove(QUEUED_ACTION_KEY);
  }
}

async function buildStateSnapshot(): Promise<ExtensionStateSnapshot> {
  const [
    settings,
    conversations,
    shortcuts,
    schedules,
    scheduleLogs,
    activeTab,
    openTabs,
    queuedAction,
  ] = await Promise.all([
    getSettings(),
    listConversations(),
    listShortcuts(),
    listSchedules(),
    listScheduleLogs(),
    getTargetTab(),
    listWindowTabs(),
    getQueuedAction(),
  ]);

  currentSettingsCache = settings;
  let lastNormalWindowId: number | null =
    typeof activeTab?.windowId === 'number' && activeTab.windowId > 0
      ? activeTab.windowId
      : null;
  if (lastNormalWindowId === null && chrome.windows?.getLastFocused) {
    const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
    if (typeof win?.id === 'number') {
      lastNormalWindowId = win.id;
    }
  }
  const activeConversationId =
    activeRunInfo?.conversationId &&
    conversations.some((c) => c.id === activeRunInfo?.conversationId)
      ? activeRunInfo.conversationId
      : await resolveActiveConversationId(conversations);
  const webSession =
    settings.authProvider === 'web'
      ? await probeExistingWebSession(settings.geminiWebUrl)
      : { state: 'unknown' as const };

  return {
    settings,
    webSession,
    conversations,
    activeConversationId,
    shortcuts,
    schedules,
    scheduleLogs,
    activeTab,
    openTabs,
    lastNormalWindowId,
    activeRun: activeRunInfo,
    pendingApproval: pendingApprovalState?.approval ?? null,
    pendingHandoff: pendingHandoffState?.handoff ?? null,
    recording: recordingState,
    queuedAction,
  };
}

async function broadcastTabsChanged(): Promise<void> {
  const [activeTab, openTabs] = await Promise.all([getTargetTab(), listWindowTabs()]);
  broadcast({ type: 'ACTIVE_TAB_CHANGED', activeTab, openTabs });
}

async function openOrFocusDetachedPopup(opts?: {
  conversationId?: string;
}): Promise<{ ok: boolean; windowId?: number }> {
  if (opts?.conversationId) {
    if (activeInlineLiveState?.conversation.id === opts.conversationId) {
      await saveConversation(activeInlineLiveState.conversation);
    }
    await setActiveConversationId(opts.conversationId);
    broadcast({ type: 'ACTIVE_CONVERSATION_UPDATED', conversationId: opts.conversationId });
  }

  const popupUrlPrefix = chrome.runtime.getURL('sidepanel.html');
  let existingWindow: chrome.windows.Window | null = null;

  if (detachedPopupWindowId !== null && chrome.windows?.get) {
    try {
      existingWindow = await chrome.windows.get(detachedPopupWindowId);
    } catch {
      detachedPopupWindowId = null;
      existingWindow = null;
    }
  }

  if (!existingWindow && chrome.windows?.getAll) {
    try {
      const popups = await chrome.windows.getAll({ populate: true, windowTypes: ['popup'] });
      existingWindow =
        popups.find((win) =>
          (win.tabs ?? []).some((t) => (t.url || t.pendingUrl || '').startsWith(popupUrlPrefix))
        ) ?? null;
    } catch {
      existingWindow = null;
    }
  }

  if (existingWindow?.id !== undefined) {
    detachedPopupWindowId = existingWindow.id;
    await chrome.windows.update(existingWindow.id, { focused: true }).catch(() => {});
    return { ok: true, windowId: existingWindow.id };
  }

  const normalWin = chrome.windows?.getLastFocused
    ? await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null)
    : null;

  const width = 440;
  const height = Math.min(760, Math.max(580, (normalWin?.height ?? 760) - 80));
  const createData: chrome.windows.CreateData = {
    url: chrome.runtime.getURL('sidepanel.html?detached=1'),
    type: 'popup',
    width,
    height,
    focused: true,
  };
  if (typeof normalWin?.left === 'number' && typeof normalWin?.width === 'number') {
    createData.left = Math.max(0, normalWin.left + normalWin.width - width - 20);
  }
  if (typeof normalWin?.top === 'number') {
    createData.top = Math.max(0, normalWin.top + 60);
  }

  const created = await chrome.windows.create(createData);
  detachedPopupWindowId = created?.id ?? null;
  return { ok: true, windowId: created?.id };
}

function abortCurrentRun(): void {
  if (activeRunController) {
    activeRunController.abort();
  }
  if (pendingApprovalState) {
    pendingApprovalState.resolve('deny');
    pendingApprovalState = null;
  }
  if (pendingHandoffState) {
    pendingHandoffState.resolve({ resumed: false });
    pendingHandoffState = null;
  }
}

async function buildPageContextString(
  activeTab: TabInfo | null,
  attachedTabIds: number[],
  autoAttachPageContext: boolean
): Promise<{ promptContext: string; attachedTabs: TabInfo[] }> {
  const sections: string[] = [];
  const attachedTabs: TabInfo[] = [];

  if (autoAttachPageContext && activeTab && !activeTab.restricted) {
    try {
      const page = await sendToContent<{ text: string; url: string; title: string }>(activeTab.id, {
        type: 'GET_PAGE_TEXT',
        limit: 8000,
      });
      sections.push(
        `[Active Tab Context — "${page.title}" (${page.url})]\n${page.text.slice(0, 8000)}`
      );
    } catch {
      // Ignore if page blocks script injection
    }
  }

  const allTabs = await listWindowTabs();
  for (const tid of attachedTabIds) {
    if (activeTab && tid === activeTab.id) continue;
    const tab = allTabs.find((t) => t.id === tid);
    if (!tab) continue;
    attachedTabs.push(tab);
    if (!tab.restricted) {
      try {
        const page = await sendToContent<{ text: string; url: string; title: string }>(tab.id, {
          type: 'GET_PAGE_TEXT',
          limit: 5000,
        });
        sections.push(
          `[Attached Tab #${tab.id} — "${page.title}" (${page.url})]\n${page.text.slice(0, 5000)}`
        );
      } catch {
        sections.push(`[Attached Tab #${tab.id} — "${tab.title}" (${tab.url})]`);
      }
    }
  }

  return {
    promptContext: sections.join('\n\n'),
    attachedTabs,
  };
}

function syncGeminiWebChatTitleIfNeeded(
  conversation: Conversation,
  settings: ExtensionSettings
): Promise<void> {
  return (async () => {
    if (settings.authProvider !== 'web') return;
    const cid = conversation.webChatMetadata?.cid;
    if (!cid) return;

    const prefixedTitle = formatPrefixedWebChatTitle(
      conversation.title,
      settings.webChatTitlePrefix
    );
    if (!prefixedTitle) return;
    if (conversation.webChatMetadata?.syncedWebTitle === prefixedTitle) return;

    let res = await renameGeminiWebChat({
      cid,
      title: prefixedTitle,
      geminiWebUrl: settings.geminiWebUrl,
    });
    if (!res.ok) {
      await new Promise((r) => setTimeout(r, 1200));
      res = await renameGeminiWebChat({
        cid,
        title: prefixedTitle,
        geminiWebUrl: settings.geminiWebUrl,
      });
    }

    if (res.ok) {
      const latest = await getConversation(conversation.id);
      if (latest && latest.webChatMetadata?.cid === cid) {
        latest.webChatMetadata = {
          ...latest.webChatMetadata,
          syncedWebTitle: prefixedTitle,
        };
        const list = await saveConversation(latest);
        broadcast({ type: 'CONVERSATIONS_UPDATED', conversations: list });
      }
    }
  })().catch(() => {
    // Non-fatal: never interrupt chat flows if title rename fails
  });
}

async function handleSendMessage(msg: Extract<PanelToBackgroundMessage, { type: 'SEND_MESSAGE' }>): Promise<void> {
  if (activeRunController) {
    abortCurrentRun();
  }

  const settings = await getSettings();
  const effectiveSettings: ExtensionSettings = {
    ...settings,
    permissionMode: msg.permissionMode,
    model: msg.model,
  };
  currentSettingsCache = effectiveSettings;

  let conversation: Conversation | null = msg.conversationId
    ? await getConversation(msg.conversationId)
    : null;

  if (!conversation) {
    conversation = {
      id: msg.conversationId || createId('conv'),
      title: msg.text.trim().slice(0, 60) || 'New Chat',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      mode: msg.mode,
      model: msg.model,
      uiMessages: [],
      apiContents: [],
    };
  }

  await setActiveConversationId(conversation.id);

  const runId = createId('run');
  const controller = new AbortController();
  activeRunController = controller;
  activeRunInfo = {
    runId,
    conversationId: conversation.id,
    status: 'running',
    statusText: 'Thinking...',
  };

  const activeTab = await getTargetTab();
  let currentTabId = activeTab?.id;
  activeOverlayTabId = currentTabId;

  const { promptContext, attachedTabs } = await buildPageContextString(
    activeTab,
    msg.attachedTabIds,
    msg.autoAttachPageContext
  );
  const attachmentsBlock = buildAttachmentsContextBlock(msg.attachments);
  const combinedContext = [promptContext, attachmentsBlock].filter(Boolean).join('\n\n');

  broadcast({
    type: 'RUN_STARTED',
    runId,
    conversationId: conversation.id,
    statusText: 'Thinking...',
  });

  try {
    const streamProvider = createStreamProvider(effectiveSettings, conversation.id, {
      getWebThreadUrl: () => conversation!.webThreadUrl,
      getWebChatMetadata: () => conversation!.webChatMetadata,
      webModel: msg.webModel || effectiveSettings.webModel,
      activeTools: msg.activeTools,
      onWebStatusChange: (status) => {
        broadcast({ type: 'WEB_SESSION_UPDATED', status });
      },
    });

    const finalConv = await runAgentTurn(
      {
        streamGenerate: streamProvider,
        executeTool: (name, args) =>
          executeBrowserTool(name, args, {
            runId,
            getSettings: () => currentSettingsCache ?? effectiveSettings,
            onAllowSite: async (host) => {
              const updated = await updateSitePermission(host, 'auto-safe');
              currentSettingsCache = { ...updated, permissionMode: msg.permissionMode, model: msg.model };
              broadcast({ type: 'SETTINGS_UPDATED', settings: updated });
            },
            requestApproval: (approval) =>
              new Promise<ApprovalDecision>((resolve) => {
                if (activeRunInfo) {
                  activeRunInfo.status = 'awaiting_approval';
                  activeRunInfo.statusText = `Awaiting approval: ${approval.toolName}`;
                }
                pendingApprovalState = { approval, resolve };
                broadcast({ type: 'APPROVAL_REQUEST', approval });
              }),
            requestHumanHandoff: (handoff) =>
              new Promise<{ resumed: boolean; note?: string }>((resolve) => {
                if (activeRunInfo) {
                  activeRunInfo.status = 'awaiting_handoff';
                  activeRunInfo.statusText = 'Waiting for user';
                }
                pendingHandoffState = { handoff, resolve };
                broadcast({ type: 'HUMAN_HANDOFF', handoff });
              }),
            getActiveTabId: () => currentTabId,
            setActiveTabId: (newTabId) => {
              if (currentTabId && currentTabId !== newTabId) {
                sendToContent(currentTabId, { type: 'SET_AGENT_OVERLAY', active: false }).catch(() => {});
              }
              currentTabId = newTabId;
              activeOverlayTabId = newTabId;
            },
          }),
        setOverlay: async (active, statusText) => {
          const targetId = activeOverlayTabId ?? currentTabId;
          if (typeof targetId === 'number') {
            await sendToContent(targetId, {
              type: 'SET_AGENT_OVERLAY',
              active,
              statusText,
            }).catch(() => {});
          }
        },
        saveConversation: async (conv) => {
          const list = await saveConversation(conv);
          broadcast({ type: 'CONVERSATIONS_UPDATED', conversations: list });
        },
        onTextDelta: (delta) => {
          broadcast({ type: 'TEXT_DELTA', runId, conversationId: conversation!.id, delta });
        },
        onThoughtDelta: (delta) => {
          broadcast({ type: 'THOUGHT_DELTA', runId, conversationId: conversation!.id, delta });
        },
        onToolStart: (step) => {
          broadcast({ type: 'TOOL_START', runId, conversationId: conversation!.id, step });
        },
        onToolEnd: (step) => {
          broadcast({ type: 'TOOL_END', runId, conversationId: conversation!.id, step });
        },
        onConversationUpdate: (conv) => {
          broadcast({ type: 'CONVERSATION_UPDATED', conversation: conv });
        },
      },
      {
        conversation,
        userText: msg.text,
        attachments: msg.attachments,
        pageContextPrompt: combinedContext || undefined,
        mode: msg.mode,
        model: msg.model,
        settings: effectiveSettings,
        activeTab,
        attachedTabs,
        signal: controller.signal,
      }
    );

    broadcast({ type: 'RUN_COMPLETE', runId, conversation: finalConv });
    void syncGeminiWebChatTitleIfNeeded(finalConv, effectiveSettings);
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    broadcast({ type: 'RUN_ERROR', runId, conversationId: conversation.id, error: errorMessage });
  } finally {
    activeRunController = null;
    activeRunInfo = null;
    pendingApprovalState = null;
    pendingHandoffState = null;
    if (typeof activeOverlayTabId === 'number') {
      await sendToContent(activeOverlayTabId, { type: 'SET_AGENT_OVERLAY', active: false }).catch(() => {});
    }
    activeOverlayTabId = undefined;
    await detachAllDebuggers().catch(() => {});
  }
}

async function handlePanelMessage(
  port: chrome.runtime.Port,
  msg: PanelToBackgroundMessage
): Promise<void> {
  switch (msg.type) {
    case 'PING':
      port.postMessage({ type: 'PONG' } satisfies BackgroundToPanelEvent);
      break;

    case 'GET_STATE': {
      const state = await buildStateSnapshot();
      port.postMessage({ type: 'STATE_SNAPSHOT', state } satisfies BackgroundToPanelEvent);
      break;
    }

    case 'CHECK_WEB_SESSION': {
      const settings = await getSettings();
      const status = await ensureGeminiWebSession(
        settings.geminiWebUrl,
        Boolean(msg.ensureTab)
      );
      broadcast({ type: 'WEB_SESSION_UPDATED', status });
      break;
    }

    case 'OPEN_GEMINI_SIGNIN': {
      const settings = await getSettings();
      const status = await openGeminiSignInTab(settings.geminiWebUrl);
      broadcast({ type: 'WEB_SESSION_UPDATED', status });
      break;
    }

    case 'START_NEW_WEB_CHAT': {
      abortCurrentRun();
      await setActiveConversationId(null);
      broadcast({ type: 'ACTIVE_CONVERSATION_UPDATED', conversationId: null });
      const settings = await getSettings();
      await startNewGeminiWebChat(settings.geminiWebUrl);
      break;
    }

    case 'LIST_WEB_MODELS': {
      const settings = await getSettings();
      const result = await listGeminiWebModels(settings.geminiWebUrl, msg.openMenu !== false);
      broadcast({ type: 'WEB_SESSION_UPDATED', status: result.status });
      broadcast({
        type: 'WEB_MODELS_UPDATED',
        currentModel: result.currentModel,
        models: result.models,
      });
      if (result.currentModel && result.currentModel !== settings.webModel) {
        const updated = await saveSettings({ webModel: result.currentModel });
        currentSettingsCache = updated;
        broadcast({ type: 'SETTINGS_UPDATED', settings: updated });
      }
      break;
    }

    case 'SELECT_WEB_MODEL': {
      const settings = await getSettings();
      const result = await selectGeminiWebModel(settings.geminiWebUrl, msg.modelName);
      const updated = await saveSettings({ webModel: result.currentModel || msg.modelName });
      currentSettingsCache = updated;
      broadcast({ type: 'SETTINGS_UPDATED', settings: updated });
      broadcast({ type: 'WEB_SESSION_UPDATED', status: result.status });
      broadcast({
        type: 'WEB_MODELS_UPDATED',
        currentModel: result.currentModel,
        models: result.models,
      });
      break;
    }

    case 'OPEN_GEMINI_DRIVE_PICKER': {
      const settings = await getSettings();
      await openGeminiDrivePicker(settings.geminiWebUrl);
      break;
    }

    case 'ATTACH_CURRENT_PAGE': {
      const tab = await getTargetTab(msg.tabId);
      if (!tab || tab.restricted) {
        port.postMessage({
          type: 'ACTION_NOTICE',
          level: 'info',
          message: 'Cannot read text from this browser page.',
        } satisfies BackgroundToPanelEvent);
        return;
      }
      const page = await sendToContent<{ text: string; url: string; title: string }>(tab.id, {
        type: 'GET_PAGE_TEXT',
        limit: 16000,
      });
      port.postMessage({
        type: 'ATTACHMENT_ADDED',
        attachment: {
          id: createId('att'),
          kind: 'file',
          name: `Page: ${(page.title || tab.title).slice(0, 42)}`,
          textContent: page.text,
          meta: `${page.text.length.toLocaleString()} chars`,
          url: page.url,
        },
      } satisfies BackgroundToPanelEvent);
      break;
    }

    case 'ATTACH_SELECTION': {
      const tab = await getTargetTab(msg.tabId);
      if (!tab || tab.restricted) {
        port.postMessage({
          type: 'ACTION_NOTICE',
          level: 'info',
          message: 'Cannot read selected text from this browser page.',
        } satisfies BackgroundToPanelEvent);
        return;
      }
      const sel = await sendToContent<{ selectedText: string }>(tab.id, {
        type: 'GET_SELECTION',
      });
      if (!sel.selectedText?.trim()) {
        port.postMessage({
          type: 'ACTION_NOTICE',
          level: 'info',
          message: 'Highlight some text on the page first.',
        } satisfies BackgroundToPanelEvent);
        return;
      }
      port.postMessage({
        type: 'ATTACHMENT_ADDED',
        attachment: {
          id: createId('att'),
          kind: 'selection',
          name: `Selection (${sel.selectedText.trim().length} chars)`,
          textContent: sel.selectedText.trim(),
          meta: tab.title.slice(0, 30),
          url: tab.url,
        },
      } satisfies BackgroundToPanelEvent);
      break;
    }

    case 'ATTACH_CONSOLE_LOGS': {
      const tab = await getTargetTab(msg.tabId);
      if (!tab || tab.restricted) return;
      const settings = await getSettings();
      const contentRes = await sendToContent<{ logs: ConsoleLogEntry[] }>(tab.id, {
        type: 'GET_CONSOLE_LOGS',
      }).catch(() => ({ logs: [] as ConsoleLogEntry[] }));
      const cdpLogs = settings.enableCdp ? getCdpLogs(tab.id) : [];
      const combined = [...contentRes.logs, ...cdpLogs].sort((a, b) => a.timestamp - b.timestamp);
      const formatted =
        combined.length > 0
          ? combined
              .map((l) => `[${l.level.toUpperCase()} · ${l.source}] ${l.text}`)
              .join('\n')
          : 'No console warnings or errors recorded on this page yet.';
      port.postMessage({
        type: 'ATTACHMENT_ADDED',
        attachment: {
          id: createId('att'),
          kind: 'console',
          name: `Console (${combined.length} logs)`,
          textContent: formatted,
          meta: `${combined.length} entries`,
          url: tab.url,
        },
      } satisfies BackgroundToPanelEvent);
      break;
    }

    case 'ATTACH_YOUTUBE_TRANSCRIPT': {
      const tab = await getTargetTab(msg.tabId);
      if (!tab || tab.restricted) {
        port.postMessage({
          type: 'ACTION_NOTICE',
          level: 'info',
          message: 'Open a YouTube watch page first.',
        } satisfies BackgroundToPanelEvent);
        return;
      }
      const yt = await sendToContent<{
        title: string;
        channel: string;
        url: string;
        transcript: string;
      }>(tab.id, { type: 'GET_YOUTUBE_TRANSCRIPT' });
      port.postMessage({
        type: 'ATTACHMENT_ADDED',
        attachment: {
          id: createId('att'),
          kind: 'youtube',
          name: `YT: ${(yt.title || tab.title).slice(0, 38)}`,
          textContent: yt.transcript,
          meta: yt.channel || 'Transcript',
          url: yt.url,
        },
      } satisfies BackgroundToPanelEvent);
      break;
    }

    case 'CAPTURE_ANNOTATED_SCREENSHOT': {
      const tab = await getTargetTab(msg.tabId);
      if (!tab || tab.restricted) return;
      const settings = await getSettings();
      let items: Array<{ ref: string; rect: { x: number; y: number; width: number; height: number } }> = [];
      try {
        const snap = await sendToContent<PageSnapshot>(tab.id, { type: 'SNAPSHOT_DOM', maxElements: 80 });
        items = snap.elements.map((e) => ({ ref: e.ref, rect: e.rect }));
        await sendToContent(tab.id, { type: 'SET_ANNOTATIONS', visible: true, items });
        await new Promise((r) => setTimeout(r, 60));
      } catch {
        // capture clean screenshot fallback
      }
      try {
        const shot = await captureTabScreenshot(tab.id, { enableCdp: settings.enableCdp });
        port.postMessage({
          type: 'SCREENSHOT_CAPTURED',
          attachment: {
            id: createId('att'),
            kind: 'image',
            name: `Annotated (${items.length} refs).jpg`,
            mimeType: shot.mimeType,
            data: shot.data,
            previewDataUrl: shot.previewDataUrl,
          },
        } satisfies BackgroundToPanelEvent);
      } finally {
        await sendToContent(tab.id, { type: 'SET_ANNOTATIONS', visible: false }).catch(() => {});
      }
      break;
    }

    case 'SEEK_YOUTUBE_VIDEO': {
      const tab = await getTargetTab(msg.tabId);
      if (!tab || tab.restricted) return;
      await sendToContent(tab.id, { type: 'SEEK_YOUTUBE', seconds: msg.seconds }).catch(() => {});
      break;
    }

    case 'SEND_MESSAGE':
      void handleSendMessage(msg);
      break;

    case 'ABORT_RUN':
      abortCurrentRun();
      break;

    case 'APPROVAL_DECISION':
      if (pendingApprovalState && pendingApprovalState.approval.approvalId === msg.approvalId) {
        const resolver = pendingApprovalState.resolve;
        pendingApprovalState = null;
        if (activeRunInfo) {
          activeRunInfo.status = 'running';
          activeRunInfo.statusText = 'Continuing...';
        }
        resolver(msg.decision);
      }
      break;

    case 'HANDOFF_RESUME':
      if (pendingHandoffState && pendingHandoffState.handoff.handoffId === msg.handoffId) {
        const resolver = pendingHandoffState.resolve;
        pendingHandoffState = null;
        if (activeRunInfo) {
          activeRunInfo.status = 'running';
          activeRunInfo.statusText = 'Resuming...';
        }
        resolver({ resumed: msg.resume, note: msg.note });
      }
      break;

    case 'CAPTURE_SCREENSHOT': {
      const tab = await getTargetTab(msg.tabId);
      if (!tab) return;
      const settings = await getSettings();
      const shot = await captureTabScreenshot(tab.id, { enableCdp: settings.enableCdp });
      const att: Attachment = {
        id: createId('att'),
        kind: 'image',
        name: `${tab.title.slice(0, 32) || 'Screenshot'}.jpg`,
        mimeType: shot.mimeType,
        data: shot.data,
        previewDataUrl: shot.previewDataUrl,
      };
      port.postMessage({ type: 'SCREENSHOT_CAPTURED', attachment: att } satisfies BackgroundToPanelEvent);
      break;
    }

    case 'START_REGION_SNIP': {
      const tab = await getTargetTab(msg.tabId);
      if (!tab || tab.restricted) return;
      const res = await sendToContent<{
        region: { x: number; y: number; width: number; height: number; devicePixelRatio: number } | null;
      }>(tab.id, { type: 'START_REGION_SELECT' });
      if (!res.region) return;
      const settings = await getSettings();
      const shot = await captureTabScreenshot(tab.id, {
        crop: res.region,
        enableCdp: settings.enableCdp,
      });
      const att: Attachment = {
        id: createId('att'),
        kind: 'image',
        name: `Region snip (${Math.round(res.region.width)}x${Math.round(res.region.height)}).jpg`,
        mimeType: shot.mimeType,
        data: shot.data,
        previewDataUrl: shot.previewDataUrl,
      };
      port.postMessage({ type: 'SCREENSHOT_CAPTURED', attachment: att } satisfies BackgroundToPanelEvent);
      break;
    }

    case 'GROUP_TABS': {
      await groupTabsInGeminiGroup(msg.tabIds, msg.title || 'Gemini');
      await broadcastTabsChanged();
      break;
    }

    case 'START_RECORDING': {
      const tab = await getTargetTab(msg.tabId);
      if (!tab || tab.restricted) return;
      recordingState = { active: true, tabId: tab.id, steps: [] };
      await sendToContent(tab.id, { type: 'START_RECORDING' });
      broadcast({ type: 'RECORDING_UPDATED', ...recordingState });
      break;
    }

    case 'STOP_RECORDING': {
      let steps = recordingState.steps;
      if (recordingState.tabId) {
        try {
          const res = await sendToContent<{ steps: RecordedStep[] }>(recordingState.tabId, {
            type: 'STOP_RECORDING',
          });
          steps = res.steps || steps;
        } catch {
          // ignore if tab navigated/closed
        }
      }
      recordingState = { active: false, tabId: null, steps };
      broadcast({ type: 'RECORDING_UPDATED', ...recordingState });
      break;
    }

    case 'TEST_CONNECTION': {
      const res = await validateConnection(msg.apiKey, msg.baseUrl);
      if (res.ok) {
        const merged = mergeModels(CURATED_MODELS, res.models);
        const updated = await saveSettings({
          apiKey: msg.apiKey.trim(),
          baseUrl: msg.baseUrl.trim() || 'https://generativelanguage.googleapis.com',
          fetchedModels: res.models,
        });
        currentSettingsCache = updated;
        broadcast({ type: 'SETTINGS_UPDATED', settings: updated });
        port.postMessage({
          type: 'CONNECTION_RESULT',
          requestType: 'TEST_CONNECTION',
          ok: true,
          models: merged,
        } satisfies BackgroundToPanelEvent);
      } else {
        port.postMessage({
          type: 'CONNECTION_RESULT',
          requestType: 'TEST_CONNECTION',
          ok: false,
          error: res.error,
        } satisfies BackgroundToPanelEvent);
      }
      break;
    }

    case 'SYNC_MODELS': {
      const settings = await getSettings();
      const apiKey = msg.apiKey?.trim() || settings.apiKey;
      const baseUrl = msg.baseUrl?.trim() || settings.baseUrl;
      const res = await validateConnection(apiKey, baseUrl);
      if (res.ok) {
        const updated = await saveSettings({ fetchedModels: res.models });
        currentSettingsCache = updated;
        broadcast({ type: 'SETTINGS_UPDATED', settings: updated });
        port.postMessage({
          type: 'CONNECTION_RESULT',
          requestType: 'SYNC_MODELS',
          ok: true,
          models: mergeModels(CURATED_MODELS, res.models, updated.customModels),
        } satisfies BackgroundToPanelEvent);
      } else {
        port.postMessage({
          type: 'CONNECTION_RESULT',
          requestType: 'SYNC_MODELS',
          ok: false,
          error: res.error,
        } satisfies BackgroundToPanelEvent);
      }
      break;
    }

    case 'UPDATE_SETTINGS': {
      const updated = await saveSettings(msg.settings);
      currentSettingsCache = updated;
      broadcast({ type: 'SETTINGS_UPDATED', settings: updated });
      break;
    }

    case 'SET_ACTIVE_CONVERSATION': {
      await setActiveConversationId(msg.conversationId);
      broadcast({ type: 'ACTIVE_CONVERSATION_UPDATED', conversationId: msg.conversationId });
      break;
    }

    case 'DELETE_CONVERSATION': {
      const prevActive = await getStoredActiveConversationId();
      const conversations = await deleteConversation(msg.conversationId);
      broadcast({ type: 'CONVERSATIONS_UPDATED', conversations });
      if (prevActive === msg.conversationId) {
        broadcast({ type: 'ACTIVE_CONVERSATION_UPDATED', conversationId: null });
      }
      break;
    }

    case 'SAVE_SHORTCUT': {
      const shortcuts = await saveShortcut(msg.shortcut);
      broadcast({ type: 'SHORTCUTS_UPDATED', shortcuts });
      break;
    }

    case 'DELETE_SHORTCUT': {
      const shortcuts = await deleteShortcut(msg.shortcutId);
      broadcast({ type: 'SHORTCUTS_UPDATED', shortcuts });
      break;
    }

    case 'SAVE_SCHEDULE': {
      const schedules = await saveSchedule(msg.schedule);
      await syncSchedulesToAlarms();
      const scheduleLogs = await listScheduleLogs();
      broadcast({ type: 'SCHEDULES_UPDATED', schedules, scheduleLogs });
      break;
    }

    case 'DELETE_SCHEDULE': {
      const schedules = await deleteSchedule(msg.scheduleId);
      await syncSchedulesToAlarms();
      const scheduleLogs = await listScheduleLogs();
      broadcast({ type: 'SCHEDULES_UPDATED', schedules, scheduleLogs });
      break;
    }

    case 'RUN_SCHEDULE_NOW': {
      await executeScheduledTask(msg.scheduleId, (schedules, scheduleLogs) => {
        broadcast({ type: 'SCHEDULES_UPDATED', schedules, scheduleLogs });
      });
      break;
    }

    case 'CONSUME_QUEUED_ACTION': {
      const existing = await getQueuedAction();
      if (existing && existing.id === msg.actionId) {
        await setQueuedAction(null);
      }
      await chrome.action?.setBadgeText?.({ text: '' }).catch(() => {});
      break;
    }

    case 'DETACH_TO_POPUP': {
      await openOrFocusDetachedPopup({ conversationId: msg.conversationId });
      break;
    }
  }
}

async function runInlineSelectionPrompt(opts: {
  tabId?: number;
  runId: string;
  conversationId?: string;
  prompt: string;
  title: string;
  continueExisting?: boolean;
}): Promise<void> {
  abortInlineRun();
  const controller = new AbortController();
  activeInlineController = controller;
  activeInlineRunId = opts.runId;

  const convId = opts.conversationId || createId('conv');
  const sendUpdate = (
    status: 'streaming' | 'done' | 'error',
    text: string,
    error?: string
  ) => {
    if (typeof opts.tabId !== 'number') return;
    void chrome.tabs
      .sendMessage(opts.tabId, {
        type: 'SELECTION_INLINE_UPDATE',
        runId: opts.runId,
        conversationId: convId,
        status,
        text,
        error,
      })
      .catch(() => {});
  };

  try {
    const settings = await getSettings();
    const existing = opts.continueExisting ? await getConversation(convId) : null;
    const conversation: Conversation = existing ?? {
      id: convId,
      title: opts.title.trim().slice(0, 68) || 'Quick Check',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      mode: 'ask',
      model: settings.model,
      uiMessages: [],
      apiContents: [],
    };
    activeInlineLiveState = { conversation, runId: opts.runId };
    if (!activeRunInfo) {
      activeRunInfo = {
        runId: opts.runId,
        conversationId: conversation.id,
        status: 'running',
        statusText: 'Thinking...',
      };
      broadcast({
        type: 'RUN_STARTED',
        runId: opts.runId,
        conversationId: conversation.id,
        statusText: 'Thinking...',
      });
    }
    const streamProvider = createStreamProvider(settings, conversation.id, {
      getWebThreadUrl: () => conversation.webThreadUrl,
      getWebChatMetadata: () => conversation.webChatMetadata,
      webModel: settings.webModel,
    });
    let accumulated = '';
    const finalConv = await runAgentTurn(
      {
        streamGenerate: streamProvider,
        executeTool: async () => ({
          ok: false,
          risk: 'read',
          error: 'Tools are disabled in inline selection mode.',
        }),
        setOverlay: async () => {},
        saveConversation: async (conv) => {
          const list = await saveConversation(conv);
          broadcast({ type: 'CONVERSATIONS_UPDATED', conversations: list });
        },
        onTextDelta: (delta) => {
          accumulated += delta;
          sendUpdate('streaming', accumulated);
          broadcast({
            type: 'TEXT_DELTA',
            runId: opts.runId,
            conversationId: conversation.id,
            delta,
          });
        },
        onConversationUpdate: (conv) => {
          broadcast({ type: 'CONVERSATION_UPDATED', conversation: conv });
        },
      },
      {
        conversation,
        userText: opts.prompt,
        attachments: [],
        mode: 'ask',
        model: settings.model,
        settings,
        activeTab: null,
        attachedTabs: [],
        signal: controller.signal,
      }
    );
    const lastModel = [...finalConv.uiMessages].reverse().find((m) => m.role === 'model');
    void syncGeminiWebChatTitleIfNeeded(finalConv, settings);
    const finalText = lastModel?.text || accumulated;
    if (controller.signal.aborted) {
      sendUpdate('done', finalText || 'Stopped.');
    } else if (lastModel?.error && !finalText) {
      sendUpdate('error', '', lastModel.error);
    } else {
      sendUpdate('done', finalText || 'No response received.');
    }
    broadcast({ type: 'RUN_COMPLETE', runId: opts.runId, conversation: finalConv });
  } catch (err) {
    if (controller.signal.aborted) {
      sendUpdate('done', 'Stopped.');
    } else {
      sendUpdate('error', '', err instanceof Error ? err.message : String(err));
    }
  } finally {
    if (activeInlineRunId === opts.runId) {
      activeInlineController = null;
      activeInlineRunId = null;
      activeInlineLiveState = null;
    }
    if (activeRunInfo?.runId === opts.runId) {
      activeRunInfo = null;
    }
  }
}

function setupLifecycleListeners(): void {
  installCdpListeners();
  void ensureGeminiDnrRules();

  chrome.sidePanel?.setPanelBehavior?.({ openPanelOnActionClick: true }).catch(() => {});

  chrome.runtime.onInstalled.addListener(() => {
    void ensureGeminiDnrRules();
    chrome.contextMenus?.removeAll?.(() => {
      chrome.contextMenus.create({
        id: CONTEXT_MENU_IDS.ASK_PAGE,
        title: 'Ask Gemini about this page',
        contexts: ['page'],
      });
      chrome.contextMenus.create({
        id: CONTEXT_MENU_IDS.SUMMARIZE_PAGE,
        title: 'Summarize this page with Gemini',
        contexts: ['page'],
      });
      chrome.contextMenus.create({
        id: CONTEXT_MENU_IDS.ASK_SELECTION,
        title: 'Ask Gemini about "%s"',
        contexts: ['selection'],
      });
      chrome.contextMenus.create({
        id: CONTEXT_MENU_IDS.EXPLAIN_SELECTION,
        title: 'Explain selection with Gemini',
        contexts: ['selection'],
      });
    });

    void syncSchedulesToAlarms();

    // Best-effort inject updated content.js into already-open tabs after install/update
    if (chrome.tabs?.query && chrome.scripting?.executeScript) {
      void chrome.tabs
        .query({ url: ['http://*/*', 'https://*/*'] })
        .then((tabs) => {
          for (const tab of tabs) {
            if (typeof tab.id !== 'number' || isRestrictedUrl(tab.url || '')) continue;
            void chrome.scripting
              .executeScript({
                target: { tabId: tab.id },
                files: ['content.js'],
              })
              .catch(() => {});
          }
        })
        .catch(() => {});
    }
  });

  chrome.contextMenus?.onClicked?.addListener(async (info, tab) => {
    if (tab?.windowId && chrome.sidePanel?.open) {
      await chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    }

    const selection = info.selectionText?.trim() || '';
    let prompt = '';
    let autoSend = false;

    if (info.menuItemId === CONTEXT_MENU_IDS.SUMMARIZE_PAGE) {
      prompt = 'Summarize the main points and key takeaways of this page.';
      autoSend = true;
    } else if (info.menuItemId === CONTEXT_MENU_IDS.ASK_PAGE) {
      prompt = 'Analyze this page and tell me what I can do here.';
      autoSend = false;
    } else if (info.menuItemId === CONTEXT_MENU_IDS.EXPLAIN_SELECTION) {
      prompt = `Explain this selected text clearly:\n\n> ${selection}`;
      autoSend = true;
    } else if (info.menuItemId === CONTEXT_MENU_IDS.ASK_SELECTION) {
      prompt = `Regarding this selection:\n\n> ${selection}\n\n`;
      autoSend = false;
    }

    await setQueuedAction({
      id: createId('queue'),
      prompt,
      autoSend,
      mode: 'ask',
      createdAt: Date.now(),
    });
  });

  chrome.commands?.onCommand?.addListener(async (command) => {
    if (command === COMMAND_IDS.CAPTURE_AND_ASK) {
      const tab = await getTargetTab();
      if (tab?.windowId && chrome.sidePanel?.open) {
        await chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
      }
      await setQueuedAction({
        id: createId('queue'),
        attachScreenshot: true,
        prompt: 'Look at this screenshot of my current tab and help me with it.',
        autoSend: false,
        createdAt: Date.now(),
      });
    }
  });

  chrome.alarms?.onAlarm?.addListener((alarm) => {
    if (alarm.name.startsWith(SCHEDULE_ALARM_PREFIX)) {
      const scheduleId = alarm.name.slice(SCHEDULE_ALARM_PREFIX.length);
      void executeScheduledTask(scheduleId, (schedules, scheduleLogs) => {
        broadcast({ type: 'SCHEDULES_UPDATED', schedules, scheduleLogs });
      });
    }
  });

  chrome.tabs.onActivated.addListener(() => {
    void broadcastTabsChanged();
  });
  chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
    if (changeInfo.status === 'complete' || changeInfo.title || changeInfo.url) {
      void broadcastTabsChanged();
    }
  });
  chrome.tabs.onRemoved.addListener(() => {
    void broadcastTabsChanged();
  });
  chrome.windows?.onFocusChanged?.addListener((windowId) => {
    if (windowId !== chrome.windows.WINDOW_ID_NONE && windowId !== detachedPopupWindowId) {
      void broadcastTabsChanged();
    }
  });
  chrome.windows?.onRemoved?.addListener((windowId) => {
    if (windowId === detachedPopupWindowId) {
      detachedPopupWindowId = null;
    }
  });

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message !== 'object') return false;
    if (message.type === 'ABORT_RUN_FROM_PAGE') {
      abortCurrentRun();
    } else if (message.type === 'SELECTION_TOOLBAR_ACTION') {
      const action = String(message.action || 'ask');
      const text = String(message.text || '').trim();
      const title = String(message.title || '');
      const customQuestion = String(message.customQuestion || '').trim();
      if (!text) {
        sendResponse({ ok: false, delivered: false, queued: false });
        return false;
      }
      void (async () => {
        let prompt = `Regarding this text from "${title}":\n\n> ${text}\n\n`;
        let autoSend = false;
        if (action === 'ask' && customQuestion) {
          prompt = `${customQuestion}\n\n> ${text}`;
          autoSend = true;
        } else if (action === 'explain') {
          prompt = `Explain this clearly:\n\n> ${text}`;
          autoSend = true;
        } else if (action === 'summarize') {
          prompt = `Summarize this concisely:\n\n> ${text}`;
          autoSend = true;
        } else if (action === 'translate') {
          prompt = `Translate this into clear natural English (or explain its meaning if already in English):\n\n> ${text}`;
          autoSend = true;
        } else if (action === 'rewrite') {
          prompt = `Rewrite this to be clearer, sharper, and more polished:\n\n> ${text}`;
          autoSend = true;
        }

        if (connectedPorts.size > 0) {
          await setQueuedAction({
            id: createId('queue'),
            prompt,
            autoSend,
            mode: 'ask',
            createdAt: Date.now(),
          });
          sendResponse({ ok: true, delivered: true, queued: true });
          return;
        }

        if (action === 'ask' && !customQuestion) {
          await setQueuedAction({
            id: createId('queue'),
            prompt,
            autoSend: false,
            mode: 'ask',
            createdAt: Date.now(),
          });
          sendResponse({ ok: true, delivered: false, queued: true, inlineAsk: true });
          return;
        }

        const inlineRunId = createId('inline');
        const conversationId = createId('conv');
        const cleanTitle = `${action.charAt(0).toUpperCase()}${action.slice(1)}: ${text.replace(/\s+/g, ' ').slice(0, 48)}`;
        sendResponse({ ok: true, delivered: true, inlineRunId, conversationId });
        void runInlineSelectionPrompt({
          tabId: sender.tab?.id,
          runId: inlineRunId,
          conversationId,
          prompt,
          title: cleanTitle || title,
        });
      })();
      return true;
    } else if (message.type === 'OPEN_DETACHED_POPUP') {
      const conversationId =
        typeof message.conversationId === 'string' && message.conversationId
          ? message.conversationId
          : undefined;
      void openOrFocusDetachedPopup({ conversationId }).then(sendResponse);
      return true;
    } else if (message.type === 'QUICK_CHECK_ACTION') {
      const action = String(message.action || 'explain') as QuickCheckAction;
      const target = message.target as QuickCheckTarget | undefined;
      const customQuestion = String(message.customQuestion || '').trim();
      const displayTarget =
        message.displayTarget === 'popup' || message.displayTarget === 'inline'
          ? message.displayTarget
          : undefined;

      if (!target || typeof target.text !== 'string' || !target.text.trim()) {
        sendResponse({ ok: false, delivered: false });
        return false;
      }

      void (async () => {
        const settings = await getSettings();
        const prompt = buildQuickCheckPrompt(action, target, customQuestion);
        const preferPopup =
          displayTarget === 'popup' ||
          (displayTarget !== 'inline' && settings.quickCheckDisplayMode === 'popup');

        if (action === 'ask' && !customQuestion) {
          if (connectedPorts.size > 0 || preferPopup) {
            await setQueuedAction({
              id: createId('queue'),
              prompt,
              autoSend: false,
              mode: 'ask',
              createdAt: Date.now(),
            });
            if (preferPopup && connectedPorts.size === 0) {
              await openOrFocusDetachedPopup();
            }
            sendResponse({ ok: true, delivered: true, queued: true, openedPopup: preferPopup });
            return;
          }
          sendResponse({ ok: true, delivered: false, inlineAsk: true });
          return;
        }

        if (preferPopup) {
          await setQueuedAction({
            id: createId('queue'),
            prompt,
            autoSend: true,
            mode: 'ask',
            createdAt: Date.now(),
          });
          await openOrFocusDetachedPopup();
          sendResponse({ ok: true, delivered: true, openedPopup: true });
          return;
        }

        if (connectedPorts.size > 0) {
          await setQueuedAction({
            id: createId('queue'),
            prompt,
            autoSend: true,
            mode: 'ask',
            createdAt: Date.now(),
          });
          sendResponse({ ok: true, delivered: true, queued: true });
          return;
        }

        const inlineRunId = createId('inline');
        const conversationId = createId('conv');
        sendResponse({
          ok: true,
          delivered: true,
          inlineRunId,
          conversationId,
          title: QUICK_CHECK_ACTION_LABELS[action] || 'Quick Check',
        });
        void runInlineSelectionPrompt({
          tabId: sender.tab?.id,
          runId: inlineRunId,
          conversationId,
          prompt,
          title: buildQuickCheckTitle(action, target, customQuestion),
        });
      })();
      return true;
    } else if (message.type === 'INLINE_FOLLOWUP') {
      const conversationId = String(message.conversationId || '').trim();
      const question = String(message.question || '').trim();
      if (!conversationId || !question) {
        sendResponse({ ok: false });
        return false;
      }
      const inlineRunId = createId('inline');
      sendResponse({ ok: true, inlineRunId, conversationId });
      void runInlineSelectionPrompt({
        tabId: sender.tab?.id,
        runId: inlineRunId,
        conversationId,
        prompt: question,
        title: 'Follow-up',
        continueExisting: true,
      });
      return true;
    } else if (message.type === 'ABORT_INLINE_RUN') {
      abortInlineRun(typeof message.runId === 'string' ? message.runId : undefined);
      sendResponse({ ok: true });
      return false;
    } else if (message.type === 'MINIMIZE_TO_QUICK_CARD') {
      void (async () => {
        const requestedId =
          typeof message.conversationId === 'string' && message.conversationId
            ? message.conversationId
            : undefined;
        let conv: Conversation | null = null;
        const liveState = activeInlineLiveState;
        if (requestedId && liveState && liveState.conversation.id === requestedId) {
          conv = liveState.conversation;
        } else if (requestedId) {
          conv = await getConversation(requestedId);
        } else {
          const all = await listConversations();
          const resolvedId = await resolveActiveConversationId(all);
          conv = resolvedId ? all.find((c) => c.id === resolvedId) ?? null : null;
        }

        if (!conv || conv.uiMessages.length === 0) {
          broadcast({
            type: 'ACTION_NOTICE',
            level: 'info',
            message: 'Start a chat first before moving to the on-page Quick Card.',
          });
          sendResponse({ ok: false });
          return;
        }

        const tab = await getTargetTab();
        if (!tab || tab.restricted) {
          broadcast({
            type: 'ACTION_NOTICE',
            level: 'info',
            message: 'Switch to a regular webpage tab to show the on-page Quick Card.',
          });
          sendResponse({ ok: false });
          return;
        }

        const boilerplatePrefixes = [
          'Fact-check this post.',
          'Summarize the main point',
          'Explain this post clearly',
          'Draft 3 natural',
          'Regarding this text from',
          'Explain this clearly:',
          'Summarize this concisely:',
          'Translate this into clear',
          'Rewrite this to be clearer',
        ];
        const messages = conv.uiMessages
          .filter((m, idx) => {
            if (idx === 0 && m.role === 'user') {
              return !boilerplatePrefixes.some((p) => m.text.startsWith(p));
            }
            return true;
          })
          .map((m) => ({
            role: m.role,
            text: m.text,
            error: m.error,
          }));

        try {
          await sendToContent(tab.id, {
            type: 'SHOW_QUICK_CARD_CONVERSATION',
            conversationId: conv.id,
            title: conv.title,
            messages,
            activeRunId:
              activeRunInfo?.conversationId === conv.id ? activeRunInfo.runId : undefined,
          });
          if (typeof tab.windowId === 'number' && tab.windowId > 0) {
            await chrome.windows?.update?.(tab.windowId, { focused: true }).catch(() => {});
          }
          sendResponse({ ok: true, tabId: tab.id });
        } catch {
          broadcast({
            type: 'ACTION_NOTICE',
            level: 'error',
            message: 'Could not open Quick Card on this tab. Refresh the page and try again.',
          });
          sendResponse({ ok: false });
        }
      })();
      return true;
    } else if (message.type === 'RECORDING_STEPS_UPDATED') {
      recordingState = {
        ...recordingState,
        steps: Array.isArray(message.steps) ? (message.steps as RecordedStep[]) : recordingState.steps,
      };
      broadcast({ type: 'RECORDING_UPDATED', ...recordingState });
    } else if (message.type === 'RECORDING_STOPPED_FROM_PAGE') {
      recordingState = {
        active: false,
        tabId: null,
        steps: Array.isArray(message.steps) ? (message.steps as RecordedStep[]) : recordingState.steps,
      };
      broadcast({ type: 'RECORDING_UPDATED', ...recordingState });
    }
    return false;
  });

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== SIDEPANEL_PORT_NAME) return;
    connectedPorts.add(port);
    void chrome.action?.setBadgeText?.({ text: '' }).catch(() => {});

    port.onDisconnect.addListener(() => {
      connectedPorts.delete(port);
    });

    port.onMessage.addListener((msg: PanelToBackgroundMessage) => {
      void handlePanelMessage(port, msg).catch((err) => {
        console.error('Background port error:', err);
        try {
          port.postMessage({
            type: 'ACTION_NOTICE',
            level: 'error',
            message: err instanceof Error ? err.message : String(err),
          } satisfies BackgroundToPanelEvent);
        } catch {
          // ignore disconnected port
        }
      });
    });
  });
}

setupLifecycleListeners();
