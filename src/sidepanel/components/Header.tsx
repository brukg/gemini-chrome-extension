import { Clock, History, Plus, Settings, Workflow } from 'lucide-react';
import type { AgentMode, AuthProvider, ModelOption, WebSessionStatus } from '../../shared/types';
import { GeminiSparkleIcon } from './GeminiLogo';

export type ActiveDrawer = 'chat' | 'history' | 'workflows' | 'schedules' | 'settings';

interface HeaderProps {
  authProvider: AuthProvider;
  webSession: WebSessionStatus;
  mode: AgentMode;
  onModeChange: (mode: AgentMode) => void;
  model: string;
  models: ModelOption[];
  onModelChange: (modelId: string) => void;
  activeDrawer: ActiveDrawer;
  onSelectDrawer: (drawer: ActiveDrawer) => void;
  onNewChat: () => void;
}

export function Header({
  authProvider,
  webSession,
  mode,
  onModeChange,
  model,
  models,
  onModelChange,
  activeDrawer,
  onSelectDrawer,
  onNewChat,
}: HeaderProps) {
  const dotColor =
    webSession.state === 'connected'
      ? 'bg-emerald-500'
      : webSession.state === 'connecting'
      ? 'bg-blue-500 animate-pulse'
      : webSession.state === 'needs_signin' || webSession.state === 'error'
      ? 'bg-amber-500'
      : 'bg-slate-400';

  return (
    <header className="h-12 shrink-0 px-2.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-1.5">
      <div className="flex items-center gap-1.5 min-w-0">
        <button
          type="button"
          onClick={() => onSelectDrawer('chat')}
          title="Back to chat"
          className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
        >
          <GeminiSparkleIcon className="w-5 h-5" />
        </button>

        {authProvider === 'api' ? (
          <select
            aria-label="Select Gemini model"
            value={model}
            onChange={(e) => onModelChange(e.target.value)}
            className="max-w-[130px] text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-lg px-2 py-1 border border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:outline-none focus:ring-1 focus:ring-blue-500 truncate cursor-pointer"
          >
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        ) : (
          <button
            type="button"
            onClick={() => onSelectDrawer('settings')}
            title="Switch Gemini connection mode in Settings"
            data-testid="provider-pill"
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/70 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate cursor-pointer"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                authProvider === 'builtin' ? 'bg-indigo-500' : dotColor
              }`}
            />
            <span className="truncate">
              {authProvider === 'builtin' ? 'Gemini Nano' : 'Gemini Web'}
            </span>
          </button>
        )}

        <div
          className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700 shrink-0"
          role="group"
          aria-label="Assistant mode"
        >
          <button
            type="button"
            onClick={() => onModeChange('ask')}
            className={`px-2 py-0.5 text-[11px] font-semibold rounded-md transition cursor-pointer ${
              mode === 'ask'
                ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-300 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Ask
          </button>
          <button
            type="button"
            onClick={() => onModeChange('agent')}
            className={`px-2 py-0.5 text-[11px] font-semibold rounded-md transition cursor-pointer ${
              mode === 'agent'
                ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            Agent
          </button>
        </div>
      </div>

      <div className="flex items-center gap-0.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onSelectDrawer('chat');
          }}
          title="New Chat"
          aria-label="New Chat"
          className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onSelectDrawer(activeDrawer === 'history' ? 'chat' : 'history')}
          title="Chat History"
          aria-label="Chat History"
          className={`p-1.5 rounded-lg transition cursor-pointer ${
            activeDrawer === 'history'
              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400'
              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <History className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onSelectDrawer(activeDrawer === 'workflows' ? 'chat' : 'workflows')}
          title="Workflows & Shortcuts"
          aria-label="Workflows & Shortcuts"
          className={`p-1.5 rounded-lg transition cursor-pointer ${
            activeDrawer === 'workflows'
              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400'
              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Workflow className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onSelectDrawer(activeDrawer === 'schedules' ? 'chat' : 'schedules')}
          title="Scheduled Tasks"
          aria-label="Scheduled Tasks"
          className={`p-1.5 rounded-lg transition cursor-pointer ${
            activeDrawer === 'schedules'
              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400'
              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Clock className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onSelectDrawer(activeDrawer === 'settings' ? 'chat' : 'settings')}
          title="Settings"
          aria-label="Settings"
          className={`p-1.5 rounded-lg transition cursor-pointer ${
            activeDrawer === 'settings'
              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400'
              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
}
