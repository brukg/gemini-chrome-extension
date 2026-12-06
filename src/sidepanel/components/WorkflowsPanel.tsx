import React, { useEffect, useState } from 'react';
import { Circle, Play, Plus, Star, Trash2 } from 'lucide-react';
import { createId } from '../../shared/messaging';
import type { AgentMode, RecordedStep, WorkflowShortcut } from '../../shared/types';

interface WorkflowsPanelProps {
  shortcuts: WorkflowShortcut[];
  recording: { active: boolean; steps: RecordedStep[] };
  draftRecordedSteps: RecordedStep[] | null;
  onClearDraftSteps: () => void;
  onStartRecording: () => void;
  onStopRecording: () => void;
  onSaveShortcut: (shortcut: WorkflowShortcut) => void;
  onDeleteShortcut: (id: string) => void;
  onRunShortcut: (shortcut: WorkflowShortcut) => void;
}

export function WorkflowsPanel({
  shortcuts,
  recording,
  draftRecordedSteps,
  onClearDraftSteps,
  onStartRecording,
  onStopRecording,
  onSaveShortcut,
  onDeleteShortcut,
  onRunShortcut,
}: WorkflowsPanelProps) {
  const [editing, setEditing] = useState(false);
  const [command, setCommand] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<AgentMode>('agent');
  const [pinned, setPinned] = useState(true);
  const [steps, setSteps] = useState<RecordedStep[] | undefined>(undefined);

  useEffect(() => {
    if (draftRecordedSteps && draftRecordedSteps.length > 0) {
      setEditing(true);
      setCommand(`workflow-${Date.now().toString().slice(-4)}`);
      setTitle('Recorded Browser Workflow');
      setDescription(`Recorded ${draftRecordedSteps.length} steps on page`);
      setMode('agent');
      setPinned(true);
      setSteps(draftRecordedSteps);
      const stepLines = draftRecordedSteps.map((s, i) => `${i + 1}. ${s.description}`).join('\n');
      setPrompt(
        `Replay this recorded browser workflow carefully on the current page:\n${stepLines}`
      );
    }
  }, [draftRecordedSteps]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCmd = command.trim().toLowerCase().replace(/^\/+/, '').replace(/[^a-z0-9-_]/g, '-');
    if (!cleanCmd || !prompt.trim()) return;

    onSaveShortcut({
      id: createId('shortcut'),
      command: cleanCmd,
      title: title.trim() || `/${cleanCmd}`,
      description: description.trim() || prompt.trim().slice(0, 70),
      prompt: prompt.trim(),
      steps,
      mode,
      pinned,
      createdAt: Date.now(),
    });

    setEditing(false);
    setCommand('');
    setTitle('');
    setDescription('');
    setPrompt('');
    setSteps(undefined);
    onClearDraftSteps();
  };

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-slate-50 dark:bg-slate-950">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Workflows & Shortcuts</h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Type <code className="font-mono">/command</code> in chat or record browser actions.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={recording.active ? onStopRecording : onStartRecording}
          className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 border transition cursor-pointer ${
            recording.active
              ? 'bg-red-600 border-red-600 text-white animate-pulse'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-red-400'
          }`}
        >
          <Circle className={`w-3 h-3 ${recording.active ? 'fill-white' : 'fill-red-500 text-red-500'}`} />
          {recording.active ? `Stop (${recording.steps.length})` : 'Record Workflow'}
        </button>

        <button
          type="button"
          onClick={() => {
            setSteps(undefined);
            setEditing((v) => !v);
          }}
          className="py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-blue-400 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 text-blue-500" />
          New Shortcut
        </button>
      </div>

      {editing && (
        <form
          onSubmit={handleSave}
          className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 space-y-2.5 shadow-sm"
        >
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-semibold text-slate-500 mb-1">Slash Command</label>
              <input
                type="text"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder="weekly-report"
                required
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-500 mb-1">Mode</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as AgentMode)}
                className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="agent">Agent</option>
                <option value="ask">Ask</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-semibold text-slate-500 mb-1">Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Generate Weekly Report"
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-[10px] font-semibold text-slate-500 mb-1">Prompt / Instructions</label>
            <textarea
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe what Gemini should do..."
              required
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={pinned}
              onChange={(e) => setPinned(e.target.checked)}
              className="rounded border-slate-300"
            />
            Pin to empty-chat quick actions
          </label>

          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="flex-1 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
            >
              Save Shortcut
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                onClearDraftSteps();
              }}
              className="px-3 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="space-y-2">
        {shortcuts.map((s) => (
          <div
            key={s.id}
            className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-mono font-bold text-blue-600 dark:text-blue-400">
                    /{s.command}
                  </span>
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {s.title}
                  </span>
                  {s.pinned && <Star className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                  {s.description}
                </p>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  title="Run now"
                  onClick={() => onRunShortcut(s)}
                  className="p-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 hover:bg-blue-100 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                </button>
                {!s.builtIn && (
                  <button
                    type="button"
                    title="Delete shortcut"
                    onClick={() => onDeleteShortcut(s.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
