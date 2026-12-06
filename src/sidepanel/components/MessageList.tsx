import React, { useEffect, useRef, useState } from 'react';
import { BrainCircuit, Check, ChevronDown, ChevronRight, Copy, Loader2, Sparkles } from 'lucide-react';
import { renderMarkdownToSafeHtml } from '../../shared/markdown';
import type { ActiveRunInfo, AgentMode, Conversation, TabInfo, UIMessage, WorkflowShortcut } from '../../shared/types';
import { GeminiBadgeLogo } from './GeminiLogo';
import { ToolStepCard } from './ToolStepCard';

interface MessageListProps {
  conversation: Conversation | null;
  activeRun: ActiveRunInfo | null;
  activeTab: TabInfo | null;
  shortcuts: WorkflowShortcut[];
  onQuickPrompt: (prompt: string, mode?: AgentMode) => void;
}

function ThoughtSection({ thought, streaming }: { thought: string; streaming: boolean }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="mb-2 rounded-lg border border-indigo-200/70 dark:border-indigo-900/60 bg-indigo-50/50 dark:bg-indigo-950/30 text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-2.5 py-1.5 flex items-center justify-between text-indigo-700 dark:text-indigo-300 font-medium cursor-pointer"
      >
        <span className="inline-flex items-center gap-1.5">
          <BrainCircuit className={`w-3.5 h-3.5 ${streaming ? 'animate-pulse' : ''}`} />
          {streaming ? 'Thinking...' : 'Thought process'}
        </span>
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
      </button>
      {open && (
        <div className="px-2.5 pb-2 text-[11px] text-slate-600 dark:text-slate-300 whitespace-pre-wrap border-t border-indigo-200/50 dark:border-indigo-900/40 pt-1.5 max-h-56 overflow-y-auto">
          {thought}
        </div>
      )}
    </div>
  );
}

function MessageBubble({
  message,
  isStreaming,
}: {
  message: UIMessage;
  isStreaming: boolean;
}) {
  const [copiedMsg, setCopiedMsg] = useState(false);

  const handleMarkdownClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const copyBtn = target?.closest<HTMLButtonElement>('button[data-code-copy]');
    if (!copyBtn) return;
    const encoded = copyBtn.getAttribute('data-code-copy') || '';
    const decoded = decodeURIComponent(encoded);
    void navigator.clipboard.writeText(decoded).then(() => {
      const orig = copyBtn.textContent;
      copyBtn.textContent = 'Copied!';
      setTimeout(() => {
        copyBtn.textContent = orig || 'Copy';
      }, 1400);
    });
  };

  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[88%] rounded-2xl rounded-br-xs px-3.5 py-2.5 bg-blue-600 text-white text-xs sm:text-sm shadow-xs space-y-2">
          {message.attachments && message.attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {message.attachments.map((att) =>
                att.previewDataUrl ? (
                  <img
                    key={att.id}
                    src={att.previewDataUrl}
                    alt={att.name}
                    className="max-h-24 rounded-lg border border-white/25 object-cover"
                  />
                ) : (
                  <span
                    key={att.id}
                    className="text-[10px] px-2 py-0.5 rounded bg-white/15 text-white"
                  >
                    {att.name}
                  </span>
                )
              )}
            </div>
          )}
          <div className="whitespace-pre-wrap break-words">{message.text}</div>
        </div>
      </div>
    );
  }

  const safeHtml = renderMarkdownToSafeHtml(message.text);

  return (
    <div className="flex justify-start">
      <div className="w-full rounded-2xl rounded-bl-xs px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs space-y-2">
        {message.thought && (
          <ThoughtSection
            thought={message.thought}
            streaming={isStreaming && !message.text}
          />
        )}

        {message.toolSteps && message.toolSteps.length > 0 && (
          <div className="space-y-1.5">
            {message.toolSteps.map((step) => (
              <ToolStepCard key={step.id} step={step} />
            ))}
          </div>
        )}

        {message.text ? (
          <div
            className="gemini-prose text-slate-800 dark:text-slate-100"
            onClick={handleMarkdownClick}
            dangerouslySetInnerHTML={{ __html: safeHtml }}
          />
        ) : isStreaming && !message.error ? (
          <div className="flex items-center gap-2 text-xs text-slate-400 py-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
            <span>Working...</span>
          </div>
        ) : null}

        {message.stopped && (
          <div className="text-[11px] text-amber-600 dark:text-amber-400 italic">
            Stopped by user.
          </div>
        )}

        {message.error && (
          <div className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg px-2.5 py-2">
            {message.error}
          </div>
        )}

        {message.text && !isStreaming && (
          <div className="flex items-center justify-end pt-1">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(message.text);
                setCopiedMsg(true);
                setTimeout(() => setCopiedMsg(false), 1500);
              }}
              className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              {copiedMsg ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
              {copiedMsg ? 'Copied' : 'Copy'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function MessageList({
  conversation,
  activeRun,
  activeTab,
  shortcuts,
  onQuickPrompt,
}: MessageListProps) {
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const messages = conversation?.uiMessages ?? [];

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, messages[messages.length - 1]?.text, messages[messages.length - 1]?.toolSteps?.length]);

  if (messages.length === 0) {
    const pinned = shortcuts.filter((s) => s.pinned).slice(0, 4);
    return (
      <div className="flex-1 overflow-y-auto p-4 flex flex-col items-center justify-center text-center">
        <GeminiBadgeLogo className="w-11 h-11 mb-3" />
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          What can I help with?
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs">
          {activeTab && !activeTab.restricted
            ? `Ready on "${activeTab.title.slice(0, 42)}". Ask a question or let Agent take actions.`
            : 'Ask anything, attach screenshots, or navigate to a webpage to automate tasks.'}
        </p>

        <div className="mt-5 w-full max-w-xs space-y-2">
          {pinned.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onQuickPrompt(item.prompt, item.mode)}
              className="w-full p-2.5 rounded-xl text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 transition flex items-start gap-2.5 shadow-2xs cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-500 mt-0.5 shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {item.title}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  /{item.command} · {item.description}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3">
      {messages.map((msg, idx) => {
        const isLast = idx === messages.length - 1;
        const isStreaming = Boolean(activeRun && isLast && msg.role === 'model');
        return <MessageBubble key={msg.id} message={msg} isStreaming={isStreaming} />;
      })}
      <div ref={bottomRef} />
    </div>
  );
}
