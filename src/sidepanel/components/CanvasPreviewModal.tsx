import { useState } from 'react';
import { Check, Code2, Copy, Download, Eye, X } from 'lucide-react';
import { copyTextSafely } from '../../shared/messaging';

interface CanvasPreviewModalProps {
  code: string;
  language: string;
  onClose: () => void;
}

function buildSrcDoc(code: string, language: string): string {
  const lower = language.toLowerCase();
  if (lower === 'html' || lower === 'htm') {
    return code;
  }
  if (lower === 'svg') {
    return `<!doctype html><html><body style="margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#fff;">${code}</body></html>`;
  }
  return `<!doctype html><html><body style="font-family:system-ui,sans-serif;padding:16px;white-space:pre-wrap;">${code
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')}</body></html>`;
}

export function CanvasPreviewModal({ code, language, onClose }: CanvasPreviewModalProps) {
  const [view, setView] = useState<'preview' | 'code'>('preview');
  const [copied, setCopied] = useState(false);

  const handleDownload = () => {
    const ext = language.toLowerCase() === 'svg' ? 'svg' : language.toLowerCase() === 'html' ? 'html' : 'txt';
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `canvas-artifact.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      data-testid="canvas-preview-modal"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3"
    >
      <div className="w-full h-[85vh] max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden">
        <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
              Canvas Preview ({language || 'html'})
            </span>
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 ml-2">
              <button
                type="button"
                onClick={() => setView('preview')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                  view === 'preview' ? 'bg-white dark:bg-slate-700 shadow-2xs' : 'text-slate-500'
                }`}
              >
                <Eye className="w-3 h-3" /> Preview
              </button>
              <button
                type="button"
                onClick={() => setView('code')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                  view === 'code' ? 'bg-white dark:bg-slate-700 shadow-2xs' : 'text-slate-500'
                }`}
              >
                <Code2 className="w-3 h-3" /> Code
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                void copyTextSafely(code).then((ok) => {
                  if (!ok) return;
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1400);
                });
              }}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Copy code"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Download artifact"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Close Canvas preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto bg-white dark:bg-slate-950">
          {view === 'preview' ? (
            <iframe
              title="Sandboxed Canvas Preview"
              sandbox=""
              srcDoc={buildSrcDoc(code, language)}
              className="w-full h-full border-0 bg-white"
            />
          ) : (
            <pre className="p-3 text-xs font-mono text-slate-800 dark:text-slate-200 overflow-auto h-full">
              {code}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
