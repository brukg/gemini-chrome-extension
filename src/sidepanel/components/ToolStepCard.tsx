import { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, Loader2, ShieldAlert, XCircle } from 'lucide-react';
import type { ToolStep } from '../../shared/types';

export function ToolStepCard({ step }: { step: ToolStep }) {
  const [expanded, setExpanded] = useState(false);

  const statusIcon =
    step.status === 'running' ? (
      <Loader2 className="w-3.5 h-3.5 text-blue-500 animate-spin shrink-0" />
    ) : step.status === 'success' ? (
      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
    ) : step.status === 'denied' ? (
      <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0" />
    ) : (
      <XCircle className="w-3.5 h-3.5 text-red-500 shrink-0" />
    );

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 overflow-hidden text-xs">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          {statusIcon}
          <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
            {step.label}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 text-[10px] text-slate-400">
          {typeof step.durationMs === 'number' && <span>{step.durationMs}ms</span>}
          {expanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        </div>
      </button>

      {step.screenshotDataUrl && (
        <div className="px-2.5 pb-2">
          <img
            src={step.screenshotDataUrl}
            alt={step.label}
            className="max-h-32 rounded border border-slate-200 dark:border-slate-700 object-contain"
          />
        </div>
      )}

      {expanded && (
        <div className="px-2.5 pb-2 pt-1 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-[11px]">
          <div>
            <span className="font-semibold text-slate-500 dark:text-slate-400">Tool: </span>
            <code className="font-mono text-slate-700 dark:text-slate-300">{step.toolName}</code>
          </div>
          {Object.keys(step.args).length > 0 && (
            <pre className="p-1.5 rounded bg-slate-900 text-slate-200 overflow-x-auto text-[10px]">
              {JSON.stringify(step.args, null, 2)}
            </pre>
          )}
          {step.error && (
            <div className="text-red-600 dark:text-red-400 font-medium">{step.error}</div>
          )}
          {step.outputData && (
            <pre className="p-1.5 rounded bg-slate-900 text-emerald-200 overflow-x-auto max-h-40 text-[10px]">
              {JSON.stringify(step.outputData, null, 2).slice(0, 2000)}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
