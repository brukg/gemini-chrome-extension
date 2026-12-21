import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Cpu, Globe, KeyRound, RefreshCw } from 'lucide-react';
import type {
  AuthProvider,
  ModelOption,
  ThinkingLevel,
  WebModelOption,
  WebSessionStatus,
} from '../../shared/types';

interface ModelSelectorProps {
  authProvider: AuthProvider;
  webSession: WebSessionStatus;
  webModel: string;
  webModels: WebModelOption[];
  apiModel: string;
  apiModels: ModelOption[];
  thinkingLevel: ThinkingLevel;
  onSelectWebModel: (modelName: string) => void;
  onRefreshWebModels: () => void;
  onSelectApiModel: (modelId: string) => void;
  onSelectThinkingLevel: (level: ThinkingLevel) => void;
  onSwitchProvider: (provider: AuthProvider) => void;
  onOpenSettings: () => void;
}

export function ModelSelector({
  authProvider,
  webSession,
  webModel,
  webModels,
  apiModel,
  apiModels,
  thinkingLevel,
  onSelectWebModel,
  onRefreshWebModels,
  onSelectApiModel,
  onSelectThinkingLevel,
  onSwitchProvider,
  onOpenSettings,
}: ModelSelectorProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const dotColor =
    authProvider === 'builtin'
      ? 'bg-indigo-500'
      : authProvider === 'api'
      ? 'bg-blue-500'
      : webSession.state === 'connected'
      ? 'bg-emerald-500'
      : webSession.state === 'connecting'
      ? 'bg-blue-500 animate-pulse'
      : webSession.state === 'needs_signin' || webSession.state === 'error'
      ? 'bg-amber-500'
      : 'bg-slate-400';

  const currentLabel =
    authProvider === 'builtin'
      ? 'Gemini Nano'
      : authProvider === 'api'
      ? apiModels.find((m) => m.id === apiModel)?.name || apiModel
      : webModel || webSession.currentModel || 'Fast';

  return (
    <div ref={containerRef} className="relative min-w-0 max-w-[142px] shrink">
      <button
        type="button"
        data-testid="model-switcher-btn"
        onClick={() => setOpen((v) => !v)}
        title="Switch Gemini model or connection provider"
        className="w-full max-w-full inline-flex items-center gap-1 px-1.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-800 dark:text-slate-100 transition cursor-pointer"
      >
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
        <span className="truncate">{currentLabel}</span>
        <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div
          data-testid="model-switcher-popover"
          className="absolute left-0 top-9 z-40 w-72 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden text-xs"
        >
          <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
              {authProvider === 'web'
                ? 'Gemini Web Models'
                : authProvider === 'api'
                ? 'Gemini API Models'
                : 'Built-in Local AI'}
            </span>
            {authProvider === 'web' && (
              <button
                type="button"
                data-testid="refresh-web-models-btn"
                onClick={onRefreshWebModels}
                title="Sync models from gemini.google.com"
                className="inline-flex items-center gap-1 text-[10px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> Sync
              </button>
            )}
          </div>

          <div className="p-1.5 max-h-60 overflow-y-auto space-y-0.5">
            {authProvider === 'web' &&
              webModels.map((m) => {
                const isSelected = m.name.toLowerCase() === currentLabel.toLowerCase();
                return (
                  <button
                    key={m.id}
                    type="button"
                    data-testid={`web-model-opt-${m.id}`}
                    onClick={() => {
                      onSelectWebModel(m.name);
                      setOpen(false);
                    }}
                    className={`w-full text-left px-2.5 py-2 rounded-lg flex items-start justify-between gap-2 transition cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold">{m.name}</div>
                      {m.description && (
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {m.description}
                        </div>
                      )}
                    </div>
                    {isSelected && <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
                  </button>
                );
              })}

            {authProvider === 'api' && (
              <>
                {apiModels.map((m) => {
                  const isSelected = m.id === apiModel;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        onSelectApiModel(m.id);
                        setOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-1.5 rounded-lg flex items-start justify-between gap-2 transition cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold truncate">{m.name}</span>
                          {m.badge && (
                            <span className="text-[9px] px-1 py-0.2 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300">
                              {m.badge}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {m.description}
                        </div>
                      </div>
                      {isSelected && <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
                    </button>
                  );
                })}
                <div className="pt-1.5 mt-1 border-t border-slate-200 dark:border-slate-800 px-1.5 pb-1">
                  <div className="text-[10px] font-semibold text-slate-400 mb-1">
                    Thinking Level
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {(['off', 'low', 'medium', 'high'] as ThinkingLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => onSelectThinkingLevel(lvl)}
                        className={`py-1 rounded text-[10px] font-semibold capitalize cursor-pointer ${
                          thinkingLevel === lvl
                            ? 'bg-blue-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {authProvider === 'builtin' && (
              <div className="p-2 text-[11px] text-slate-600 dark:text-slate-300">
                Using Chrome&apos;s built-in on-device <strong>Gemini Nano</strong> Prompt API.
              </div>
            )}
          </div>

          <div className="px-2 py-2 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-800">
            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() => {
                  onSwitchProvider('web');
                  setOpen(false);
                }}
                className={`py-1 px-1.5 rounded-md text-[10px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ${
                  authProvider === 'web'
                    ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-300 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Globe className="w-3 h-3" /> Web
              </button>
              <button
                type="button"
                onClick={() => {
                  onSwitchProvider('builtin');
                  setOpen(false);
                }}
                className={`py-1 px-1.5 rounded-md text-[10px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ${
                  authProvider === 'builtin'
                    ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Cpu className="w-3 h-3" /> Nano
              </button>
              <button
                type="button"
                onClick={() => {
                  onSwitchProvider('api');
                  setOpen(false);
                  onOpenSettings();
                }}
                className={`py-1 px-1.5 rounded-md text-[10px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer ${
                  authProvider === 'api'
                    ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-300 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <KeyRound className="w-3 h-3" /> API Key
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
