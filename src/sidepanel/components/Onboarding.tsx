import React, { useState } from 'react';
import { Eye, EyeOff, ExternalLink, KeyRound, Loader2, ShieldCheck, Sparkles, Terminal } from 'lucide-react';
import { DEFAULT_BASE_URL } from '../../shared/models';
import type { ConnectionResultState } from '../hooks/useAgentPort';
import { GeminiBadgeLogo } from './GeminiLogo';

interface OnboardingProps {
  initialBaseUrl: string;
  connectionState: ConnectionResultState;
  onVerifyAndConnect: (apiKey: string, baseUrl: string) => void;
}

export function Onboarding({ initialBaseUrl, connectionState, onVerifyAndConnect }: OnboardingProps) {
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [baseUrl, setBaseUrl] = useState(initialBaseUrl || DEFAULT_BASE_URL);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim()) return;
    onVerifyAndConnect(apiKey.trim(), baseUrl.trim() || DEFAULT_BASE_URL);
  };

  return (
    <div className="h-full flex flex-col justify-between p-5 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-y-auto">
      <div className="max-w-sm mx-auto w-full pt-4">
        <div className="flex flex-col items-center text-center mb-6">
          <GeminiBadgeLogo className="w-12 h-12 mb-3" />
          <h1 className="text-xl font-bold tracking-tight">Gemini in Chrome</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Use Google Gemini right inside any tab with live page reading, autonomous actions, and safety controls.
          </p>
        </div>

        <div className="space-y-2.5 mb-6">
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
            <div>
              <div className="text-xs font-semibold">Ask & Summarize Any Tab</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Inspect text, screenshots, snippets, and multiple open tabs together.
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <Terminal className="w-4 h-4 text-indigo-600 dark:text-indigo-400 mt-0.5 shrink-0" />
            <div>
              <div className="text-xs font-semibold">Autonomous Browser Agent</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Click, type, fill forms, navigate, and record reusable /shortcuts.
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
            <div>
              <div className="text-xs font-semibold">You Stay in Control</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Approve actions step-by-step, lock sensitive sites, and stop anytime.
              </div>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="onboarding-api-key" className="text-xs font-semibold flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                Gemini API Key
              </label>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5"
              >
                Get free key <ExternalLink className="w-2.5 h-2.5" />
              </a>
            </div>
            <div className="relative">
              <input
                id="onboarding-api-key"
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="AIza..."
                autoComplete="off"
                className="w-full px-3 py-2 pr-9 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? 'Hide API key' : 'Show API key'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 underline"
            >
              {showAdvanced ? 'Hide advanced endpoint' : 'Advanced: Custom Base URL'}
            </button>
            {showAdvanced && (
              <div className="mt-2">
                <label htmlFor="onboarding-base-url" className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  API Base URL
                </label>
                <input
                  id="onboarding-base-url"
                  type="url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder={DEFAULT_BASE_URL}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            )}
          </div>

          {connectionState.error && (
            <div className="text-[11px] text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-lg px-2.5 py-2">
              {connectionState.error}
            </div>
          )}

          <button
            type="submit"
            disabled={!apiKey.trim() || connectionState.pending}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold text-white gemini-gradient hover:opacity-95 disabled:opacity-50 transition flex items-center justify-center gap-2 cursor-pointer"
          >
            {connectionState.pending ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Connecting...
              </>
            ) : (
              'Verify & Connect'
            )}
          </button>
        </form>
      </div>

      <p className="text-[10px] text-center text-slate-400 dark:text-slate-500 mt-4">
        Stored locally in Chrome extension storage. Never shared with third parties.
      </p>
    </div>
  );
}
