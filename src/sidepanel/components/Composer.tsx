import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Circle,
  FileCode2,
  Mic,
  MicOff,
  Plus,
  Shield,
  Square,
  Terminal,
  TextSelect,
  X,
  Youtube,
} from 'lucide-react';
import {
  ACCEPTED_FILE_EXTENSIONS,
  formatBytes,
  isBinaryGeminiMime,
  isTextFile,
} from '../../shared/attachments';
import { createId } from '../../shared/messaging';
import type {
  ActiveRunInfo,
  Attachment,
  AuthProvider,
  PermissionMode,
  RecordedStep,
  TabInfo,
  WebToolMode,
  WorkflowShortcut,
} from '../../shared/types';
import { PlusMenu } from './PlusMenu';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
  message?: string;
}

interface SpeechRecognitionInstanceLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event?: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

const TOOL_BADGE_LABELS: Record<WebToolMode, string> = {
  deep_research: 'Deep Research',
  canvas: 'Canvas',
  create_image: 'Create Image',
  guided_learning: 'Guided Learning',
};

interface ComposerProps {
  authProvider: AuthProvider;
  activeTab: TabInfo | null;
  text: string;
  onTextChange: (val: string) => void;
  attachments: Attachment[];
  onAddAttachment: (att: Attachment) => void;
  onRemoveAttachment: (id: string) => void;
  attachedTabIds: number[];
  openTabs: TabInfo[];
  onAttachTab: (tabId: number) => void;
  onRemoveAttachedTab: (tabId: number) => void;
  activeTools: WebToolMode[];
  onToggleToolMode: (mode: WebToolMode) => void;
  permissionMode: PermissionMode;
  onPermissionModeChange: (mode: PermissionMode) => void;
  shortcuts: WorkflowShortcut[];
  activeRun: ActiveRunInfo | null;
  recording: { active: boolean; steps: RecordedStep[] };
  onStartRecording: () => void;
  onStopRecording: () => void;
  onOpenDrivePicker: () => void;
  onAttachCurrentPage: () => void;
  onAttachSelection: () => void;
  onCaptureScreenshot: () => void;
  onCaptureAnnotatedScreenshot: () => void;
  onStartRegionSnip: () => void;
  onAttachConsoleLogs: () => void;
  onAttachYouTubeTranscript: () => void;
  onSend: () => void;
  onAbort: () => void;
}

