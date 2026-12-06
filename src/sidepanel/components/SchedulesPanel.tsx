import React, { useState } from 'react';
import { Play, Plus, Trash2 } from 'lucide-react';
import { createId } from '../../shared/messaging';
import type { PermissionMode, ScheduleRunLog, ScheduledTask } from '../../shared/types';

interface SchedulesPanelProps {
  schedules: ScheduledTask[];
  scheduleLogs: ScheduleRunLog[];
  onSaveSchedule: (task: ScheduledTask) => void;
  onDeleteSchedule: (id: string) => void;
  onRunNow: (id: string) => void;
}

export function SchedulesPanel({
  schedules,
  scheduleLogs,
  onSaveSchedule,
  onDeleteSchedule,
  onRunNow,
}: SchedulesPanelProps) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [intervalMinutes, setIntervalMinutes] = useState(60);
  const [permissionMode, setPermissionMode] = useState<PermissionMode>('auto-safe');

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !prompt.trim()) return;
    onSaveSchedule({
      id: createId('sched'),
      name: name.trim(),
      prompt: prompt.trim(),
      targetUrl: targetUrl.trim() || undefined,
      intervalMinutes: Math.max(1, Number(intervalMinutes) || 60),
      permissionMode,
      enabled: true,
      nextRunAt: Date.now() + Math.max(1, Number(intervalMinutes) || 60) * 60_000,
      createdAt: Date.now(),
    });
    setAdding(false);
    setName('');
    setPrompt('');
    setTargetUrl('');
    setIntervalMinutes(60);
  };

  return (
    <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-slate-50 dark:bg-slate-950">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">Scheduled Tasks</h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Run recurring Gemini tasks automatically via Chrome alarms.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          New
        </button>
      </div>

      {adding && (
        <form
          onSubmit={handleCreate}
          className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 space-y-2.5"
        >
          <div>
            <label className="block text-[10px] font-semibold text-slate-500 mb-1">Task Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Daily Dashboard Check"
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-[10px] font-semibold text-slate-500 mb-1">
              Target URL (optional)
            </label>
            <input
              type="url"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder="https://..."
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                Every (minutes)
              </label>
              <input
                type="number"
                min={1}
                value={intervalMinutes}
                onChange={(e) => setIntervalMinutes(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                Permissions
              </label>
              <select
                value={permissionMode}
                onChange={(e) => setPermissionMode(e.target.value as PermissionMode)}
                className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="auto-safe">Auto-safe</option>
                <option value="ask">Read-only (ask denied)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[10px] font-semibold text-slate-500 mb-1">Prompt</label>
            <textarea
              rows={3}
              required
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Check the metrics and summarize any anomalies..."
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>

          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white cursor-pointer"
            >
              Create Schedule
            </button>
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="px-3 py-1.5 rounded-lg text-xs border border-slate-300 dark:border-slate-700 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {schedules.length === 0 ? (
        <div className="text-center py-8 text-xs text-slate-400">
          No scheduled tasks configured yet.
        </div>
      ) : (
        <div className="space-y-2">
          {schedules.map((task) => (
            <div
              key={task.id}
              className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={task.enabled}
                    onChange={(e) => onSaveSchedule({ ...task, enabled: e.target.checked })}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {task.name}
                  </span>
                </label>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    title="Run now"
                    onClick={() => onRunNow(task.id)}
                    className="p-1 rounded text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/60 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Delete schedule"
                    onClick={() => onDeleteSchedule(task.id)}
                    className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="text-[10px] text-slate-400">
                Every {task.intervalMinutes} min
                {task.lastRunAt ? ` · Last run ${new Date(task.lastRunAt).toLocaleTimeString()}` : ''}
              </div>
            </div>
          ))}
        </div>
      )}

      {scheduleLogs.length > 0 && (
        <div className="pt-2 space-y-1.5">
          <h3 className="text-xs font-semibold text-slate-600 dark:text-slate-300">Recent Runs</h3>
          {scheduleLogs.slice(0, 8).map((log) => (
            <div
              key={log.id}
              className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px]"
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold">{log.scheduleName}</span>
                <span className={log.ok ? 'text-emerald-600' : 'text-red-600'}>
                  {log.ok ? 'OK' : 'Error'}
                </span>
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">{log.summary}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
