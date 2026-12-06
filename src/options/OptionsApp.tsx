import { useState } from 'react';
import { Clock, Loader2, Settings, Workflow } from 'lucide-react';
import { GeminiBadgeLogo } from '../sidepanel/components/GeminiLogo';
import { SchedulesPanel } from '../sidepanel/components/SchedulesPanel';
import { SettingsPanel } from '../sidepanel/components/SettingsPanel';
import { WorkflowsPanel } from '../sidepanel/components/WorkflowsPanel';
import { useAgentPort } from '../sidepanel/hooks/useAgentPort';

type OptionsTab = 'settings' | 'workflows' | 'schedules';

export function OptionsApp() {
  const agent = useAgentPort();
  const [tab, setTab] = useState<OptionsTab>('settings');

  if (agent.loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <Loader2 className="w-7 h-7 animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <div className="max-w-4xl mx-auto py-8 px-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <GeminiBadgeLogo className="w-10 h-10" />
            <div>
              <h1 className="text-xl font-bold tracking-tight">Side Panel Agent for Gemini</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Unofficial Assistant — Extension Settings, Site Permissions, Workflows & Scheduled Tasks
              </p>
            </div>
          </div>

          <nav className="inline-flex rounded-xl bg-white dark:bg-slate-900 p-1 border border-slate-200 dark:border-slate-800 shadow-xs">
            <button
              type="button"
              onClick={() => setTab('settings')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                tab === 'settings'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Settings className="w-3.5 h-3.5" />
              Settings
            </button>
            <button
              type="button"
              onClick={() => setTab('workflows')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                tab === 'workflows'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Workflow className="w-3.5 h-3.5" />
              Workflows
            </button>
            <button
              type="button"
              onClick={() => setTab('schedules')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                tab === 'schedules'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              Schedules
            </button>
          </nav>
        </div>

        <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
          {tab === 'settings' && (
            <SettingsPanel
              settings={agent.settings}
              webSession={agent.webSession}
              availableModels={agent.availableModels}
              connectionState={agent.connectionState}
              onUpdateSettings={(partial) =>
                agent.post({ type: 'UPDATE_SETTINGS', settings: partial })
              }
              onSyncModels={(apiKey, baseUrl) => agent.syncModels(apiKey, baseUrl)}
              onCheckWebSession={() => agent.checkWebSession(true)}
              onOpenGeminiSignIn={agent.openGeminiSignIn}
              isOptionsPage
            />
          )}

          {tab === 'workflows' && (
            <WorkflowsPanel
              shortcuts={agent.shortcuts}
              recording={agent.recording}
              draftRecordedSteps={agent.recordedDraftSteps}
              onClearDraftSteps={() => agent.setRecordedDraftSteps(null)}
              onStartRecording={() => agent.post({ type: 'START_RECORDING' })}
              onStopRecording={() => agent.post({ type: 'STOP_RECORDING' })}
              onSaveShortcut={(shortcut) => agent.post({ type: 'SAVE_SHORTCUT', shortcut })}
              onDeleteShortcut={(id) => agent.post({ type: 'DELETE_SHORTCUT', shortcutId: id })}
              onRunShortcut={(shortcut) =>
                agent.sendMessage(shortcut.prompt, shortcut.mode)
              }
            />
          )}

          {tab === 'schedules' && (
            <SchedulesPanel
              schedules={agent.schedules}
              scheduleLogs={agent.scheduleLogs}
              onSaveSchedule={(schedule) => agent.post({ type: 'SAVE_SCHEDULE', schedule })}
              onDeleteSchedule={(id) => agent.post({ type: 'DELETE_SCHEDULE', scheduleId: id })}
              onRunNow={(id) => agent.post({ type: 'RUN_SCHEDULE_NOW', scheduleId: id })}
            />
          )}
        </div>
      </div>
    </div>
  );
}
