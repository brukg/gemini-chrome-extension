import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ActiveTabBar } from './components/ActiveTabBar';
import { ApprovalBanner } from './components/ApprovalBanner';
import { Composer } from './components/Composer';
import { Header, type ActiveDrawer } from './components/Header';
import { HistoryDrawer } from './components/HistoryDrawer';
import { MessageList } from './components/MessageList';
import { Onboarding } from './components/Onboarding';
import { SchedulesPanel } from './components/SchedulesPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { WorkflowsPanel } from './components/WorkflowsPanel';
import { useAgentPort } from './hooks/useAgentPort';

export function App() {
  const agent = useAgentPort();
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawer>('chat');

  useEffect(() => {
    if (agent.recordedDraftSteps && agent.recordedDraftSteps.length > 0) {
      setActiveDrawer('workflows');
    }
  }, [agent.recordedDraftSteps]);

  if (agent.loading) {
    return (
      <div className="h-full flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-500">
        <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
      </div>
    );
  }

  if (!agent.settings.apiKey) {
    return (
      <Onboarding
        initialBaseUrl={agent.settings.baseUrl}
        connectionState={agent.connectionState}
        onVerifyAndConnect={(apiKey, baseUrl) => agent.testConnection(apiKey, baseUrl)}
      />
    );
  }

  return (
    <div className="h-full flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <Header
        mode={agent.mode}
        onModeChange={agent.setMode}
        model={agent.model}
        models={agent.availableModels}
        onModelChange={agent.setModel}
        activeDrawer={activeDrawer}
        onSelectDrawer={setActiveDrawer}
        onNewChat={agent.newChat}
      />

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
            onGroupAttachedTabs={(tabIds) => agent.post({ type: 'GROUP_TABS', tabIds })}
          />

          <MessageList
            conversation={agent.activeConversation}
            activeRun={agent.activeRun}
            activeTab={agent.activeTab}
            shortcuts={agent.shortcuts}
            onQuickPrompt={(prompt, mode) => agent.sendMessage(prompt, mode)}
          />

          <ApprovalBanner
            approval={agent.pendingApproval}
            handoff={agent.pendingHandoff}
            onDecideApproval={agent.decideApproval}
            onResolveHandoff={agent.resolveHandoff}
          />

          <Composer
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
            permissionMode={agent.permissionMode}
            onPermissionModeChange={agent.setPermissionMode}
            shortcuts={agent.shortcuts}
            activeRun={agent.activeRun}
            recording={agent.recording}
            onStartRecording={() => agent.post({ type: 'START_RECORDING' })}
            onStopRecording={() => agent.post({ type: 'STOP_RECORDING' })}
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
          onDeleteConversation={(id) => agent.post({ type: 'DELETE_CONVERSATION', conversationId: id })}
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
          availableModels={agent.availableModels}
          connectionState={agent.connectionState}
          onUpdateSettings={(partial) => agent.post({ type: 'UPDATE_SETTINGS', settings: partial })}
          onSyncModels={(apiKey, baseUrl) => agent.syncModels(apiKey, baseUrl)}
        />
      )}
    </div>
  );
}
