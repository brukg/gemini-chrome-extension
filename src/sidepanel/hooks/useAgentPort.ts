import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QUEUED_ACTION_KEY, SIDEPANEL_PORT_NAME } from '../../shared/messaging';
import { CURATED_MODELS, DEFAULT_WEB_MODELS, mergeModels } from '../../shared/models';
import { DEFAULT_SETTINGS } from '../../shared/storage';
import type {
  ActiveRunInfo,
  AgentMode,
  ApprovalDecision,
  Attachment,
  BackgroundToPanelEvent,
  Conversation,
  ExtensionSettings,
  HumanHandoffRequest,
  ModelOption,
  PanelToBackgroundMessage,
  PendingApproval,
  PermissionMode,
  QueuedPanelAction,
  RecordedStep,
  ScheduleRunLog,
  ScheduledTask,
  TabInfo,
  WebModelOption,
  WebSessionStatus,
  WebToolMode,
  WorkflowShortcut,
} from '../../shared/types';

function applyThemeToDocument(theme: ExtensionSettings['theme'], forceDark = false): void {
  if (typeof document === 'undefined') return;
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const isDark = forceDark || theme === 'dark' || (theme === 'system' && prefersDark);
  document.documentElement.classList.toggle('dark', isDark);
}

export interface ConnectionResultState {
  pending: boolean;
  ok?: boolean;
  error?: string;
}