export function Composer({
  authProvider,
  activeTab,
  text,
  onTextChange,
  attachments,
  onAddAttachment,
  onRemoveAttachment,
  attachedTabIds,
  openTabs,
  onAttachTab,
  onRemoveAttachedTab,
  activeTools,
  onToggleToolMode,
  permissionMode,
  onPermissionModeChange,
  shortcuts,
  activeRun,
  recording,
  onStartRecording,
  onStopRecording,
  onOpenDrivePicker,
  onAttachCurrentPage,
  onAttachSelection,
  onCaptureScreenshot,
  onCaptureAnnotatedScreenshot,
  onStartRegionSnip,
  onAttachConsoleLogs,
  onAttachYouTubeTranscript,
  onSend,
  onAbort,
}: ComposerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const plusContainerRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const voiceErrorShownRef = useRef(false);

  const [slashIndex, setSlashIndex] = useState(0);
  const [plusOpen, setPlusOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [composerNotice, setComposerNotice] = useState<{
    text: string;
    needsMicPermission?: boolean;
  } | null>(null);

  const SpeechRecCtor =
    typeof window !== 'undefined'
      ? ((window as unknown as Record<string, unknown>).SpeechRecognition ||
          (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as
          | (new () => SpeechRecognitionInstanceLike)
          | undefined
      : undefined;

  useEffect(() => {
    if (!plusOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (plusContainerRef.current && !plusContainerRef.current.contains(e.target as Node)) {
        setPlusOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [plusOpen]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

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

  const handleSelectedFile = (file: File) => {
    if (file.type.startsWith('image/') || isBinaryGeminiMime(file.type)) {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const commaIdx = dataUrl.indexOf(',');
        if (commaIdx === -1) return;
        const isImg = file.type.startsWith('image/');
        onAddAttachment({
          id: createId('file'),
          kind: isImg ? 'image' : 'file',
          name: file.name || 'file',
          mimeType: file.type || 'application/octet-stream',
          data: dataUrl.slice(commaIdx + 1),
          previewDataUrl: isImg ? dataUrl : undefined,
          sizeBytes: file.size,
          meta: formatBytes(file.size),
        });
      };
      reader.readAsDataURL(file);
      return;
    }

    if (isTextFile(file.name, file.type) || file.size <= 512_000) {
      const reader = new FileReader();
      reader.onload = () => {
        const content = String(reader.result || '');
        onAddAttachment({
          id: createId('txt'),
          kind: 'file',
          name: file.name || 'document.txt',
          mimeType: file.type || 'text/plain',
          textContent: content,
          sizeBytes: file.size,
          meta: formatBytes(file.size) || `${content.length} chars`,
        });
      };
      reader.readAsText(file);
      return;
    }

    setComposerNotice({
      text: `File "${file.name}" is too large or unsupported (max 512 KB for text files).`,
    });
  };

  const handlePasteFromClipboard = async () => {
    try {
      if (navigator.clipboard?.read) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            handleSelectedFile(new File([blob], 'clipboard-image.png', { type: imgType }));
            return;
          }
        }
      }
      if (navigator.clipboard?.readText) {
        const clipText = (await navigator.clipboard.readText()).trim();
        if (clipText) {
          onTextChange(text ? `${text}\n${clipText}` : clipText);
          textareaRef.current?.focus();
          return;
        }
      }
      setComposerNotice({ text: 'Clipboard is empty.' });
    } catch {
      setComposerNotice({ text: 'Clipboard access blocked - press Ctrl+V inside the box.' });
      textareaRef.current?.focus();
    }
  };

  const openMicPermissionPage = () => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
      const url = chrome.runtime.getURL('options.html?requestMic=1');
      if (chrome.tabs?.create) {
        void chrome.tabs.create({ url, active: true }).catch(() => {});
        return;
      }
      window.open(url, '_blank', 'noopener');
    }
  };

  const toggleVoiceInput = () => {
    if (!SpeechRecCtor) {
      setComposerNotice({ text: 'Voice dictation is not supported in this browser.' });
      return;
    }
    if (listening) {
      voiceErrorShownRef.current = false;
      recognitionRef.current?.stop();
      setListening(false);
      setComposerNotice(null);
      return;
    }
    try {
      const rec = new SpeechRecCtor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = navigator.language || 'en-US';
      const baseText = text.trim();
      voiceErrorShownRef.current = false;

      rec.onresult = (event) => {
        let finalSeg = '';
        let interimSeg = '';
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          const t = result?.[0]?.transcript?.trim() || '';
          if (!t) continue;
          if (result.isFinal) {
            finalSeg += (finalSeg ? ' ' : '') + t;
          } else {
            interimSeg += (interimSeg ? ' ' : '') + t;
          }
        }
        const combined = [finalSeg, interimSeg].filter(Boolean).join(' ').trim();
        if (combined) {
          onTextChange(baseText ? `${baseText} ${combined}` : combined);
        }
      };
      rec.onerror = (ev) => {
        voiceErrorShownRef.current = true;
        setListening(false);
        const code = ev?.error || '';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setComposerNotice({
            text: 'Microphone permission is required. Opening permission tab...',
            needsMicPermission: true,
          });
          openMicPermissionPage();
          return;
        }
        const errMessages: Record<string, string> = {
          'no-speech': 'No speech detected. Try speaking closer to the microphone.',
          'audio-capture': 'No microphone found on this device.',
          network: 'Voice recognition network error.',
          aborted: 'Voice dictation stopped.',
        };
        setComposerNotice({
          text: errMessages[code] || `Voice dictation error${code ? ` (${code})` : ''}.`,
        });
      };
      rec.onend = () => {
        setListening(false);
        if (!voiceErrorShownRef.current) {
          setComposerNotice(null);
        }
      };

      recognitionRef.current = rec;
      rec.start();
      setListening(true);
      setComposerNotice({ text: 'Listening... speak now (click Mic again to stop).' });
    } catch {
      setListening(false);
      setComposerNotice({ text: 'Could not start voice dictation.' });
    }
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

  const renderAttachmentIcon = (att: Attachment) => {
    if (att.kind === 'youtube') return <Youtube className="w-3.5 h-3.5 text-red-500 shrink-0" />;
    if (att.kind === 'console') return <Terminal className="w-3.5 h-3.5 text-rose-500 shrink-0" />;
    if (att.kind === 'selection') return <TextSelect className="w-3.5 h-3.5 text-indigo-500 shrink-0" />;
    return <FileCode2 className="w-3.5 h-3.5 text-blue-500 shrink-0" />;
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

      {composerNotice && (
        <div
          data-testid="voice-notice"
          className="mb-2 px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2"
        >
          <span className="truncate">{composerNotice.text}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            {composerNotice.needsMicPermission && (
              <button
                type="button"
                data-testid="grant-mic-access-btn"
                onClick={openMicPermissionPage}
                className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer"
              >
                Grant Mic Access
              </button>
            )}
            <button
              type="button"
              aria-label="Dismiss composer notice"
              onClick={() => setComposerNotice(null)}
              className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}

      {(attachments.length > 0 || attachedTabIds.length > 0 || activeTools.length > 0) && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {activeTools.map((toolMode) => (
            <span
              key={toolMode}
              data-testid={`active-tool-chip-${toolMode}`}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-950/80 border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-200 text-[10.5px] font-semibold"
            >
              {TOOL_BADGE_LABELS[toolMode]}
              <button
                type="button"
                onClick={() => onToggleToolMode(toolMode)}
                aria-label={`Disable ${TOOL_BADGE_LABELS[toolMode]}`}
                className="hover:text-red-500 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}

          {attachments.map((att) => (
            <div
              key={att.id}
              className="relative group inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]"
            >
              {att.previewDataUrl ? (
                <img src={att.previewDataUrl} alt="" className="w-5 h-5 rounded object-cover" />
              ) : (
                renderAttachmentIcon(att)
              )}
              <span className="max-w-[125px] truncate">{att.name}</span>
              {att.meta && (
                <span className="text-[9.5px] text-slate-400 shrink-0">{att.meta}</span>
              )}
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
          Array.from(e.dataTransfer.files).forEach(handleSelectedFile);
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
                if (file) handleSelectedFile(file);
              }
            }
          }}
          placeholder="Ask Gemini, type / for shortcuts, @ for tabs..."
          className="w-full px-3 pt-2.5 pb-1 text-xs sm:text-sm bg-transparent resize-none focus:outline-none text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
        />

        <div className="px-2 pb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <input
              ref={fileInputRef}
              data-testid="file-upload-input"
              type="file"
              accept={ACCEPTED_FILE_EXTENSIONS.join(',')}
              multiple
              className="hidden"
              onChange={(e) => {
                Array.from(e.target.files ?? []).forEach(handleSelectedFile);
                e.target.value = '';
              }}
            />

            <div ref={plusContainerRef} className="relative">
              <button
                type="button"
                data-testid="plus-menu-btn"
                onClick={() => setPlusOpen((v) => !v)}
                title="Add files, browser context, or Gemini tools"
                aria-label="Add files, context, or tools"
                className={`w-7 h-7 rounded-full inline-flex items-center justify-center border transition cursor-pointer ${
                  plusOpen
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                <Plus className={`w-4 h-4 transition-transform ${plusOpen ? 'rotate-45' : ''}`} />
              </button>

              {plusOpen && (
                <PlusMenu
                  authProvider={authProvider}
                  activeTab={activeTab}
                  activeTools={activeTools}
                  onClose={() => setPlusOpen(false)}
                  onUploadFiles={() => fileInputRef.current?.click()}
                  onPasteClipboard={() => void handlePasteFromClipboard()}
                  onOpenDrivePicker={onOpenDrivePicker}
                  onAttachCurrentPage={onAttachCurrentPage}
                  onAttachSelection={onAttachSelection}
                  onCaptureScreenshot={onCaptureScreenshot}
                  onCaptureAnnotatedScreenshot={onCaptureAnnotatedScreenshot}
                  onStartRegionSnip={onStartRegionSnip}
                  onAttachConsoleLogs={onAttachConsoleLogs}
                  onAttachYouTubeTranscript={onAttachYouTubeTranscript}
                  onInsertTabMention={() => {
                    onTextChange(text ? `${text} @` : '@');
                    textareaRef.current?.focus();
                  }}
                  onToggleToolMode={onToggleToolMode}
                />
              )}
            </div>

            <button
              type="button"
              data-testid="record-btn"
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

            <div className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400 pl-0.5">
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

          <div className="flex items-center gap-1">
            {!activeRun && (
              <button
                type="button"
                data-testid="mic-btn"
                onClick={toggleVoiceInput}
                title={listening ? 'Stop voice dictation' : 'Voice input'}
                aria-label={listening ? 'Stop voice dictation' : 'Voice input'}
                className={`p-1.5 rounded-lg transition cursor-pointer ${
                  listening
                    ? 'bg-red-100 dark:bg-red-950 text-red-600 animate-pulse'
                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                }`}
              >
                {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
              </button>
            )}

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
    </div>
  );
}
