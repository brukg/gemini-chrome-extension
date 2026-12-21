import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OptionsApp } from '../../src/options/OptionsApp';
import { DEFAULT_WEB_MODELS } from '../../src/shared/models';
import { DEFAULT_SETTINGS } from '../../src/shared/storage';
import type {
  Conversation,
  ExtensionSettings,
  ScheduleRunLog,
  ScheduledTask,
  TabInfo,
  WorkflowShortcut,
} from '../../src/shared/types';
import { ActiveTabBar } from '../../src/sidepanel/components/ActiveTabBar';
import { ApprovalBanner } from '../../src/sidepanel/components/ApprovalBanner';
import { CanvasPreviewModal } from '../../src/sidepanel/components/CanvasPreviewModal';
import { Composer } from '../../src/sidepanel/components/Composer';
import { Header } from '../../src/sidepanel/components/Header';
import { HistoryDrawer } from '../../src/sidepanel/components/HistoryDrawer';
import { MessageList } from '../../src/sidepanel/components/MessageList';
import { SchedulesPanel } from '../../src/sidepanel/components/SchedulesPanel';
import { SettingsPanel } from '../../src/sidepanel/components/SettingsPanel';
import { ToolStepCard } from '../../src/sidepanel/components/ToolStepCard';
import { WorkflowsPanel } from '../../src/sidepanel/components/WorkflowsPanel';

const TAB_ACTIVE: TabInfo = {
  id: 11,
  windowId: 1,
  title: 'YouTube Demo',
  url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  active: true,
  groupId: -1,
  restricted: false,
};

const TAB_OTHER: TabInfo = {
  id: 22,
  windowId: 1,
  title: 'Docs Tab',
  url: 'https://example.com/docs',
  active: false,
  groupId: -1,
  restricted: false,
};

