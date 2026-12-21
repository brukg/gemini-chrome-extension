import { Clock, History, Minimize2, PanelRight, PictureInPicture2, Plus, Settings, Workflow } from 'lucide-react';
import type {
  AgentMode,
  AuthProvider,
  ModelOption,
  ThinkingLevel,
  WebModelOption,
  WebSessionStatus,
} from '../../shared/types';
import { GeminiSparkleIcon } from './GeminiLogo';
import { ModelSelector } from './ModelSelector';

export type ActiveDrawer = 'chat' | 'history' | 'workflows' | 'schedules' | 'settings';

interface HeaderProps {
  authProvider: AuthProvider;
  webSession: WebSessionStatus;
  webModel: string;
  webModels: WebModelOption[];
  mode: AgentMode;
  onModeChange: (mode: AgentMode) => void;
  model: string;
  models: ModelOption[];
  thinkingLevel: ThinkingLevel;
  onModelChange: (modelId: string) => void;
  onSelectWebModel: (modelName: string) => void;
  onRefreshWebModels: () => void;
  onSelectThinkingLevel: (level: ThinkingLevel) => void;
  onSwitchProvider: (provider: AuthProvider) => void;
  activeDrawer: ActiveDrawer;
  onSelectDrawer: (drawer: ActiveDrawer) => void;
  onNewChat: () => void;
  isDetached?: boolean;
  onToggleDetach?: () => void;
  onDetachToPopup?: () => void;
  onAttachToSidePanel?: () => void;
  onMinimizeToQuickCard?: () => void;
}

export function Header({
  authProvider,
  webSession,
  webModel,
  webModels,
  mode,
  onModeChange,
  model,
  models,
  thinkingLevel,
  onModelChange,
  onSelectWebModel,
  onRefreshWebModels,
  onSelectThinkingLevel,
  onSwitchProvider,
  activeDrawer,
  onSelectDrawer,
  onNewChat,
  isDetached = false,
  onToggleDetach,
  onDetachToPopup,
  onAttachToSidePanel,
  onMinimizeToQuickCard,
}: HeaderProps) {
  return (
    <header className="h-12 shrink-0 px-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-1">
      <div className="flex items-center gap-1 min-w-0 flex-1">
        <button
          type="button"
          onClick={() => onSelectDrawer('chat')}
          title="Back to chat"
          className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
        >
          <GeminiSparkleIcon className="w-5 h-5" />
        </button>

        <ModelSelector
          authProvider={authProvider}
          webSession={webSession}
          webModel={webModel}
          webModels={webModels}
          apiModel={model}
          apiModels={models}
          thinkingLevel={thinkingLevel}
          onSelectWebModel={onSelectWebModel}
          onRefreshWebModels={onRefreshWebModels}
          onSelectApiModel={onModelChange}
          onSelectThinkingLevel={onSelectThinkingLevel}
          onSwitchProvider={onSwitchProvider}
          onOpenSettings={() => onSelectDrawer('settings')}
        />

        <div
          className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700 shrink-0"
          role="group"
          aria-label="Assistant mode"
        >
          <button
            type="button"
            onClick={() => onModeChange('ask')}
            className={`px-1.5 py-0.5 text-[11px] font-semibold rounded-md transition cursor-pointer ${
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
            className={`px-1.5 py-0.5 text-[11px] font-semibold rounded-md transition cursor-pointer ${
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
          className="p-1 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onSelectDrawer(activeDrawer === 'history' ? 'chat' : 'history')}
          title="Chat History"
          aria-label="Chat History"
          className={`p-1 rounded-lg transition cursor-pointer ${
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
          className={`p-1 rounded-lg transition cursor-pointer ${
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
          className={`p-1 rounded-lg transition cursor-pointer ${
            activeDrawer === 'schedules'
              ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400'
              : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Clock className="w-4 h-4" />
        </button>

        {onMinimizeToQuickCard && (
          <button
            type="button"
            data-testid="minimize-quick-card-btn"
            onClick={onMinimizeToQuickCard}
            title="Move to Floating On-Page Box"
            aria-label="Move to Floating On-Page Box"
            className="p-1 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
          >
            <Minimize2 className="w-4 h-4" />
          </button>
        )}

        {(onAttachToSidePanel || onDetachToPopup) ? (
          <>
            {onAttachToSidePanel && (
              <button
                type="button"
                data-testid="attach-panel-btn"
                onClick={onAttachToSidePanel}
                title="Attach to Side Panel"
                aria-label="Attach to Side Panel"
                className="p-1 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                <PanelRight className="w-4 h-4" />
              </button>
            )}
            {onDetachToPopup && (
              <button
                type="button"
                data-testid="detach-panel-btn"
                onClick={onDetachToPopup}
                title="Detach to Popup Window"
                aria-label="Detach to Popup Window"
                className="p-1 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
              >
                <PictureInPicture2 className="w-4 h-4" />
              </button>
            )}
          </>
        ) : (
          onToggleDetach && (
            <button
              type="button"
              data-testid={isDetached ? 'attach-panel-btn' : 'detach-panel-btn'}
              onClick={onToggleDetach}
              title={isDetached ? 'Attach to Side Panel' : 'Detach to Popup Window'}
              aria-label={isDetached ? 'Attach to Side Panel' : 'Detach to Popup Window'}
              className="p-1 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
            >
              {isDetached ? (
                <PanelRight className="w-4 h-4" />
              ) : (
                <PictureInPicture2 className="w-4 h-4" />
              )}
            </button>
          )
        )}

        <button
          type="button"
          onClick={() => onSelectDrawer(activeDrawer === 'settings' ? 'chat' : 'settings')}
          title="Settings"
          aria-label="Settings"
          className={`p-1 rounded-lg transition cursor-pointer ${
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
