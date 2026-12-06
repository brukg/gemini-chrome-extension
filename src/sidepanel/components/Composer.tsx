import React, { useRef, useState } from 'react';
import { ArrowUp, Circle, Paperclip, Shield, Square, X } from 'lucide-react';
import { createId } from '../../shared/messaging';
import type {
  ActiveRunInfo,
  Attachment,
  PermissionMode,
  RecordedStep,
  TabInfo,
  WorkflowShortcut,
} from '../../shared/types';

interface ComposerProps {
  text: string;
  onTextChange: (val: string) => void;
  attachments: Attachment[];
  onAddAttachment: (att: Attachment) => void;
  onRemoveAttachment: (id: string) => void;
  attachedTabIds: number[];
  openTabs: TabInfo[];
  onAttachTab: (tabId: number) => void;
  onRemoveAttachedTab: (tabId: number) => void;
  permissionMode: PermissionMode;
  onPermissionModeChange: (mode: PermissionMode) => void;
  shortcuts: WorkflowShortcut[];
  activeRun: ActiveRunInfo | null;
  recording: { active: boolean; steps: RecordedStep[] };
  onStartRecording: () => void;
  onStopRecording: () => void;
  onSend: () => void;
  onAbort: () => void;
}

export function Composer({
  text,
  onTextChange,
  attachments,
  onAddAttachment,
  onRemoveAttachment,
  attachedTabIds,
  openTabs,
  onAttachTab,
  onRemoveAttachedTab,
  permissionMode,
  onPermissionModeChange,
  shortcuts,
  activeRun,
  recording,
  onStartRecording,
  onStopRecording,
  onSend,
  onAbort,
}: ComposerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);

  const slashMatch = /(?:^|\s)\/([a-z0-9-_]*)$/i.exec(text);
  const slashQuery = slashMatch ? slashMatch[1].toLowerCase() : null;
  const matchingShortcuts =
    slashQuery !== null
      ? shortcuts
          .filter(
            (s) =>
              s.command.toLowerCase().includes(slashQuery) ||
              s.title.toLowerCase().includes(slashQuery)
          )
          .slice(0, 6)
      : [];

  const atMatch = /(?:^|\s)@([^\s]*)$/.exec(text);
  const atQuery = atMatch ? atMatch[1].toLowerCase() : null;
  const matchingTabs =
    atQuery !== null
      ? openTabs
          .filter(
            (t) =>
              t.title.toLowerCase().includes(atQuery) || t.url.toLowerCase().includes(atQuery)
          )
          .slice(0, 5)
      : [];

  const readImageFile = (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx === -1) return;
      onAddAttachment({
        id: createId('img'),
        kind: 'image',
        name: file.name || 'image.png',
        mimeType: file.type,
        data: dataUrl.slice(commaIdx + 1),
        previewDataUrl: dataUrl,
      });
    };
    reader.readAsDataURL(file);
  };

  const applyShortcut = (shortcut: WorkflowShortcut) => {
    const next = text.replace(/(?:^|\s)\/[a-z0-9-_]*$/i, (m) =>
      m.startsWith(' ') ? ` ${shortcut.prompt}` : shortcut.prompt
    );
    onTextChange(next);
    textareaRef.current?.focus();
  };

  const applyTabMention = (tab: TabInfo) => {
    onAttachTab(tab.id);
    const next = text.replace(/(?:^|\s)@[^\s]*$/, (m) =>
      m.startsWith(' ') ? ` [${tab.title.slice(0, 30)}] ` : `[${tab.title.slice(0, 30)}] `
    );
    onTextChange(next);
    textareaRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (matchingShortcuts.length > 0 && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey))) {
      e.preventDefault();
      applyShortcut(matchingShortcuts[slashIndex % matchingShortcuts.length]);
      return;
    }
    if (matchingTabs.length > 0 && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey))) {
      e.preventDefault();
      applyTabMention(matchingTabs[0]);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!activeRun) onSend();
    }
  };

  return (
    <div className="shrink-0 p-2.5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 relative">
      {matchingShortcuts.length > 0 && (
        <div className="absolute left-2.5 right-2.5 bottom-full mb-1.5 z-30 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl p-1 max-h-48 overflow-y-auto">
          {matchingShortcuts.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              onClick={() => applyShortcut(s)}
              onMouseEnter={() => setSlashIndex(idx)}
              className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 cursor-pointer ${
                idx === slashIndex % matchingShortcuts.length
                  ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <span className="font-semibold">/{s.command}</span>
              <span className="text-[11px] text-slate-400 truncate">{s.title}</span>
            </button>
          ))}
        </div>
      )}

      {matchingTabs.length > 0 && matchingShortcuts.length === 0 && (
        <div className="absolute left-2.5 right-2.5 bottom-full mb-1.5 z-30 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl p-1 max-h-44 overflow-y-auto">
          {matchingTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => applyTabMention(t)}
              className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 cursor-pointer"
            >
              <span className="font-medium truncate">@{t.title}</span>
              <span className="text-[10px] text-slate-400 shrink-0">Attach tab</span>
            </button>
          ))}
        </div>
      )}

      {(attachments.length > 0 || attachedTabIds.length > 0) && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="relative group inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]"
            >
              {att.previewDataUrl && (
                <img src={att.previewDataUrl} alt="" className="w-5 h-5 rounded object-cover" />
              )}
              <span className="max-w-[110px] truncate">{att.name}</span>
              <button
                type="button"
                onClick={() => onRemoveAttachment(att.id)}
                aria-label="Remove attachment"
                className="text-slate-400 hover:text-red-500 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
          {attachedTabIds.map((tid) => {
            const tab = openTabs.find((t) => t.id === tid);
            if (!tab) return null;
            return (
              <div
                key={tid}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-[11px]"
              >
                <span className="max-w-[120px] truncate">Tab: {tab.title}</span>
                <button
                  type="button"
                  onClick={() => onRemoveAttachedTab(tid)}
                  aria-label="Detach tab"
                  className="hover:text-red-500 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <div
        className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus-within:ring-2 focus-within:ring-blue-500/40 focus-within:border-blue-500 transition"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const files = Array.from(e.dataTransfer.files);
          files.forEach(readImageFile);
        }}
      >
        <textarea
          ref={textareaRef}
          rows={2}
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={(e) => {
            const items = Array.from(e.clipboardData?.items ?? []);
            for (const item of items) {
              if (item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) readImageFile(file);
              }
            }
          }}
          placeholder="Ask about this page, type / for shortcuts, @ for tabs..."
          className="w-full px-3 pt-2.5 pb-1 text-xs sm:text-sm bg-transparent resize-none focus:outline-none text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
        />

        <div className="px-2 pb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                Array.from(e.target.files ?? []).forEach(readImageFile);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Attach image"
              aria-label="Attach image"
              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Paperclip className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={recording.active ? onStopRecording : onStartRecording}
              title={recording.active ? 'Stop workflow recording' : 'Record a workflow on this tab'}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold transition cursor-pointer ${
                recording.active
                  ? 'bg-red-100 dark:bg-red-950/70 text-red-700 dark:text-red-300 animate-pulse'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
              }`}
            >
              <Circle className={`w-2.5 h-2.5 ${recording.active ? 'fill-red-500 text-red-500' : ''}`} />
              {recording.active ? `Stop (${recording.steps.length})` : 'Record'}
            </button>

            <div className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400 pl-1">
              <Shield className="w-3 h-3 text-slate-400" />
              <select
                aria-label="Action permission mode"
                value={permissionMode}
                onChange={(e) => onPermissionModeChange(e.target.value as PermissionMode)}
                className="bg-transparent font-medium focus:outline-none cursor-pointer"
              >
                <option value="ask">Ask each</option>
                <option value="auto-safe">Auto-safe</option>
                <option value="auto">Full Auto</option>
              </select>
            </div>
          </div>

          {activeRun ? (
            <button
              type="button"
              data-testid="stop-run-btn"
              onClick={onAbort}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600 hover:bg-red-700 text-white cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              Stop
            </button>
          ) : (
            <button
              type="button"
              data-testid="send-btn"
              onClick={onSend}
              disabled={!text.trim() && attachments.length === 0}
              aria-label="Send message"
              className="p-1.5 rounded-lg text-white gemini-gradient hover:opacity-95 disabled:opacity-40 transition cursor-pointer"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
