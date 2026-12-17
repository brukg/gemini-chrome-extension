import { useCallback, useEffect, useState } from 'react';
import { Clock, Loader2, Mic, Settings, Workflow } from 'lucide-react';
import { GeminiBadgeLogo } from '../sidepanel/components/GeminiLogo';
import { SchedulesPanel } from '../sidepanel/components/SchedulesPanel';
import { SettingsPanel } from '../sidepanel/components/SettingsPanel';
import { WorkflowsPanel } from '../sidepanel/components/WorkflowsPanel';
import { useAgentPort } from '../sidepanel/hooks/useAgentPort';

type OptionsTab = 'settings' | 'workflows' | 'schedules';

export function OptionsApp() {
  const agent = useAgentPort();
  const [tab, setTab] = useState<OptionsTab>('settings');
  const [requestMicMode] = useState(() =>
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('requestMic') === '1'
  );
  const [micStatus, setMicStatus] = useState<'idle' | 'requesting' | 'granted' | 'denied'>('idle');

  const requestMicrophonePermission = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicStatus('denied');
      return;
    }
    setMicStatus('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      setMicStatus('granted');
    } catch {
      setMicStatus('denied');
    }
  }, []);

  useEffect(() => {
    if (requestMicMode) {
      void requestMicrophonePermission();
    }
  }, [requestMicMode, requestMicrophonePermission]);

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
                Unofficial Assistant - Extension Settings, Site Permissions, Workflows & Scheduled Tasks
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

        {requestMicMode && (
          <div
            data-testid="mic-permission-banner"
            className="mb-5 p-4 rounded-2xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <Mic className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {micStatus === 'granted'
                    ? 'Microphone access granted'
                    : micStatus === 'denied'
                    ? 'Microphone access was blocked'
                    : 'Allow microphone access for voice dictation'}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  {micStatus === 'granted'
                    ? 'You can close this tab and click the Mic button in the Gemini Side Panel.'
                    : micStatus === 'denied'
                    ? 'Allow Microphone in Chrome site settings for this extension, then click Retry.'
                    : 'Chrome requires granting microphone permission in a full tab once before using voice input in the Side Panel.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              data-testid="grant-mic-btn"
              onClick={() => void requestMicrophonePermission()}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
            >
              {micStatus === 'granted'
                ? 'Re-check Mic'
                : micStatus === 'denied'
                ? 'Retry Mic Access'
                : 'Grant Microphone Access'}
            </button>
          </div>
        )}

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
