import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { createId } from '../../shared/messaging';
import { DEFAULT_BASE_URL } from '../../shared/models';
import type {
  AgentMode,
  AuthProvider,
  ExtensionSettings,
  ModelOption,
  PermissionMode,
  ThemeMode,
  ThinkingLevel,
  WebSessionStatus,
} from '../../shared/types';
import type { ConnectionResultState } from '../hooks/useAgentPort';

interface SettingsPanelProps {
  settings: ExtensionSettings;
  webSession: WebSessionStatus;
  availableModels: ModelOption[];
  connectionState: ConnectionResultState;
  onUpdateSettings: (partial: Partial<ExtensionSettings>) => void;
  onSyncModels: (apiKey?: string, baseUrl?: string) => void;
  onCheckWebSession: () => void;
  onOpenGeminiSignIn: () => void;
  isOptionsPage?: boolean;
}

export function SettingsPanel({
  settings,
  webSession,
  availableModels,
  connectionState,
  onUpdateSettings,
  onSyncModels,
  onCheckWebSession,
  onOpenGeminiSignIn,
  isOptionsPage = false,
}: SettingsPanelProps) {
  const [apiKeyDraft, setApiKeyDraft] = useState(settings.apiKey);
  const [baseUrlDraft, setBaseUrlDraft] = useState(settings.baseUrl || DEFAULT_BASE_URL);
  const [webUrlDraft, setWebUrlDraft] = useState(
    settings.geminiWebUrl || 'https://gemini.google.com/app'
  );
  const [titlePrefixDraft, setTitlePrefixDraft] = useState(
    settings.webChatTitlePrefix ?? '[Panel]'
  );
  const [showKey, setShowKey] = useState(false);
  const [customModelId, setCustomModelId] = useState('');
  const [blockedDomainDraft, setBlockedDomainDraft] = useState('');
  const [memoryDraft, setMemoryDraft] = useState('');
  const [cdpNotice, setCdpNotice] = useState('');

  useEffect(() => {
    setApiKeyDraft(settings.apiKey);
  }, [settings.apiKey]);

  useEffect(() => {
    setBaseUrlDraft(settings.baseUrl || DEFAULT_BASE_URL);
  }, [settings.baseUrl]);

  useEffect(() => {
    setWebUrlDraft(settings.geminiWebUrl || 'https://gemini.google.com/app');
  }, [settings.geminiWebUrl]);

  useEffect(() => {
    setTitlePrefixDraft(settings.webChatTitlePrefix ?? '[Panel]');
  }, [settings.webChatTitlePrefix]);

  const handleSaveApiConfig = () => {
    onUpdateSettings({
      apiKey: apiKeyDraft.trim(),
      baseUrl: baseUrlDraft.trim() || DEFAULT_BASE_URL,
    });
  };

  const handleAddCustomModel = () => {
    const id = customModelId.trim();
    if (!id) return;
    const exists = settings.customModels.some((m) => m.id === id);
    if (!exists) {
      onUpdateSettings({
        customModels: [
          ...settings.customModels,
          { id, name: id, description: 'Custom model', custom: true, supportsThinking: true },
        ],
        model: id,
      });
    }
    setCustomModelId('');
  };

  const handleAddBlockedDomain = () => {
    const clean = blockedDomainDraft
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .split('/')[0];
    if (!clean) return;
    if (!settings.blockedDomains.includes(clean)) {
      onUpdateSettings({ blockedDomains: [...settings.blockedDomains, clean] });
    }
    setBlockedDomainDraft('');
  };

  const setProvider = (authProvider: AuthProvider) => {
    onUpdateSettings({ authProvider });
  };

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-4 bg-slate-50 dark:bg-slate-950 text-xs">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Settings</h2>
        {!isOptionsPage && typeof chrome !== 'undefined' && chrome.runtime?.openOptionsPage && (
          <button
            type="button"
            onClick={() => chrome.runtime.openOptionsPage()}
            className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            Full Options <ExternalLink className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* Connection Provider */}
      <section className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
        <h3 className="font-semibold text-slate-800 dark:text-slate-100">Gemini Connection</h3>

        <div className="space-y-1.5">
          <button
            type="button"
            data-testid="provider-web-btn"
            onClick={() => setProvider('web')}
            className={`w-full text-left p-2.5 rounded-xl border transition cursor-pointer flex items-start gap-2.5 ${
              settings.authProvider === 'web'
                ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40'
                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
            }`}
          >
            <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  Signed-in Gemini Web (No API Key)
                </span>
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                  Default
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Runs directly in the background using your signed-in Chrome Gemini session - zero tabs opened, with isolated per-chat threads.
              </p>
            </div>
          </button>

          <button
            type="button"
            data-testid="provider-builtin-btn"
            onClick={() => setProvider('builtin')}
            className={`w-full text-left p-2.5 rounded-xl border transition cursor-pointer flex items-start gap-2.5 ${
              settings.authProvider === 'builtin'
                ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40'
                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
            }`}
          >
            <Cpu className="w-4 h-4 text-indigo-600 dark:text-indigo-400 mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                Chrome Built-in AI (Gemini Nano)
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Runs locally on-device in Chrome via the Prompt API (no key or network needed).
              </p>
            </div>
          </button>

          <button
            type="button"
            data-testid="provider-api-btn"
            onClick={() => setProvider('api')}
            className={`w-full text-left p-2.5 rounded-xl border transition cursor-pointer flex items-start gap-2.5 ${
              settings.authProvider === 'api'
                ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40'
                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
            }`}
          >
            <KeyRound className="w-4 h-4 text-slate-600 dark:text-slate-400 mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                Gemini API Key (Optional)
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Direct REST streaming with native Thinking & function calling via AI Studio key.
              </p>
            </div>
          </button>
        </div>

        {settings.authProvider === 'web' && (
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-500">
                Session:{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {webSession.state === 'connected'
                    ? 'Connected'
                    : webSession.state === 'needs_signin'
                    ? 'Sign in required'
                    : webSession.state === 'connecting'
                    ? 'Connecting...'
                    : 'Ready on first message'}
                </strong>
              </span>
              {webSession.state === 'connected' && (
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onCheckWebSession}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> Check / Connect
              </button>
              <button
                type="button"
                onClick={onOpenGeminiSignIn}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 font-semibold cursor-pointer"
              >
                Open gemini.google.com <ExternalLink className="w-3 h-3" />
              </button>
            </div>

            <div>
              <label className="block text-[10px] text-slate-400 mb-1">Gemini Web URL</label>
              <input
                type="url"
                value={webUrlDraft}
                onChange={(e) => setWebUrlDraft(e.target.value)}
                onBlur={() =>
                  onUpdateSettings({
                    geminiWebUrl: webUrlDraft.trim() || 'https://gemini.google.com/app',
                  })
                }
                className="w-full px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]"
              />
            </div>

            <div>
              <label className="block text-[10px] text-slate-400 mb-1">
                Gemini Chat Title Prefix
              </label>
              <input
                data-testid="web-title-prefix-input"
                type="text"
                value={titlePrefixDraft}
                placeholder="[Panel] (leave blank to disable)"
                onChange={(e) => setTitlePrefixDraft(e.target.value)}
                onBlur={() =>
                  onUpdateSettings({
                    webChatTitlePrefix: titlePrefixDraft.trim(),
                  })
                }
                className="w-full px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Prefixes new Side Panel chats on gemini.google.com so they stand out from regular chats. Leave blank to disable.
              </p>
            </div>
          </div>
        )}

        {settings.authProvider === 'api' && (
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">API Key</label>
              <div className="relative">
                <input
                  data-testid="settings-api-key"
                  type={showKey ? 'text' : 'password'}
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                  onBlur={handleSaveApiConfig}
                  placeholder="AIza..."
                  className="w-full px-2.5 py-1.5 pr-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400"
                >
                  {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Base URL</label>
              <input
                data-testid="settings-base-url"
                type="url"
                value={baseUrlDraft}
                onChange={(e) => setBaseUrlDraft(e.target.value)}
                onBlur={handleSaveApiConfig}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="sync-models-btn"
                onClick={() => {
                  handleSaveApiConfig();
                  onSyncModels(apiKeyDraft.trim(), baseUrlDraft.trim() || DEFAULT_BASE_URL);
                }}
                disabled={connectionState.pending}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50 cursor-pointer"
              >
                {connectionState.pending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Verify & Sync Models
              </button>
              {connectionState.ok === true && (
                <span className="text-[11px] text-emerald-600 font-medium">Connected!</span>
              )}
              {connectionState.error && (
                <span className="text-[11px] text-red-600 truncate">{connectionState.error}</span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Default Model</label>
                <select
                  value={settings.model}
                  onChange={(e) => onUpdateSettings({ model: e.target.value })}
                  className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  {availableModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 mb-1">Thinking Level</label>
                <select
                  value={settings.thinkingLevel}
                  onChange={(e) =>
                    onUpdateSettings({ thinkingLevel: e.target.value as ThinkingLevel })
                  }
                  className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="off">Off</option>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </div>
            </div>

            <div className="flex gap-1.5">
              <input
                type="text"
                value={customModelId}
                onChange={(e) => setCustomModelId(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomModel();
                  }
                }}
                placeholder="Add custom model ID..."
                className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={handleAddCustomModel}
                className="px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Agent & Browser Safety */}
      <section className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
        <h3 className="font-semibold text-slate-800 dark:text-slate-100">Agent & Safety</h3>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Default Mode</label>
            <select
              value={settings.defaultMode}
              onChange={(e) => onUpdateSettings({ defaultMode: e.target.value as AgentMode })}
              className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value="agent">Agent</option>
              <option value="ask">Ask</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-500 mb-1">Default Permissions</label>
            <select
              value={settings.permissionMode}
              onChange={(e) =>
                onUpdateSettings({ permissionMode: e.target.value as PermissionMode })
              }
              className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              <option value="ask">Ask before actions</option>
              <option value="auto-safe">Auto-safe</option>
              <option value="auto">Full Auto</option>
            </select>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-[11px] text-slate-500">Max Agent Steps per Turn</label>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={!settings.maxSteps || settings.maxSteps <= 0}
                  onChange={(e) =>
                    onUpdateSettings({ maxSteps: e.target.checked ? 0 : 100 })
                  }
                  className="rounded border-slate-300"
                />
                Unlimited
              </label>
              <span className="font-semibold">
                {!settings.maxSteps || settings.maxSteps <= 0 ? 'Unlimited' : settings.maxSteps}
              </span>
            </div>
          </div>
          {!settings.maxSteps || settings.maxSteps <= 0 ? (
            <p className="text-[11px] text-slate-400">
              Runs until the task is complete or you click Stop.
            </p>
          ) : (
            <input
              type="range"
              min={5}
              max={500}
              step={5}
              value={Math.min(Math.max(settings.maxSteps, 5), 500)}
              onChange={(e) => onUpdateSettings({ maxSteps: Number(e.target.value) })}
              className="w-full"
            />
          )}
        </div>

        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.autoAttachPageContext}
            onChange={(e) => onUpdateSettings({ autoAttachPageContext: e.target.checked })}
            className="mt-0.5 rounded border-slate-300"
          />
          <span>
            <span className="font-medium block">Auto-attach active page text</span>
            <span className="text-[11px] text-slate-400">
              Includes visible webpage text automatically with each message.
            </span>
          </span>
        </label>

        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.floatingSelectionToolbar}
            onChange={(e) => onUpdateSettings({ floatingSelectionToolbar: e.target.checked })}
            className="mt-0.5 rounded border-slate-300"
          />
          <span>
            <span className="font-medium block">Floating Selection Toolbar on webpages</span>
            <span className="text-[11px] text-slate-400">
              Show quick Ask, Explain, Summarize, Translate &amp; Rewrite pills when highlighting text.
            </span>
          </span>
        </label>

        <label className="flex items-start gap-2 cursor-pointer">
          <input
            data-testid="setting-quick-check-buttons"
            type="checkbox"
            checked={settings.quickCheckButtons}
            onChange={(e) => onUpdateSettings({ quickCheckButtons: e.target.checked })}
            className="mt-0.5 rounded border-slate-300"
          />
          <span>
            <span className="font-medium block">
              Quick-Check Buttons on Social Posts (X, LinkedIn, Reddit, HN, GitHub)
            </span>
            <span className="text-[11px] text-slate-400">
              Adds a compact sparkle button on posts for instant Fact-check, Key takeaways, Explain, Reply &amp; Ask.
            </span>
          </span>
        </label>

        <label className="flex items-start gap-2 cursor-pointer">
          <input
            data-testid="setting-universal-quick-check"
            type="checkbox"
            checked={settings.universalQuickCheck}
            onChange={(e) => onUpdateSettings({ universalQuickCheck: e.target.checked })}
            className="mt-0.5 rounded border-slate-300"
          />
          <span>
            <span className="font-medium block">
              Universal Quick-Check Hover Pill on All Websites
            </span>
            <span className="text-[11px] text-slate-400">
              Shows a subtle hover pill on long articles and content blocks across any site.
            </span>
          </span>
        </label>

        <div>
          <label className="block text-[11px] text-slate-500 mb-1">
            Quick-Check Result Display (when Side Panel is closed)
          </label>
          <select
            data-testid="setting-quick-check-display"
            value={settings.quickCheckDisplayMode}
            onChange={(e) =>
              onUpdateSettings({
                quickCheckDisplayMode: e.target.value === 'popup' ? 'popup' : 'inline',
              })
            }
            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          >
            <option value="inline">On-page floating card (with Pop-out)</option>
            <option value="popup">Open Detached Popup Window directly</option>
          </select>
        </div>

        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.enableCdp}
            onChange={async (e) => {
              const wantEnable = e.target.checked;
              setCdpNotice('');
              if (wantEnable) {
                if (typeof chrome !== 'undefined' && chrome.permissions?.request) {
                  const granted = await chrome.permissions
                    .request({ permissions: ['debugger'] })
                    .catch(() => false);
                  if (!granted) {
                    setCdpNotice('Debugger permission was not granted.');
                    return;
                  }
                }
                onUpdateSettings({ enableCdp: true });
              } else {
                if (typeof chrome !== 'undefined' && chrome.permissions?.remove) {
                  await chrome.permissions.remove({ permissions: ['debugger'] }).catch(() => {});
                }
                onUpdateSettings({ enableCdp: false });
              }
            }}
            className="mt-0.5 rounded border-slate-300"
          />
          <span>
            <span className="font-medium block">Enhanced CDP Debugger (optional permission)</span>
            <span className="text-[11px] text-slate-400">
              Requests optional chrome.debugger permission for full AXTree, background tab screenshots, and console/network capture. Chrome displays a debugging banner while attached.
            </span>
            {cdpNotice && (
              <span className="block text-[11px] text-amber-600 dark:text-amber-400 mt-0.5">
                {cdpNotice}
              </span>
            )}
          </span>
        </label>
      </section>

      {/* Blocked Domains & Site Rules */}
      <section className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
        <h3 className="font-semibold text-slate-800 dark:text-slate-100">Site Permissions & Blocklist</h3>

        <div className="flex gap-1.5">
          <input
            type="text"
            value={blockedDomainDraft}
            onChange={(e) => setBlockedDomainDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddBlockedDomain();
              }
            }}
            placeholder="Block domain (e.g. bank.example.com)"
            className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
          <button
            type="button"
            onClick={handleAddBlockedDomain}
            className="px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 font-semibold cursor-pointer"
          >
            Block
          </button>
        </div>

        {settings.blockedDomains.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {settings.blockedDomains.map((dom) => (
              <span
                key={dom}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900"
              >
                {dom}
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      blockedDomains: settings.blockedDomains.filter((d) => d !== dom),
                    })
                  }
                  className="hover:text-red-900 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        {Object.entries(settings.sitePermissions).length > 0 && (
          <div className="space-y-1 pt-1">
            <div className="text-[11px] text-slate-500">Per-Site Overrides</div>
            {Object.entries(settings.sitePermissions).map(([host, rule]) => (
              <div
                key={host}
                className="flex items-center justify-between px-2 py-1 rounded bg-slate-50 dark:bg-slate-950"
              >
                <span className="truncate">{host}</span>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-semibold uppercase text-blue-600">{rule}</span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = { ...settings.sitePermissions };
                      delete next[host];
                      onUpdateSettings({ sitePermissions: next });
                    }}
                    className="text-slate-400 hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Persistent Memory */}
      <section className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
        <div>
          <h3 className="font-semibold text-slate-800 dark:text-slate-100">Persistent Memory</h3>
          <p className="text-[11px] text-slate-400">
            Facts Gemini always remembers across tabs and new chats.
          </p>
        </div>

        <div className="flex gap-1.5">
          <input
            type="text"
            value={memoryDraft}
            onChange={(e) => setMemoryDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                const txt = memoryDraft.trim();
                if (!txt) return;
                onUpdateSettings({
                  memories: [
                    ...settings.memories,
                    { id: createId('mem'), text: txt, createdAt: Date.now() },
                  ],
                });
                setMemoryDraft('');
              }
            }}
            placeholder="e.g. I prefer TypeScript & concise bullet answers"
            className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
          <button
            type="button"
            onClick={() => {
              const txt = memoryDraft.trim();
              if (!txt) return;
              onUpdateSettings({
                memories: [
                  ...settings.memories,
                  { id: createId('mem'), text: txt, createdAt: Date.now() },
                ],
              });
              setMemoryDraft('');
            }}
            className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer"
          >
            Add
          </button>
        </div>

        {settings.memories.length > 0 && (
          <div className="space-y-1">
            {settings.memories.map((mem) => (
              <div
                key={mem.id}
                className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-950"
              >
                <span className="text-[11px] text-slate-700 dark:text-slate-200">{mem.text}</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      memories: settings.memories.filter((m) => m.id !== mem.id),
                    })
                  }
                  className="text-slate-400 hover:text-red-500 shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Appearance & Custom Instructions */}
      <section className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5">
        <h3 className="font-semibold text-slate-800 dark:text-slate-100">Appearance & Instructions</h3>

        <div>
          <label className="block text-[11px] text-slate-500 mb-1">Theme</label>
          <select
            value={settings.theme}
            onChange={(e) => onUpdateSettings({ theme: e.target.value as ThemeMode })}
            className="w-full px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          >
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </div>

        <div>
          <label className="block text-[11px] text-slate-500 mb-1">Custom System Instructions</label>
          <textarea
            rows={3}
            value={settings.systemInstructions}
            onChange={(e) => onUpdateSettings({ systemInstructions: e.target.value })}
            placeholder="Optional instructions always added to Gemini's system prompt..."
            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
          />
        </div>
      </section>
    </div>
  );
}
