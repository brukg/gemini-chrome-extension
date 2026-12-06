import { useState } from 'react';
import { Download, ExternalLink, MessageSquare, Search, Trash2 } from 'lucide-react';
import type { Conversation } from '../../shared/types';

interface HistoryDrawerProps {
  conversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onDeleteConversation: (id: string) => void;
}

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function conversationToMarkdown(conv: Conversation): string {
  const lines = [`# ${conv.title}`, `_Model: ${conv.model} | Mode: ${conv.mode}_`, ''];
  for (const msg of conv.uiMessages) {
    lines.push(`## ${msg.role === 'user' ? 'User' : 'Gemini'}`);
    if (msg.thought) {
      lines.push(`<details><summary>Thought process</summary>\n\n${msg.thought}\n\n</details>`, '');
    }
    if (msg.toolSteps?.length) {
      lines.push('**Actions:**');
      for (const s of msg.toolSteps) {
        lines.push(`- [${s.status}] ${s.label}`);
      }
      lines.push('');
    }
    lines.push(msg.text || '', '');
  }
  return lines.join('\n');
}

export function HistoryDrawer({
  conversations,
  activeConversationId,
  onSelectConversation,
  onDeleteConversation,
}: HistoryDrawerProps) {
  const [query, setQuery] = useState('');

  const filtered = conversations.filter((c) =>
    c.title.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-slate-50 dark:bg-slate-950">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Chat History</h2>
        <span className="text-[11px] text-slate-400">{conversations.length} saved</span>
      </div>

      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search conversations..."
          className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
        />
      </div>

      {filtered.length === 0 ? (
        <div className="text-center py-10 text-xs text-slate-400">
          No saved conversations yet.
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((conv) => {
            const isActive = conv.id === activeConversationId;
            return (
              <div
                key={conv.id}
                className={`p-2.5 rounded-xl border transition bg-white dark:bg-slate-900 ${
                  isActive
                    ? 'border-blue-500 ring-1 ring-blue-500/30'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectConversation(conv.id)}
                    className="flex-1 text-left min-w-0 cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                        {conv.title}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1">
                      {new Date(conv.updatedAt).toLocaleString()} · {conv.mode} · {conv.uiMessages.length} msgs
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {conv.webThreadUrl && (
                      <a
                        href={conv.webThreadUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open thread in Gemini"
                        className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      title="Export Markdown"
                      onClick={() =>
                        downloadFile(
                          `${conv.title.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 40) || 'chat'}.md`,
                          conversationToMarkdown(conv),
                          'text/markdown'
                        )
                      }
                      className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Export JSON"
                      onClick={() =>
                        downloadFile(
                          `${conv.title.replace(/[^a-z0-9-_]+/gi, '_').slice(0, 40) || 'chat'}.json`,
                          JSON.stringify(conv, null, 2),
                          'application/json'
                        )
                      }
                      className="px-1 py-0.5 rounded text-[10px] font-mono text-slate-400 hover:text-blue-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      JSON
                    </button>
                    <button
                      type="button"
                      title="Delete conversation"
                      onClick={() => onDeleteConversation(conv.id)}
                      className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
