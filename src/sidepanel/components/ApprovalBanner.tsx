import { useState } from 'react';
import { AlertTriangle, Check, Hand, ShieldAlert, X } from 'lucide-react';
import type { ApprovalDecision, HumanHandoffRequest, PendingApproval } from '../../shared/types';

interface ApprovalBannerProps {
  approval: PendingApproval | null;
  handoff: HumanHandoffRequest | null;
  onDecideApproval: (decision: ApprovalDecision) => void;
  onResolveHandoff: (resume: boolean, note?: string) => void;
}

export function ApprovalBanner({
  approval,
  handoff,
  onDecideApproval,
  onResolveHandoff,
}: ApprovalBannerProps) {
  const [handoffNote, setHandoffNote] = useState('');

  if (handoff) {
    return (
      <div
        data-testid="handoff-banner"
        className="mx-3 mb-2 p-3 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 shadow-sm space-y-2"
      >
        <div className="flex items-start gap-2">
          <Hand className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold text-amber-900 dark:text-amber-200">
              Your turn in the browser
            </div>
            <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">{handoff.message}</p>
          </div>
        </div>

        <input
          type="text"
          value={handoffNote}
          onChange={(e) => setHandoffNote(e.target.value)}
          placeholder="Optional note for Gemini after you finish..."
          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
        />

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              onResolveHandoff(true, handoffNote.trim() || undefined);
              setHandoffNote('');
            }}
            className="flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white cursor-pointer"
          >
            I'm done - Resume
          </button>
          <button
            type="button"
            onClick={() => {
              onResolveHandoff(false);
              setHandoffNote('');
            }}
            className="py-1.5 px-3 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (!approval) return null;

  const isHigh = approval.risk === 'high';

  return (
    <div
      data-testid="approval-banner"
      className={`mx-3 mb-2 p-3 rounded-xl border shadow-sm space-y-2 ${
        isHigh
          ? 'border-red-300 dark:border-red-800 bg-red-50/90 dark:bg-red-950/50'
          : 'border-blue-300 dark:border-blue-800 bg-blue-50/90 dark:bg-blue-950/50'
      }`}
    >
      <div className="flex items-start gap-2">
        {isHigh ? (
          <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
        ) : (
          <ShieldAlert className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                isHigh
                  ? 'bg-red-600 text-white'
                  : 'bg-blue-600 text-white'
              }`}
            >
              {isHigh ? 'High Risk' : 'Confirm Action'}
            </span>
            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              {approval.summary}
            </span>
          </div>
          <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">{approval.reason}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid="approve-btn"
          onClick={() => onDecideApproval('approve')}
          className="inline-flex items-center gap-1 py-1.5 px-3 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer"
        >
          <Check className="w-3.5 h-3.5" />
          Approve
        </button>

        {!isHigh && approval.targetHost && (
          <button
            type="button"
            data-testid="allow-site-btn"
            onClick={() => onDecideApproval('allow-site')}
            className="inline-flex items-center gap-1 py-1.5 px-2.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-800 border border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300 hover:bg-blue-100/70 cursor-pointer"
          >
            Allow safe on {approval.targetHost}
          </button>
        )}

        <button
          type="button"
          data-testid="deny-btn"
          onClick={() => onDecideApproval('deny')}
          className="inline-flex items-center gap-1 py-1.5 px-3 rounded-lg text-xs font-medium bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
          Deny
        </button>
      </div>
    </div>
  );
}