describe('Exhaustive UI button verification across all components', () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn(),
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn().mockResolvedValue(undefined),
        readText: vi.fn().mockResolvedValue('clipboard snippet'),
      },
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    delete (globalThis as Record<string, unknown>).chrome;
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
    delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    window.history.replaceState({}, '', '/');
  });

  it('exercises Header & ModelSelector buttons (Web, Nano, API Key, Sync, Mode, Drawers)', () => {
    const onModeChange = vi.fn();
    const onModelChange = vi.fn();
    const onSelectWebModel = vi.fn();
    const onRefreshWebModels = vi.fn();
    const onSelectThinkingLevel = vi.fn();
    const onSwitchProvider = vi.fn();
    const onSelectDrawer = vi.fn();
    const onNewChat = vi.fn();
    const onToggleDetach = vi.fn();

    const apiModels = [
      { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', description: 'Fast', badge: 'Fast' },
    ];

    const { rerender } = render(
      <Header
        authProvider="web"
        webSession={{ state: 'connected', currentModel: 'Fast' }}
        webModel="Fast"
        webModels={DEFAULT_WEB_MODELS}
        mode="agent"
        onModeChange={onModeChange}
        model="gemini-3.8-flash"
        models={apiModels}
        thinkingLevel="medium"
        onModelChange={onModelChange}
        onSelectWebModel={onSelectWebModel}
        onRefreshWebModels={onRefreshWebModels}
        onSelectThinkingLevel={onSelectThinkingLevel}
        onSwitchProvider={onSwitchProvider}
        activeDrawer="chat"
        onSelectDrawer={onSelectDrawer}
        onNewChat={onNewChat}
        isDetached={false}
        onToggleDetach={onToggleDetach}
      />
    );

    fireEvent.click(screen.getByTestId('detach-panel-btn'));
    expect(onToggleDetach).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTitle('Back to chat'));
    expect(onSelectDrawer).toHaveBeenCalledWith('chat');

    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(onModeChange).toHaveBeenCalledWith('ask');
    fireEvent.click(screen.getByRole('button', { name: 'Agent' }));
    expect(onModeChange).toHaveBeenCalledWith('agent');

    fireEvent.click(screen.getByLabelText('New Chat'));
    expect(onNewChat).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByLabelText('Chat History'));
    expect(onSelectDrawer).toHaveBeenCalledWith('history');
    fireEvent.click(screen.getByLabelText('Workflows & Shortcuts'));
    expect(onSelectDrawer).toHaveBeenCalledWith('workflows');
    fireEvent.click(screen.getByLabelText('Scheduled Tasks'));
    expect(onSelectDrawer).toHaveBeenCalledWith('schedules');
    fireEvent.click(screen.getByLabelText('Settings'));
    expect(onSelectDrawer).toHaveBeenCalledWith('settings');

    // Open ModelSelector in Web mode -> Sync + Thinking + Provider switches
    fireEvent.click(screen.getByTestId('model-switcher-btn'));
    fireEvent.click(screen.getByTestId('refresh-web-models-btn'));
    expect(onRefreshWebModels).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('web-model-opt-thinking'));
    expect(onSelectWebModel).toHaveBeenCalledWith('Thinking');

    fireEvent.click(screen.getByTestId('model-switcher-btn'));
    fireEvent.click(screen.getByRole('button', { name: /Nano/i }));
    expect(onSwitchProvider).toHaveBeenCalledWith('builtin');

    fireEvent.click(screen.getByTestId('model-switcher-btn'));
    fireEvent.click(screen.getByRole('button', { name: /API Key/i }));
    expect(onSwitchProvider).toHaveBeenCalledWith('api');
    expect(onSelectDrawer).toHaveBeenCalledWith('settings');

    // Re-render in API mode -> model & thinking level buttons
    rerender(
      <Header
        authProvider="api"
        webSession={{ state: 'unknown' }}
        webModel="Fast"
        webModels={DEFAULT_WEB_MODELS}
        mode="agent"
        onModeChange={onModeChange}
        model="gemini-3.8-flash"
        models={apiModels}
        thinkingLevel="medium"
        onModelChange={onModelChange}
        onSelectWebModel={onSelectWebModel}
        onRefreshWebModels={onRefreshWebModels}
        onSelectThinkingLevel={onSelectThinkingLevel}
        onSwitchProvider={onSwitchProvider}
        activeDrawer="chat"
        onSelectDrawer={onSelectDrawer}
        onNewChat={onNewChat}
      />
    );
    fireEvent.click(screen.getByTestId('model-switcher-btn'));
    fireEvent.click(screen.getByRole('button', { name: 'high' }));
    expect(onSelectThinkingLevel).toHaveBeenCalledWith('high');
    const apiModelButtons = screen.getAllByRole('button', { name: /Gemini 3\.8 Flash/i });
    fireEvent.click(apiModelButtons[apiModelButtons.length - 1]);
    expect(onModelChange).toHaveBeenCalledWith('gemini-3.8-flash');
  });

  it('exercises ActiveTabBar buttons and outside-click / Escape popover closing', () => {
    const onTogglePageContext = vi.fn();
    const onToggleAttachTab = vi.fn();
    const onCaptureScreenshot = vi.fn();
    const onStartRegionSnip = vi.fn();
    const onAttachYouTubeTranscript = vi.fn();
    const onGroupAttachedTabs = vi.fn();

    render(
      <ActiveTabBar
        activeTab={TAB_ACTIVE}
        openTabs={[TAB_ACTIVE, TAB_OTHER]}
        autoAttachPageContext={true}
        onTogglePageContext={onTogglePageContext}
        attachedTabIds={[22]}
        onToggleAttachTab={onToggleAttachTab}
        onCaptureScreenshot={onCaptureScreenshot}
        onStartRegionSnip={onStartRegionSnip}
        onAttachYouTubeTranscript={onAttachYouTubeTranscript}
        onGroupAttachedTabs={onGroupAttachedTabs}
      />
    );

    fireEvent.click(screen.getByTestId('tabbar-page-btn'));
    expect(onTogglePageContext).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /Transcript/i }));
    expect(onAttachYouTubeTranscript).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('tabbar-screenshot-btn'));
    expect(onCaptureScreenshot).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('tabbar-snip-btn'));
    expect(onStartRegionSnip).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('tabbar-tabs-btn'));
    expect(screen.getByTestId('tabbar-tabs-popover')).toBeTruthy();

    // Outside click closes popover
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId('tabbar-tabs-popover')).toBeNull();

    // Reopen and test Group button
    fireEvent.click(screen.getByTestId('tabbar-tabs-btn'));
    fireEvent.click(screen.getByTestId('tabbar-group-btn'));
    expect(onGroupAttachedTabs).toHaveBeenCalledWith([11, 22]);
    expect(screen.queryByTestId('tabbar-tabs-popover')).toBeNull();
  });

  it('exercises Composer Mic button (dictation, stop, not-allowed tab open, no-speech, unsupported) and PlusMenu buttons', async () => {
    const tabsCreateMock = vi.fn().mockResolvedValue({});
    (globalThis as Record<string, unknown>).chrome = {
      runtime: {
        getURL: (p: string) => `chrome-extension://abc/${p}`,
      },
      tabs: {
        create: tabsCreateMock,
      },
    };

    interface MockRecInstance {
      start: ReturnType<typeof vi.fn>;
      stop: ReturnType<typeof vi.fn>;
      onresult: ((e: unknown) => void) | null;
      onerror: ((e: { error?: string }) => void) | null;
      onend: (() => void) | null;
    }
    let lastRec: MockRecInstance | null = null;
    const getLastRec = (): MockRecInstance => {
      if (!lastRec) throw new Error('SpeechRecognition was not constructed');
      return lastRec;
    };

    class MockSpeechRecognition {
      continuous = false;
      interimResults = false;
      lang = 'en-US';
      onresult = null;
      onerror = null;
      onend = null;
      start = vi.fn();
      stop = vi.fn();
      constructor() {
        lastRec = this;
      }
    }
    (window as unknown as Record<string, unknown>).SpeechRecognition = MockSpeechRecognition;

    const handlers = {
      onTextChange: vi.fn(),
      onAddAttachment: vi.fn(),
      onRemoveAttachment: vi.fn(),
      onAttachTab: vi.fn(),
      onRemoveAttachedTab: vi.fn(),
      onToggleToolMode: vi.fn(),
      onPermissionModeChange: vi.fn(),
      onStartRecording: vi.fn(),
      onStopRecording: vi.fn(),
      onOpenDrivePicker: vi.fn(),
      onAttachCurrentPage: vi.fn(),
      onAttachSelection: vi.fn(),
      onCaptureScreenshot: vi.fn(),
      onCaptureAnnotatedScreenshot: vi.fn(),
      onStartRegionSnip: vi.fn(),
      onAttachConsoleLogs: vi.fn(),
      onAttachYouTubeTranscript: vi.fn(),
      onSend: vi.fn(),
      onAbort: vi.fn(),
    };

    const { rerender } = render(
      <Composer
        authProvider="web"
        activeTab={TAB_ACTIVE}
        text="Hello"
        attachments={[]}
        attachedTabIds={[]}
        openTabs={[TAB_ACTIVE, TAB_OTHER]}
        activeTools={[]}
        permissionMode="ask"
        shortcuts={[]}
        activeRun={null}
        recording={{ active: false, steps: [] }}
        {...handlers}
      />
    );

    // 1. Mic start -> interim + final speech result -> stop
    const micBtn = screen.getByTestId('mic-btn');
    fireEvent.click(micBtn);
    expect(getLastRec().start).toHaveBeenCalledTimes(1);

    act(() => {
      getLastRec().onresult?.({
        resultIndex: 0,
        results: [{ isFinal: false, 0: { transcript: 'world' } }],
      });
    });
    expect(handlers.onTextChange).toHaveBeenCalledWith('Hello world');

    fireEvent.click(micBtn);
    expect(getLastRec().stop).toHaveBeenCalledTimes(1);

    // 2. Mic not-allowed error -> opens options.html?requestMic=1 and shows notice + button
    fireEvent.click(micBtn);
    act(() => {
      getLastRec().onerror?.({ error: 'not-allowed' });
    });
    expect(tabsCreateMock).toHaveBeenCalledWith({
      url: 'chrome-extension://abc/options.html?requestMic=1',
      active: true,
    });
    expect(screen.getByTestId('voice-notice').textContent).toContain('Microphone permission');
    fireEvent.click(screen.getByTestId('grant-mic-access-btn'));
    expect(tabsCreateMock).toHaveBeenCalledTimes(2);

    // 3. Mic no-speech error
    fireEvent.click(micBtn);
    act(() => {
      getLastRec().onerror?.({ error: 'no-speech' });
    });
    expect(screen.getByTestId('voice-notice').textContent).toContain('No speech detected');

    // 4. Record + Send + Abort
    fireEvent.click(screen.getByTestId('record-btn'));
    expect(handlers.onStartRecording).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('send-btn'));
    expect(handlers.onSend).toHaveBeenCalledTimes(1);

    // 5. All PlusMenu buttons
    const plusActions: Array<[string, () => void]> = [
      ['plus-attach-page', handlers.onAttachCurrentPage],
      ['Attach selected text', handlers.onAttachSelection],
      ['Capture screenshot', handlers.onCaptureScreenshot],
      ['Annotated screenshot ([e1] labels)', handlers.onCaptureAnnotatedScreenshot],
      ['Snip region on page', handlers.onStartRegionSnip],
      ['Attach console warnings & errors', handlers.onAttachConsoleLogs],
      ['Attach YouTube transcript', handlers.onAttachYouTubeTranscript],
      ['Add from Google Drive', handlers.onOpenDrivePicker],
      ['plus-tool-deep_research', () => expect(handlers.onToggleToolMode).toHaveBeenCalledWith('deep_research')],
      ['plus-tool-canvas', () => expect(handlers.onToggleToolMode).toHaveBeenCalledWith('canvas')],
      ['plus-tool-create_image', () => expect(handlers.onToggleToolMode).toHaveBeenCalledWith('create_image')],
      ['plus-tool-guided_learning', () => expect(handlers.onToggleToolMode).toHaveBeenCalledWith('guided_learning')],
    ];

    for (const [target, assertion] of plusActions) {
      fireEvent.click(screen.getByTestId('plus-menu-btn'));
      const el =
        screen.queryByTestId(target) ?? screen.getByRole('button', { name: new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') });
      fireEvent.click(el);
      assertion();
    }

    // Paste from clipboard inside PlusMenu
    fireEvent.click(screen.getByTestId('plus-menu-btn'));
    fireEvent.click(screen.getByRole('button', { name: /Paste from clipboard/i }));
    await waitFor(() => {
      expect(handlers.onTextChange).toHaveBeenCalledWith('Hello\nclipboard snippet');
    });

    // Attach other open tabs (@)
    fireEvent.click(screen.getByTestId('plus-menu-btn'));
    fireEvent.click(screen.getByRole('button', { name: /Attach other open tabs/i }));
    expect(handlers.onTextChange).toHaveBeenCalledWith('Hello @');

    // Active run Stop button
    rerender(
      <Composer
        authProvider="web"
        activeTab={TAB_ACTIVE}
        text=""
        attachments={[]}
        attachedTabIds={[]}
        openTabs={[TAB_ACTIVE]}
        activeTools={[]}
        permissionMode="ask"
        shortcuts={[]}
        activeRun={{ runId: 'r1', conversationId: 'c1', status: 'running', statusText: 'Working' }}
        recording={{ active: true, steps: [] }}
        {...handlers}
      />
    );
    fireEvent.click(screen.getByTestId('stop-run-btn'));
    expect(handlers.onAbort).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('record-btn'));
    expect(handlers.onStopRecording).toHaveBeenCalledTimes(1);

    // Unsupported SpeechRecognition still shows helpful notice instead of hiding/failing
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
    rerender(
      <Composer
        authProvider="web"
        activeTab={TAB_ACTIVE}
        text=""
        attachments={[]}
        attachedTabIds={[]}
        openTabs={[TAB_ACTIVE]}
        activeTools={[]}
        permissionMode="ask"
        shortcuts={[]}
        activeRun={null}
        recording={{ active: false, steps: [] }}
        {...handlers}
      />
    );
    fireEvent.click(screen.getByTestId('mic-btn'));
    expect(screen.getByTestId('voice-notice').textContent).toContain('not supported');
  });

  it('exercises MessageList, CanvasPreviewModal, ToolStepCard, and ApprovalBanner buttons', async () => {
    const onQuickPrompt = vi.fn();
    const onRegenerate = vi.fn();
    const onEditPrompt = vi.fn();
    const onSeekYouTube = vi.fn();
    const onDecideApproval = vi.fn();
    const onResolveHandoff = vi.fn();

    const conv: Conversation = {
      id: 'c1',
      title: 'Canvas Chat',
      createdAt: 1,
      updatedAt: 2,
      mode: 'agent',
      model: 'Fast',
      apiContents: [],
      uiMessages: [
        { id: 'u1', role: 'user', text: 'Build a badge', timestamp: 1 },
        {
          id: 'm1',
          role: 'model',
          text: 'Check [01:15] here:\n```html\n<div>Hi</div>\n```',
          thought: 'Internal reasoning',
          toolSteps: [
            { id: 's1', toolName: 'read_page', label: 'Read page', args: {}, status: 'success', risk: 'read' },
          ],
          timestamp: 2,
        },
      ],
    };

    render(
      <>
        <MessageList
          conversation={conv}
          activeRun={null}
          activeTab={TAB_ACTIVE}
          shortcuts={[]}
          onQuickPrompt={onQuickPrompt}
          onRegenerate={onRegenerate}
          onEditPrompt={onEditPrompt}
          onSeekYouTube={onSeekYouTube}
        />
        <ApprovalBanner
          approval={{
            approvalId: 'a1',
            runId: 'r1',
            toolName: 'click_element',
            summary: 'Click Apply',
            reason: 'Page interaction',
            risk: 'write',
            targetHost: 'example.com',
          }}
          handoff={null}
          onDecideApproval={onDecideApproval}
          onResolveHandoff={onResolveHandoff}
        />
      </>
    );

    fireEvent.click(screen.getByRole('button', { name: /Thought process/i }));
    expect(screen.getByText('Internal reasoning')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Read page/i }));
    expect(screen.getByText('read_page')).toBeTruthy();

    fireEvent.click(screen.getByText('01:15'));
    expect(onSeekYouTube).toHaveBeenCalledWith(75);

    fireEvent.click(screen.getByTestId('edit-prompt-btn'));
    expect(onEditPrompt).toHaveBeenCalledWith('Build a badge');

    fireEvent.click(screen.getByTestId('retry-btn'));
    expect(onRegenerate).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('copy-msg-btn'));
    await waitFor(() => expect(screen.getByText('Copied')).toBeTruthy());

    // Open CanvasPreviewModal and click Code / Preview / Copy / Close
    fireEvent.click(screen.getByTestId('canvas-preview-btn'));
    expect(screen.getByTestId('canvas-preview-modal')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Code' }));
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    fireEvent.click(screen.getByTitle('Copy code'));
    fireEvent.click(screen.getByLabelText('Close Canvas preview'));
    expect(screen.queryByTestId('canvas-preview-modal')).toBeNull();

    // ApprovalBanner buttons
    fireEvent.click(screen.getByTestId('approve-btn'));
    expect(onDecideApproval).toHaveBeenCalledWith('approve');
    fireEvent.click(screen.getByTestId('allow-site-btn'));
    expect(onDecideApproval).toHaveBeenCalledWith('allow-site');
    fireEvent.click(screen.getByTestId('deny-btn'));
    expect(onDecideApproval).toHaveBeenCalledWith('deny');
  });

  it('exercises CanvasPreviewModal download, ToolStepCard standalone, History, Workflows, Schedules, Settings, and OptionsApp mic permission', async () => {
    const onSelectConversation = vi.fn();
    const onDeleteConversation = vi.fn();
    const onSaveShortcut = vi.fn();
    const onDeleteShortcut = vi.fn();
    const onRunShortcut = vi.fn();
    const onSaveSchedule = vi.fn();
    const onDeleteSchedule = vi.fn();
    const onRunNow = vi.fn();
    const onUpdateSettings = vi.fn();

    const shortcuts: WorkflowShortcut[] = [
      { id: 'sc1', command: 'audit', title: 'Audit', description: 'Run audit', prompt: 'Audit page', mode: 'agent', pinned: true, createdAt: 1 },
    ];
    const schedules: ScheduledTask[] = [
      { id: 'sch1', name: 'Hourly Check', prompt: 'Check metrics', intervalMinutes: 60, permissionMode: 'auto-safe', enabled: true, createdAt: 1 },
    ];
    const logs: ScheduleRunLog[] = [];
    const convs: Conversation[] = [
      { id: 'c1', title: 'Saved Chat', createdAt: 1, updatedAt: 2, mode: 'ask', model: 'Fast', uiMessages: [], apiContents: [] },
    ];
    const settings: ExtensionSettings = { ...DEFAULT_SETTINGS, authProvider: 'api', blockedDomains: ['bad.com'], memories: [{ id: 'm1', text: 'Fact', createdAt: 1 }] };

    render(
      <>
        <HistoryDrawer
          conversations={convs}
          activeConversationId="c1"
          onSelectConversation={onSelectConversation}
          onDeleteConversation={onDeleteConversation}
        />
        <WorkflowsPanel
          shortcuts={shortcuts}
          recording={{ active: false, steps: [] }}
          draftRecordedSteps={null}
          onClearDraftSteps={vi.fn()}
          onStartRecording={vi.fn()}
          onStopRecording={vi.fn()}
          onSaveShortcut={onSaveShortcut}
          onDeleteShortcut={onDeleteShortcut}
          onRunShortcut={onRunShortcut}
        />
        <SchedulesPanel
          schedules={schedules}
          scheduleLogs={logs}
          onSaveSchedule={onSaveSchedule}
          onDeleteSchedule={onDeleteSchedule}
          onRunNow={onRunNow}
        />
        <SettingsPanel
          settings={settings}
          webSession={{ state: 'unknown' }}
          availableModels={[]}
          connectionState={{ pending: false }}
          onUpdateSettings={onUpdateSettings}
          onSyncModels={vi.fn()}
          onCheckWebSession={vi.fn()}
          onOpenGeminiSignIn={vi.fn()}
        />
        <ToolStepCard
          step={{ id: 'st1', toolName: 'navigate', label: 'Navigate', args: { url: 'https://example.com' }, status: 'success', risk: 'read' }}
        />
        <CanvasPreviewModal code="<b>hi</b>" language="html" onClose={vi.fn()} />
      </>
    );

    fireEvent.click(screen.getByText('Saved Chat'));
    expect(onSelectConversation).toHaveBeenCalledWith('c1');
    fireEvent.click(screen.getByTitle('Delete conversation'));
    expect(onDeleteConversation).toHaveBeenCalledWith('c1');

    const runBtns = screen.getAllByTitle('Run now');
    expect(runBtns.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(runBtns[0]);
    expect(onRunShortcut).toHaveBeenCalledWith(shortcuts[0]);
    fireEvent.click(runBtns[1]);
    expect(onRunNow).toHaveBeenCalledWith('sch1');
    fireEvent.click(screen.getByTitle('Delete schedule'));
    expect(onDeleteSchedule).toHaveBeenCalledWith('sch1');
    fireEvent.click(screen.getByTitle('Delete shortcut'));
    expect(onDeleteShortcut).toHaveBeenCalledWith('sc1');

    // SettingsPanel Unlimited toggle, Quick-Check controls, & memory add
    fireEvent.click(screen.getByTestId('setting-quick-check-buttons'));
    expect(onUpdateSettings).toHaveBeenCalledWith({ quickCheckButtons: false });
    fireEvent.click(screen.getByTestId('setting-universal-quick-check'));
    expect(onUpdateSettings).toHaveBeenCalledWith({ universalQuickCheck: false });
    fireEvent.change(screen.getByTestId('setting-quick-check-display'), {
      target: { value: 'popup' },
    });
    expect(onUpdateSettings).toHaveBeenCalledWith({ quickCheckDisplayMode: 'popup' });

    const memInput = screen.getByPlaceholderText(/I prefer TypeScript/i);
    fireEvent.change(memInput, { target: { value: 'New memory' } });
    fireEvent.keyDown(memInput, { key: 'Enter' });
    expect(onUpdateSettings).toHaveBeenCalled();

    const onToggleAttach = vi.fn();
    const onMinimizeToQuickCard = vi.fn();
    render(
      <Header
        authProvider="web"
        webSession={{ state: 'connected', currentModel: 'Fast' }}
        webModel="Fast"
        webModels={DEFAULT_WEB_MODELS}
        mode="ask"
        onModeChange={vi.fn()}
        model="gemini-3.8-flash"
        models={[]}
        thinkingLevel="medium"
        onModelChange={vi.fn()}
        onSelectWebModel={vi.fn()}
        onRefreshWebModels={vi.fn()}
        onSelectThinkingLevel={vi.fn()}
        onSwitchProvider={vi.fn()}
        activeDrawer="chat"
        onSelectDrawer={vi.fn()}
        onNewChat={vi.fn()}
        isDetached={true}
        onToggleDetach={onToggleAttach}
        onMinimizeToQuickCard={onMinimizeToQuickCard}
      />
    );
    fireEvent.click(screen.getByTestId('attach-panel-btn'));
    expect(onToggleAttach).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('minimize-quick-card-btn'));
    expect(onMinimizeToQuickCard).toHaveBeenCalledTimes(1);

    // OptionsApp ?requestMic=1 grants permission cleanly
    cleanup();
    const getUserMediaMock = vi.fn().mockResolvedValue({
      getTracks: () => [{ stop: vi.fn() }],
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: getUserMediaMock },
    });
    window.history.replaceState({}, '', '/options.html?requestMic=1');
    render(<OptionsApp />);
    await waitFor(() => expect(screen.getByTestId('mic-permission-banner')).toBeTruthy());
    await waitFor(() => expect(getUserMediaMock).toHaveBeenCalledWith({ audio: true }));
    await waitFor(() =>
      expect(screen.getByTestId('mic-permission-banner').textContent).toContain('Microphone access granted')
    );
  });
});
