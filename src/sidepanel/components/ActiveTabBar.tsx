import { useEffect, useRef, useState } from 'react';
import { Camera, Crop, FileText, FolderKanban, Globe, Layers, Lock, Youtube } from 'lucide-react';
import { extractHostname } from '../../shared/safety';
import type { TabInfo } from '../../shared/types';
import { isYouTubeWatchUrl } from '../../shared/youtube';

interface ActiveTabBarProps {
  activeTab: TabInfo | null;
  openTabs: TabInfo[];
  autoAttachPageContext: boolean;
  onTogglePageContext: () => void;
  attachedTabIds: number[];
  onToggleAttachTab: (tabId: number) => void;
  onCaptureScreenshot: () => void;
  onStartRegionSnip: () => void;
  onAttachYouTubeTranscript: () => void;
  onGroupAttachedTabs: (tabIds: number[]) => void;
}

export function ActiveTabBar({
  activeTab,
  openTabs,
  autoAttachPageContext,
  onTogglePageContext,
  attachedTabIds,
  onToggleAttachTab,
  onCaptureScreenshot,
  onStartRegionSnip,
  onAttachYouTubeTranscript,
  onGroupAttachedTabs,
}: ActiveTabBarProps) {
  const [tabsOpen, setTabsOpen] = useState(false);
  const tabsContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!tabsOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (tabsContainerRef.current && !tabsContainerRef.current.contains(e.target as Node)) {
        setTabsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTabsOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [tabsOpen]);

  const host = extractHostname(activeTab?.url);
  const otherTabs = openTabs.filter((t) => t.id !== activeTab?.id);
  const isYouTube = isYouTubeWatchUrl(activeTab?.url);

  return (
    <div
      ref={tabsContainerRef}
      className="relative shrink-0 px-2.5 py-1.5 bg-slate-50/90 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
    >
      <div className="flex items-center gap-1.5 min-w-0">
        {activeTab?.favIconUrl ? (
          <img src={activeTab.favIconUrl} alt="" className="w-3.5 h-3.5 rounded-xs shrink-0" />
        ) : (
          <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        )}
        <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200 truncate">
          {activeTab?.title || 'No active webpage'}
        </span>
        {activeTab?.restricted ? (
          <span
            title="Chrome internal pages cannot be scripted by extensions"
            className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 shrink-0"
          >
            <Lock className="w-2.5 h-2.5" /> Restricted
          </span>
        ) : host ? (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400 shrink-0 hidden sm:inline">
            {host}
          </span>
        ) : null}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          data-testid="tabbar-page-btn"
          onClick={onTogglePageContext}
          title={autoAttachPageContext ? 'Page text auto-attached' : 'Page text not auto-attached'}
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium border transition cursor-pointer ${
            autoAttachPageContext
              ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300'
              : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
          }`}
        >
          <FileText className="w-3 h-3" />
          Page
        </button>

        {isYouTube && (
          <button
            type="button"
            onClick={onAttachYouTubeTranscript}
            title="Attach YouTube video transcript"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 hover:bg-red-100 cursor-pointer"
          >
            <Youtube className="w-3 h-3" />
            Transcript
          </button>
        )}

        <button
          type="button"
          data-testid="tabbar-screenshot-btn"
          onClick={onCaptureScreenshot}
          disabled={!activeTab || activeTab.restricted}
          title="Capture screenshot of active tab"
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
        >
          <Camera className="w-3 h-3" />
        </button>

        <button
          type="button"
          data-testid="tabbar-snip-btn"
          onClick={onStartRegionSnip}
          disabled={!activeTab || activeTab.restricted}
          title="Snip a region on the page"
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
        >
          <Crop className="w-3 h-3" />
        </button>

        <button
          type="button"
          data-testid="tabbar-tabs-btn"
          onClick={() => setTabsOpen((v) => !v)}
          title="Attach other open tabs or group into Gemini tab group"
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-medium border transition cursor-pointer ${
            attachedTabIds.length > 0
              ? 'bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300'
              : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
          }`}
        >
          <Layers className="w-3 h-3" />
          {attachedTabIds.length > 0 ? `+${attachedTabIds.length}` : 'Tabs'}
        </button>
      </div>

      {tabsOpen && (
        <div
          data-testid="tabbar-tabs-popover"
          className="absolute right-2 top-9 z-30 w-72 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl p-2.5 space-y-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Attach Open Tabs ({otherTabs.length})
            </span>
            <button
              type="button"
              data-testid="tabbar-group-btn"
              onClick={() => {
                const groupIds = [
                  ...(activeTab && !activeTab.restricted ? [activeTab.id] : []),
                  ...attachedTabIds,
                ];
                if (groupIds.length > 0) {
                  onGroupAttachedTabs(Array.from(new Set(groupIds)));
                }
                setTabsOpen(false);
              }}
              className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/70 text-blue-600 dark:text-blue-300 hover:bg-blue-100 cursor-pointer"
            >
              <FolderKanban className="w-3 h-3" />
              Group in Gemini
            </button>
          </div>

          {otherTabs.length === 0 ? (
            <p className="text-[11px] text-slate-400 py-2 text-center">No other tabs in this window.</p>
          ) : (
            <div className="max-h-48 overflow-y-auto space-y-1">
              {otherTabs.map((tab) => {
                const checked = attachedTabIds.includes(tab.id);
                return (
                  <label
                    key={tab.id}
                    className="flex items-center gap-2 p-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggleAttachTab(tab.id)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span className="text-[11px] text-slate-700 dark:text-slate-200 truncate flex-1">
                      {tab.title}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
