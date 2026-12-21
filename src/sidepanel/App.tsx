import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, KeyRound, Loader2, RefreshCw, X } from 'lucide-react';
import { ActiveTabBar } from './components/ActiveTabBar';
import { ApprovalBanner } from './components/ApprovalBanner';
import { Composer } from './components/Composer';
import { Header, type ActiveDrawer } from './components/Header';
import { HistoryDrawer } from './components/HistoryDrawer';
import { MessageList } from './components/MessageList';
import { SchedulesPanel } from './components/SchedulesPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { WorkflowsPanel } from './components/WorkflowsPanel';
import { useAgentPort } from './hooks/useAgentPort';

export function App() {
  const agent = useAgentPort();
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawer>('chat');
  const isDetached = useMemo(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('detached') === '1',
    []
  );
  const isEmbedded = useMemo(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('embedded') === '1',
    []
  );

  const closeCurrentSurface = useCallback(() => {
    if (isEmbedded) {
      chrome.runtime?.sendMessage({ type: 'CLOSE_EMBEDDED_PANEL' }).catch(() => {});
      return;
    }
    window.close();
  }, [isEmbedded]);

  const handlePopOutToPopup = useCallback(() => {
    if (typeof chrome === 'undefined') return;
    chrome.runtime
      ?.sendMessage({
        type: 'OPEN_DETACHED_POPUP',
        conversationId: agent.activeConversationId ?? undefined,
      })
      .then((res: { ok?: boolean } | undefined) => {
        if (res?.ok) {
          closeCurrentSurface();
        } else {
          agent.showNotice('error', 'Could not open detached popup window.');
        }
      })
      .catch(() => {
        agent.showNotice('error', 'Could not open detached popup window.');
      });
  }, [agent.activeConversationId, agent.showNotice, closeCurrentSurface]);

  const handleAttachToSidePanel = useCallback(() => {
    if (typeof chrome === 'undefined') return;
    const windowId = agent.activeTab?.windowId ?? agent.lastNormalWindowId;
    if (typeof windowId === 'number' && windowId > 0 && chrome.sidePanel?.open) {
      chrome.sidePanel
        .open({ windowId })
        .then(() => {
          chrome.windows?.update?.(windowId, { focused: true }).catch(() => {});
          closeCurrentSurface();
        })
        .catch(() => {
          agent.showNotice(
            'info',
            'Press Alt+G in your browser window to reopen the docked Side Panel.'
          );
        });
      return;
    }

    chrome.windows
      ?.getLastFocused?.({ windowTypes: ['normal'] })
      .then((win) => {
        if (typeof win?.id === 'number' && chrome.sidePanel?.open) {
          return chrome.sidePanel.open({ windowId: win.id }).then(() => {
            closeCurrentSurface();
          });
        }
        agent.showNotice(
          'info',
          'Press Alt+G in your browser window to reopen the docked Side Panel.'
        );
        return undefined;
      })
      .catch(() => {
        agent.showNotice(
          'info',
          'Press Alt+G in your browser window to reopen the docked Side Panel.'
        );
      });
  }, [agent.activeTab?.windowId, agent.lastNormalWindowId, agent.showNotice, closeCurrentSurface]);

  const handleMinimizeToFloatingBox = useCallback(() => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) return;
    chrome.runtime
      .sendMessage({
        type: 'MINIMIZE_TO_QUICK_CARD',
        conversationId: agent.activeConversationId ?? undefined,
      })
      .then((res: { ok?: boolean } | undefined) => {
        if (res?.ok) {
          window.close();
        }
      })
      .catch(() => {
        agent.showNotice('error', 'Could not move chat to the active page.');
      });
  }, [agent.activeConversationId, agent.showNotice]);

  useEffect(() => {
    if (agent.recordedDraftSteps && agent.recordedDraftSteps.length > 0) {
      setActiveDrawer('workflows');
    }
  }, [agent.recordedDraftSteps]);

  useEffect(() => {
    if (agent.queuedActionSeq > 0) {
      setActiveDrawer('chat');
    }
  }, [agent.queuedActionSeq]);

  if (agent.loading) {
    return (
      <div className="h-full flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
      </div>
    );
  }

  const showWebSignInBanner =
    agent.settings.authProvider === 'web' && agent.webSession.state === 'needs_signin';
  const showMissingApiKeyBanner =
    agent.settings.authProvider === 'api' && !agent.settings.apiKey.trim();

  return (
    <div className="h-full flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <Header
        authProvider={agent.settings.authProvider}
        webSession={agent.webSession}
        webModel={agent.webModel}
        webModels={agent.webModels}
        mode={agent.mode}
        onModeChange={agent.setMode}
        model={agent.model}
        models={agent.availableModels}
        thinkingLevel={agent.settings.thinkingLevel}
        onModelChange={agent.setModel}
        onSelectWebModel={agent.selectWebModel}
        onRefreshWebModels={agent.refreshWebModels}
        onSelectThinkingLevel={(thinkingLevel) =>
          agent.post({ type: 'UPDATE_SETTINGS', settings: { thinkingLevel } })
        }
        onSwitchProvider={(authProvider) =>
          agent.post({ type: 'UPDATE_SETTINGS', settings: { authProvider } })
        }
        activeDrawer={activeDrawer}
        onSelectDrawer={setActiveDrawer}
        onNewChat={agent.newChat}
        isDetached={isDetached}
        onDetachToPopup={isDetached ? undefined : handlePopOutToPopup}
        onAttachToSidePanel={isDetached || isEmbedded ? handleAttachToSidePanel : undefined}
        onMinimizeToQuickCard={isEmbedded ? undefined : handleMinimizeToFloatingBox}
      />

      {agent.actionNotice && (
        <div
          data-testid="action-notice-banner"
          className={`mx-3 mt-2 px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            agent.actionNotice.level === 'error'
              ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-200'
              : 'border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-blue-800 dark:text-blue-200'
          }`}
        >
          <span>{agent.actionNotice.message}</span>
          <button
            type="button"
            aria-label="Dismiss notice"
            onClick={agent.dismissActionNotice}
            className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {activeDrawer === 'chat' && (
        <>
          <ActiveTabBar
            activeTab={agent.activeTab}
            openTabs={agent.openTabs}
            autoAttachPageContext={agent.autoAttachPageContext}
            onTogglePageContext={() => agent.setAutoAttachPageContext((v) => !v)}
            attachedTabIds={agent.attachedTabIds}
            onToggleAttachTab={(tabId) =>
              agent.setAttachedTabIds((prev) =>
                prev.includes(tabId) ? prev.filter((id) => id !== tabId) : [...prev, tabId]
              )
            }
            onCaptureScreenshot={() => agent.post({ type: 'CAPTURE_SCREENSHOT' })}
            onStartRegionSnip={() => agent.post({ type: 'START_REGION_SNIP' })}
            onAttachYouTubeTranscript={() => agent.post({ type: 'ATTACH_YOUTUBE_TRANSCRIPT' })}
            onGroupAttachedTabs={(tabIds) => agent.post({ type: 'GROUP_TABS', tabIds })}
          />

          {showWebSignInBanner && (
            <div
              data-testid="web-signin-banner"
              className="mx-3 mt-2 p-2.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-xs space-y-2"
            >
              <div className="font-semibold text-amber-900 dark:text-amber-200">
                Sign in to Gemini in Chrome to connect
              </div>
              <p className="text-[11px] text-amber-800 dark:text-amber-300">
                Open gemini.google.com with your Google account once, then click Retry - no API key needed.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={agent.openGeminiSignIn}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer"
                >
                  Open gemini.google.com <ExternalLink className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => agent.checkWebSession(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-[11px] font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" /> Retry
                </button>
              </div>
            </div>
          )}

          {showMissingApiKeyBanner && (
            <div className="mx-3 mt-2 p-2.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-xs space-y-2">
              <div className="font-semibold text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5" /> API Key provider selected without a key
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    agent.post({ type: 'UPDATE_SETTINGS', settings: { authProvider: 'web' } })
                  }
                  className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer"
                >
                  Use Signed-in Gemini Web (No API Key)
                </button>
                <button
                  type="button"
                  onClick={() => setActiveDrawer('settings')}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-[11px] font-semibold cursor-pointer"
                >
                  Open Settings
                </button>
              </div>
            </div>
          )}

          <MessageList
            conversation={agent.activeConversation}
            activeRun={agent.activeRun}
            activeTab={agent.activeTab}
            shortcuts={agent.shortcuts}
            onQuickPrompt={(prompt, mode) => agent.sendMessage(prompt, mode)}
            onRegenerate={agent.regenerateLastResponse}
            onEditPrompt={(txt) => agent.setComposerText(txt)}
            onSeekYouTube={(seconds) => agent.post({ type: 'SEEK_YOUTUBE_VIDEO', seconds })}
          />

          <ApprovalBanner
            approval={agent.pendingApproval}
            handoff={agent.pendingHandoff}
            onDecideApproval={agent.decideApproval}
            onResolveHandoff={agent.resolveHandoff}
          />

          <Composer
            authProvider={agent.settings.authProvider}
            activeTab={agent.activeTab}
            text={agent.composerText}
            onTextChange={agent.setComposerText}
            attachments={agent.attachments}
            onAddAttachment={(att) => agent.setAttachments((prev) => [...prev, att])}
            onRemoveAttachment={(id) =>
              agent.setAttachments((prev) => prev.filter((a) => a.id !== id))
            }
            attachedTabIds={agent.attachedTabIds}
            openTabs={agent.openTabs}
            onAttachTab={(tabId) =>
              agent.setAttachedTabIds((prev) =>
                prev.includes(tabId) ? prev : [...prev, tabId]
              )
            }
            onRemoveAttachedTab={(tabId) =>
              agent.setAttachedTabIds((prev) => prev.filter((id) => id !== tabId))
            }
            activeTools={agent.activeTools}
            onToggleToolMode={agent.toggleToolMode}
            permissionMode={agent.permissionMode}
            onPermissionModeChange={agent.setPermissionMode}
            shortcuts={agent.shortcuts}
            activeRun={agent.activeRun}
            recording={agent.recording}
            onStartRecording={() => agent.post({ type: 'START_RECORDING' })}
            onStopRecording={() => agent.post({ type: 'STOP_RECORDING' })}
            onOpenDrivePicker={() => agent.post({ type: 'OPEN_GEMINI_DRIVE_PICKER' })}
            onAttachCurrentPage={() => agent.post({ type: 'ATTACH_CURRENT_PAGE' })}
            onAttachSelection={() => agent.post({ type: 'ATTACH_SELECTION' })}
            onCaptureScreenshot={() => agent.post({ type: 'CAPTURE_SCREENSHOT' })}
            onCaptureAnnotatedScreenshot={() =>
              agent.post({ type: 'CAPTURE_ANNOTATED_SCREENSHOT' })
            }
            onStartRegionSnip={() => agent.post({ type: 'START_REGION_SNIP' })}
            onAttachConsoleLogs={() => agent.post({ type: 'ATTACH_CONSOLE_LOGS' })}
            onAttachYouTubeTranscript={() => agent.post({ type: 'ATTACH_YOUTUBE_TRANSCRIPT' })}
            onSend={() => agent.sendMessage()}
            onAbort={agent.abortRun}
          />
        </>
      )}

      {activeDrawer === 'history' && (
        <HistoryDrawer
          conversations={agent.conversations}
          activeConversationId={agent.activeConversationId}
          onSelectConversation={(id) => {
            agent.setActiveConversationId(id);
            setActiveDrawer('chat');
          }}
          onDeleteConversation={(id) =>
            agent.post({ type: 'DELETE_CONVERSATION', conversationId: id })
          }
        />
      )}

      {activeDrawer === 'workflows' && (
        <WorkflowsPanel
          shortcuts={agent.shortcuts}
          recording={agent.recording}
          draftRecordedSteps={agent.recordedDraftSteps}
          onClearDraftSteps={() => agent.setRecordedDraftSteps(null)}
          onStartRecording={() => agent.post({ type: 'START_RECORDING' })}
          onStopRecording={() => agent.post({ type: 'STOP_RECORDING' })}
          onSaveShortcut={(shortcut) => agent.post({ type: 'SAVE_SHORTCUT', shortcut })}
          onDeleteShortcut={(id) => agent.post({ type: 'DELETE_SHORTCUT', shortcutId: id })}
          onRunShortcut={(shortcut) => {
            setActiveDrawer('chat');
            agent.setMode(shortcut.mode);
            agent.sendMessage(shortcut.prompt, shortcut.mode);
          }}
        />
      )}

      {activeDrawer === 'schedules' && (
        <SchedulesPanel
          schedules={agent.schedules}
          scheduleLogs={agent.scheduleLogs}
          onSaveSchedule={(schedule) => agent.post({ type: 'SAVE_SCHEDULE', schedule })}
          onDeleteSchedule={(id) => agent.post({ type: 'DELETE_SCHEDULE', scheduleId: id })}
          onRunNow={(id) => agent.post({ type: 'RUN_SCHEDULE_NOW', scheduleId: id })}
        />
      )}

      {activeDrawer === 'settings' && (
        <SettingsPanel
          settings={agent.settings}
          webSession={agent.webSession}
          availableModels={agent.availableModels}
          connectionState={agent.connectionState}
          onUpdateSettings={(partial) => agent.post({ type: 'UPDATE_SETTINGS', settings: partial })}
          onSyncModels={(apiKey, baseUrl) => agent.syncModels(apiKey, baseUrl)}
          onCheckWebSession={() => agent.checkWebSession(true)}
          onOpenGeminiSignIn={agent.openGeminiSignIn}
        />
      )}
    </div>
  );
}