export function useAgentPort() {
  const portRef = useRef<chrome.runtime.Port | null>(null);

  const [loading, setLoading] = useState(true);
  const [connected, setConnected] = useState(false);
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [webSession, setWebSession] = useState<WebSessionStatus>({ state: 'unknown' });
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [shortcuts, setShortcuts] = useState<WorkflowShortcut[]>([]);
  const [schedules, setSchedules] = useState<ScheduledTask[]>([]);
  const [scheduleLogs, setScheduleLogs] = useState<ScheduleRunLog[]>([]);
  const [activeTab, setActiveTab] = useState<TabInfo | null>(null);
  const [openTabs, setOpenTabs] = useState<TabInfo[]>([]);
  const [lastNormalWindowId, setLastNormalWindowId] = useState<number | null>(null);

  const [mode, setMode] = useState<AgentMode>('agent');
  const [model, setModel] = useState<string>(DEFAULT_SETTINGS.model);
  const [webModel, setWebModel] = useState<string>(DEFAULT_SETTINGS.webModel);
  const [webModels, setWebModels] = useState<WebModelOption[]>(DEFAULT_WEB_MODELS);
  const [activeTools, setActiveTools] = useState<WebToolMode[]>([]);
  const [permissionMode, setPermissionMode] = useState<PermissionMode>(DEFAULT_SETTINGS.permissionMode);
  const [autoAttachPageContext, setAutoAttachPageContext] = useState<boolean>(true);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachedTabIds, setAttachedTabIds] = useState<number[]>([]);
  const [composerText, setComposerText] = useState('');

  const [activeRun, setActiveRun] = useState<ActiveRunInfo | null>(null);
  const [pendingApproval, setPendingApproval] = useState<PendingApproval | null>(null);
  const [pendingHandoff, setPendingHandoff] = useState<HumanHandoffRequest | null>(null);
  const [recording, setRecording] = useState<{ active: boolean; tabId: number | null; steps: RecordedStep[] }>({
    active: false,
    tabId: null,
    steps: [],
  });
  const [recordedDraftSteps, setRecordedDraftSteps] = useState<RecordedStep[] | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionResultState>({ pending: false });
  const [queuedActionSeq, setQueuedActionSeq] = useState(0);
  const [actionNotice, setActionNotice] = useState<{ level: 'info' | 'error'; message: string } | null>(
    null
  );

  const initializedPrefsRef = useRef(false);
  const activeConversationIdRef = useRef<string | null>(null);
  activeConversationIdRef.current = activeConversationId;
  const prevRecordingActiveRef = useRef(false);
  const lastHandledQueuedIdRef = useRef<string | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestPrefsRef = useRef({
    mode,
    model,
    webModel,
    activeTools,
    permissionMode,
    autoAttachPageContext,
    activeRun,
  });
  latestPrefsRef.current = {
    mode,
    model,
    webModel,
    activeTools,
    permissionMode,
    autoAttachPageContext,
    activeRun,
  };

  const showNotice = useCallback((level: 'info' | 'error', message: string) => {
    setActionNotice({ level, message });
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      setActionNotice(null);
    }, 4500);
  }, []);

  const dismissActionNotice = useCallback(() => {
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    setActionNotice(null);
  }, []);

  const post = useCallback((msg: PanelToBackgroundMessage) => {
    try {
      portRef.current?.postMessage(msg);
    } catch {
      // Port will reconnect
    }
  }, []);

  const isEmbedded = useMemo(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('embedded') === '1',
    []
  );

  useEffect(() => {
    applyThemeToDocument(settings.theme, isEmbedded);
  }, [settings.theme, isEmbedded]);

  useEffect(() => {
    let disposed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const handleQueuedAction = (action: QueuedPanelAction, snapshotSettings?: ExtensionSettings) => {
      if (!action?.id || lastHandledQueuedIdRef.current === action.id) return;
      lastHandledQueuedIdRef.current = action.id;
      setQueuedActionSeq((s) => s + 1);

      const prefs = latestPrefsRef.current;
      if (action.mode) setMode(action.mode);
      if (action.attachScreenshot) {
        post({ type: 'CAPTURE_SCREENSHOT' });
      }
      if (action.prompt) {
        if (action.autoSend && !prefs.activeRun) {
          post({
            type: 'SEND_MESSAGE',
            text: action.prompt,
            title: action.title,
            mode: action.mode ?? snapshotSettings?.defaultMode ?? prefs.mode,
            model: snapshotSettings?.model ?? prefs.model,
            webModel: snapshotSettings?.webModel ?? prefs.webModel,
            activeTools: prefs.activeTools,
            permissionMode: snapshotSettings?.permissionMode ?? prefs.permissionMode,
            attachments: [],
            attachedTabIds: [],
            autoAttachPageContext:
              snapshotSettings?.autoAttachPageContext ?? prefs.autoAttachPageContext,
          });
        } else {
          if (action.startNewChat) {
            setActiveConversationId(null);
            post({ type: 'SET_ACTIVE_CONVERSATION', conversationId: null });
          }
          setComposerText(action.prompt);
        }
      }
      post({ type: 'CONSUME_QUEUED_ACTION', actionId: action.id });
    };

    const handleEvent = (event: BackgroundToPanelEvent) => {
      switch (event.type) {
        case 'STATE_SNAPSHOT': {
          const s = event.state;
          setSettings(s.settings);
          setWebSession(s.webSession);
          setWebModels(s.webSession.availableModels ?? DEFAULT_WEB_MODELS);
          setConversations(s.conversations);
          setShortcuts(s.shortcuts);
          setSchedules(s.schedules);
          setScheduleLogs(s.scheduleLogs);
          setActiveTab(s.activeTab);
          setOpenTabs(s.openTabs);
          if (typeof s.lastNormalWindowId === 'number') {
            setLastNormalWindowId(s.lastNormalWindowId);
          } else if (typeof s.activeTab?.windowId === 'number' && s.activeTab.windowId > 0) {
            setLastNormalWindowId(s.activeTab.windowId);
          }
          setActiveRun(s.activeRun);
          setPendingApproval(s.pendingApproval);
          setPendingHandoff(s.pendingHandoff);
          setRecording(s.recording);
          prevRecordingActiveRef.current = s.recording.active;

          if (!initializedPrefsRef.current) {
            initializedPrefsRef.current = true;
            setActiveConversationId(s.activeConversationId ?? null);
            setMode(s.settings.defaultMode);
            setModel(s.settings.model);
            setWebModel(s.webSession.currentModel || s.settings.webModel || 'Fast');
            setPermissionMode(s.settings.permissionMode);
            setAutoAttachPageContext(s.settings.autoAttachPageContext);
          } else if (
            !activeConversationIdRef.current ||
            !s.conversations.some((c) => c.id === activeConversationIdRef.current)
          ) {
            setActiveConversationId(s.activeConversationId ?? null);
          }

          if (s.queuedAction) {
            handleQueuedAction(s.queuedAction, s.settings);
          }

          setLoading(false);
          break;
        }

        case 'SETTINGS_UPDATED':
          setSettings(event.settings);
          if (event.settings.webModel) setWebModel(event.settings.webModel);
          break;

        case 'WEB_SESSION_UPDATED':
          setWebSession(event.status);
          if (event.status.currentModel) setWebModel(event.status.currentModel);
          if (event.status.availableModels?.length) setWebModels(event.status.availableModels);
          break;

        case 'WEB_MODELS_UPDATED':
          setWebModels(event.models);
          if (event.currentModel) setWebModel(event.currentModel);
          break;

        case 'ATTACHMENT_ADDED':
          setAttachments((prev) => [...prev, event.attachment]);
          break;

        case 'ACTIVE_TAB_CHANGED':
          setActiveTab(event.activeTab);
          setOpenTabs(event.openTabs);
          if (typeof event.activeTab?.windowId === 'number' && event.activeTab.windowId > 0) {
            setLastNormalWindowId(event.activeTab.windowId);
          }
          break;

        case 'CONVERSATIONS_UPDATED':
          setConversations(event.conversations);
          break;

        case 'ACTIVE_CONVERSATION_UPDATED':
          setActiveConversationId(event.conversationId);
          break;

        case 'CONVERSATION_UPDATED':
          setActiveConversationId(event.conversation.id);
          setConversations((prev) => {
            const exists = prev.some((c) => c.id === event.conversation.id);
            if (!exists) return [event.conversation, ...prev];
            return prev.map((c) => (c.id === event.conversation.id ? event.conversation : c));
          });
          break;

        case 'RUN_STARTED':
          setActiveConversationId(event.conversationId);
          setActiveRun({
            runId: event.runId,
            conversationId: event.conversationId,
            status: 'running',
            statusText: event.statusText,
          });
          break;

        case 'TEXT_DELTA':
          setConversations((prev) =>
            prev.map((c) => {
              if (c.id !== event.conversationId) return c;
              const msgs = [...c.uiMessages];
              const last = msgs[msgs.length - 1];
              if (last?.role === 'model') {
                msgs[msgs.length - 1] = { ...last, text: last.text + event.delta };
              }
              return { ...c, uiMessages: msgs };
            })
          );
          break;

        case 'THOUGHT_DELTA':
          setConversations((prev) =>
            prev.map((c) => {
              if (c.id !== event.conversationId) return c;
              const msgs = [...c.uiMessages];
              const last = msgs[msgs.length - 1];
              if (last?.role === 'model') {
                msgs[msgs.length - 1] = {
                  ...last,
                  thought: (last.thought || '') + event.delta,
                };
              }
              return { ...c, uiMessages: msgs };
            })
          );
          break;

        case 'TOOL_START':
          setActiveRun((prev) =>
            prev && prev.runId === event.runId ? { ...prev, statusText: event.step.label } : prev
          );
          setConversations((prev) =>
            prev.map((c) => {
              if (c.id !== event.conversationId) return c;
              const msgs = [...c.uiMessages];
              const last = msgs[msgs.length - 1];
              if (last?.role === 'model') {
                const steps = [...(last.toolSteps || []), event.step];
                msgs[msgs.length - 1] = { ...last, toolSteps: steps };
              }
              return { ...c, uiMessages: msgs };
            })
          );
          break;

        case 'TOOL_END':
          setConversations((prev) =>
            prev.map((c) => {
              if (c.id !== event.conversationId) return c;
              const msgs = [...c.uiMessages];
              const last = msgs[msgs.length - 1];
              if (last?.role === 'model') {
                const steps = (last.toolSteps || []).map((s) =>
                  s.id === event.step.id ? event.step : s
                );
                msgs[msgs.length - 1] = { ...last, toolSteps: steps };
              }
              return { ...c, uiMessages: msgs };
            })
          );
          break;

        case 'APPROVAL_REQUEST':
          setPendingApproval(event.approval);
          setActiveRun((prev) =>
            prev ? { ...prev, status: 'awaiting_approval', statusText: 'Awaiting your approval' } : prev
          );
          break;

        case 'HUMAN_HANDOFF':
          setPendingHandoff(event.handoff);
          setActiveRun((prev) =>
            prev ? { ...prev, status: 'awaiting_handoff', statusText: 'Waiting for you' } : prev
          );
          break;

        case 'RUN_COMPLETE':
          setActiveRun(null);
          setPendingApproval(null);
          setPendingHandoff(null);
          setConversations((prev) => {
            const exists = prev.some((c) => c.id === event.conversation.id);
            if (!exists) return [event.conversation, ...prev];
            return prev.map((c) => (c.id === event.conversation.id ? event.conversation : c));
          });
          break;

        case 'RUN_ERROR':
          setActiveRun(null);
          setPendingApproval(null);
          setPendingHandoff(null);
          setConversations((prev) =>
            prev.map((c) => {
              if (c.id !== event.conversationId) return c;
              const msgs = [...c.uiMessages];
              const last = msgs[msgs.length - 1];
              if (last?.role === 'model') {
                msgs[msgs.length - 1] = { ...last, error: event.error };
              }
              return { ...c, uiMessages: msgs };
            })
          );
          break;

        case 'SCREENSHOT_CAPTURED':
          setAttachments((prev) => [...prev, event.attachment]);
          break;

        case 'RECORDING_UPDATED':
          if (prevRecordingActiveRef.current && !event.active && event.steps.length > 0) {
            setRecordedDraftSteps(event.steps);
          }
          prevRecordingActiveRef.current = event.active;
          setRecording({ active: event.active, tabId: event.tabId, steps: event.steps });
          break;

        case 'QUEUED_ACTION':
          handleQueuedAction(event.action);
          break;

        case 'ACTION_NOTICE':
          showNotice(event.level, event.message);
          break;

        case 'CONNECTION_RESULT':
          setConnectionState({
            pending: false,
            ok: event.ok,
            error: event.error,
          });
          break;

        case 'SHORTCUTS_UPDATED':
          setShortcuts(event.shortcuts);
          break;

        case 'SCHEDULES_UPDATED':
          setSchedules(event.schedules);
          setScheduleLogs(event.scheduleLogs);
          break;
      }
    };

    const connect = () => {
      if (disposed || typeof chrome === 'undefined' || !chrome.runtime?.connect) {
        setLoading(false);
        return;
      }

      const port = chrome.runtime.connect({ name: SIDEPANEL_PORT_NAME });
      portRef.current = port;
      setConnected(true);

      port.onMessage.addListener(handleEvent);
      port.onDisconnect.addListener(() => {
        setConnected(false);
        portRef.current = null;
        if (!disposed) {
          reconnectTimer = setTimeout(connect, 500);
        }
      });

      port.postMessage({ type: 'GET_STATE' } satisfies PanelToBackgroundMessage);
    };

    connect();

    const onStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      area: string
    ) => {
      if (area === 'local' && changes[QUEUED_ACTION_KEY]?.newValue) {
        handleQueuedAction(changes[QUEUED_ACTION_KEY].newValue as QueuedPanelAction);
      }
    };
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener(onStorageChange);
    }

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
        chrome.storage.onChanged.removeListener(onStorageChange);
      }
      portRef.current?.disconnect();
    };
  }, [post, showNotice]);

  // Keep Service Worker alive during active runs
  useEffect(() => {
    if (!activeRun) return;
    const timer = setInterval(() => {
      post({ type: 'PING' });
    }, 20000);
    return () => clearInterval(timer);
  }, [activeRun, post]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) ?? null,
    [conversations, activeConversationId]
  );

  const availableModels: ModelOption[] = useMemo(
    () => mergeModels(CURATED_MODELS, settings.fetchedModels, settings.customModels),
    [settings.fetchedModels, settings.customModels]
  );

  const sendMessage = useCallback(
    (overrideText?: string, overrideMode?: AgentMode) => {
      const text = (overrideText ?? composerText).trim();
      if (!text && attachments.length === 0) return;
      if (activeRun) return;

      post({
        type: 'SEND_MESSAGE',
        conversationId: activeConversationId ?? undefined,
        text: text || 'Analyze the attached content.',
        mode: overrideMode ?? mode,
        model,
        webModel,
        activeTools,
        permissionMode,
        attachments,
        attachedTabIds,
        autoAttachPageContext,
      });

      if (!overrideText) {
        setComposerText('');
      }
      setAttachments([]);
    },
    [
      activeConversationId,
      activeRun,
      activeTools,
      attachedTabIds,
      attachments,
      autoAttachPageContext,
      composerText,
      mode,
      model,
      permissionMode,
      post,
      webModel,
    ]
  );

  const selectWebModel = useCallback(
    (modelName: string) => {
      setWebModel(modelName);
      post({ type: 'SELECT_WEB_MODEL', modelName });
    },
    [post]
  );

  const refreshWebModels = useCallback(() => {
    post({ type: 'LIST_WEB_MODELS', openMenu: true });
  }, [post]);

  const toggleToolMode = useCallback((toolMode: WebToolMode) => {
    setActiveTools((prev) =>
      prev.includes(toolMode) ? prev.filter((t) => t !== toolMode) : [...prev, toolMode]
    );
  }, []);

  const regenerateLastResponse = useCallback(() => {
    if (activeRun || !activeConversation) return;
    const userMsgs = activeConversation.uiMessages.filter((m) => m.role === 'user');
    const lastUser = userMsgs[userMsgs.length - 1];
    if (!lastUser) return;
    post({
      type: 'SEND_MESSAGE',
      conversationId: activeConversation.id,
      text: lastUser.text,
      mode,
      model,
      webModel,
      activeTools,
      permissionMode,
      attachments: lastUser.attachments ?? [],
      attachedTabIds,
      autoAttachPageContext,
    });
  }, [
    activeConversation,
    activeRun,
    activeTools,
    attachedTabIds,
    autoAttachPageContext,
    mode,
    model,
    permissionMode,
    post,
    webModel,
  ]);

  const abortRun = useCallback(() => {
    post({ type: 'ABORT_RUN', runId: activeRun?.runId });
  }, [activeRun?.runId, post]);

  const decideApproval = useCallback(
    (decision: ApprovalDecision) => {
      if (!pendingApproval) return;
      const id = pendingApproval.approvalId;
      setPendingApproval(null);
      post({ type: 'APPROVAL_DECISION', approvalId: id, decision });
    },
    [pendingApproval, post]
  );

  const resolveHandoff = useCallback(
    (resume: boolean, note?: string) => {
      if (!pendingHandoff) return;
      const id = pendingHandoff.handoffId;
      setPendingHandoff(null);
      post({ type: 'HANDOFF_RESUME', handoffId: id, resume, note });
    },
    [pendingHandoff, post]
  );

  const testConnection = useCallback(
    (apiKey: string, baseUrl: string) => {
      setConnectionState({ pending: true });
      post({ type: 'TEST_CONNECTION', apiKey, baseUrl });
    },
    [post]
  );

  const syncModels = useCallback(
    (apiKey?: string, baseUrl?: string) => {
      setConnectionState({ pending: true });
      post({ type: 'SYNC_MODELS', apiKey, baseUrl });
    },
    [post]
  );

  const checkWebSession = useCallback(
    (ensureTab = true) => {
      post({ type: 'CHECK_WEB_SESSION', ensureTab });
    },
    [post]
  );

  const openGeminiSignIn = useCallback(() => {
    post({ type: 'OPEN_GEMINI_SIGNIN' });
  }, [post]);

  const selectConversation = useCallback(
    (id: string | null) => {
      setActiveConversationId(id);
      post({ type: 'SET_ACTIVE_CONVERSATION', conversationId: id });
    },
    [post]
  );

  const newChat = useCallback(() => {
    if (activeRun) {
      post({ type: 'ABORT_RUN', runId: activeRun.runId });
      setActiveRun(null);
    }
    setActiveConversationId(null);
    setAttachments([]);
    setPendingApproval(null);
    setPendingHandoff(null);
    post({ type: 'SET_ACTIVE_CONVERSATION', conversationId: null });
    if (settings.authProvider === 'web') {
      post({ type: 'START_NEW_WEB_CHAT' });
    }
  }, [activeRun, post, settings.authProvider]);

  return {
    loading,
    connected,
    settings,
    webSession,
    conversations,
    activeConversation,
    activeConversationId,
    setActiveConversationId: selectConversation,
    shortcuts,
    schedules,
    scheduleLogs,
    activeTab,
    openTabs,
    lastNormalWindowId,
    availableModels,
    mode,
    setMode,
    model,
    setModel,
    webModel,
    webModels,
    selectWebModel,
    refreshWebModels,
    activeTools,
    toggleToolMode,
    regenerateLastResponse,
    permissionMode,
    setPermissionMode,
    autoAttachPageContext,
    setAutoAttachPageContext,
    attachments,
    setAttachments,
    attachedTabIds,
    setAttachedTabIds,
    composerText,
    setComposerText,
    activeRun,
    pendingApproval,
    pendingHandoff,
    recording,
    recordedDraftSteps,
    setRecordedDraftSteps,
    connectionState,
    queuedActionSeq,
    actionNotice,
    showNotice,
    dismissActionNotice,
    post,
    sendMessage,
    abortRun,
    decideApproval,
    resolveHandoff,
    testConnection,
    syncModels,
    checkWebSession,
    openGeminiSignIn,
    newChat,
  };
}
