import {
  BookOpen,
  Camera,
  Check,
  ClipboardPaste,
  Crop,
  FileText,
  FileUp,
  FolderOpen,
  GraduationCap,
  ImagePlus,
  Layers,
  LayoutTemplate,
  ScanEye,
  Search,
  Terminal,
  TextSelect,
  Youtube,
} from 'lucide-react';
import type { AuthProvider, TabInfo, WebToolMode } from '../../shared/types';
import { isYouTubeWatchUrl } from '../../shared/youtube';

interface PlusMenuProps {
  authProvider: AuthProvider;
  activeTab: TabInfo | null;
  activeTools: WebToolMode[];
  onClose: () => void;
  onUploadFiles: () => void;
  onPasteClipboard: () => void;
  onOpenDrivePicker: () => void;
  onAttachCurrentPage: () => void;
  onAttachSelection: () => void;
  onCaptureScreenshot: () => void;
  onCaptureAnnotatedScreenshot: () => void;
  onStartRegionSnip: () => void;
  onAttachConsoleLogs: () => void;
  onAttachYouTubeTranscript: () => void;
  onInsertTabMention: () => void;
  onToggleToolMode: (mode: WebToolMode) => void;
}

const TOOL_ITEMS: Array<{
  id: WebToolMode;
  label: string;
  desc: string;
  icon: typeof Search;
}> = [
  {
    id: 'deep_research',
    label: 'Deep Research',
    desc: 'In-depth structured multi-source report',
    icon: Search,
  },
  {
    id: 'canvas',
    label: 'Canvas',
    desc: 'Live code & document preview workspace',
    icon: LayoutTemplate,
  },
  {
    id: 'create_image',
    label: 'Create Image',
    desc: 'Generate or visualize an image',
    icon: ImagePlus,
  },
  {
    id: 'guided_learning',
    label: 'Guided Learning',
    desc: 'Step-by-step interactive tutoring',
    icon: GraduationCap,
  },
];

export function PlusMenu({
  authProvider,
  activeTab,
  activeTools,
  onClose,
  onUploadFiles,
  onPasteClipboard,
  onOpenDrivePicker,
  onAttachCurrentPage,
  onAttachSelection,
  onCaptureScreenshot,
  onCaptureAnnotatedScreenshot,
  onStartRegionSnip,
  onAttachConsoleLogs,
  onAttachYouTubeTranscript,
  onInsertTabMention,
  onToggleToolMode,
}: PlusMenuProps) {
  const isRestricted = !activeTab || activeTab.restricted;
  const isYouTube = isYouTubeWatchUrl(activeTab?.url);

  const run = (fn: () => void) => {
    fn();
    onClose();
  };

  return (
    <div
      data-testid="plus-menu-popover"
      className="absolute left-0 bottom-full mb-2 z-40 w-72 max-h-[68vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-2 space-y-2.5 text-xs"
    >
      {/* Section 1: Files & Media */}
      <div>
        <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Add Files & Media
        </div>
        <div className="space-y-0.5">
          <button
            type="button"
            data-testid="plus-upload-files"
            onClick={() => run(onUploadFiles)}
            className="w-full px-2 py-1.5 rounded-lg flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left cursor-pointer"
          >
            <FileUp className="w-4 h-4 text-blue-500 shrink-0" />
            <div>
              <div className="font-medium">Upload files</div>
              <div className="text-[10px] text-slate-400">Images, PDF, code, CSV, Markdown</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => run(onPasteClipboard)}
            className="w-full px-2 py-1.5 rounded-lg flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left cursor-pointer"
          >
            <ClipboardPaste className="w-4 h-4 text-slate-500 shrink-0" />
            <div>
              <div className="font-medium">Paste from clipboard</div>
              <div className="text-[10px] text-slate-400">Image or text snippet</div>
            </div>
          </button>

          {authProvider === 'web' && (
            <button
              type="button"
              onClick={() => run(onOpenDrivePicker)}
              className="w-full px-2 py-1.5 rounded-lg flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left cursor-pointer"
            >
              <FolderOpen className="w-4 h-4 text-amber-500 shrink-0" />
              <div>
                <div className="font-medium">Add from Google Drive</div>
                <div className="text-[10px] text-slate-400">Opens Drive picker in Gemini tab</div>
              </div>
            </button>
          )}
        </div>
      </div>

      {/* Section 2: Browser Context */}
      <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800">
        <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Browser Context
        </div>
        <div className="grid grid-cols-1 gap-0.5">
          <button
            type="button"
            data-testid="plus-attach-page"
            disabled={isRestricted}
            onClick={() => run(onAttachCurrentPage)}
            className="w-full px-2 py-1.5 rounded-lg flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-left cursor-pointer"
          >
            <FileText className="w-4 h-4 text-blue-500 shrink-0" />
            <span>Attach current page text</span>
          </button>

          <button
            type="button"
            disabled={isRestricted}
            onClick={() => run(onAttachSelection)}
            className="w-full px-2 py-1.5 rounded-lg flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-left cursor-pointer"
          >
            <TextSelect className="w-4 h-4 text-indigo-500 shrink-0" />
            <span>Attach selected text</span>
          </button>

          <button
            type="button"
            disabled={isRestricted}
            onClick={() => run(onCaptureScreenshot)}
            className="w-full px-2 py-1.5 rounded-lg flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-left cursor-pointer"
          >
            <Camera className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>Capture screenshot</span>
          </button>

          <button
            type="button"
            disabled={isRestricted}
            onClick={() => run(onCaptureAnnotatedScreenshot)}
            className="w-full px-2 py-1.5 rounded-lg flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-left cursor-pointer"
          >
            <ScanEye className="w-4 h-4 text-purple-500 shrink-0" />
            <span>Annotated screenshot ([e1] labels)</span>
          </button>

          <button
            type="button"
            disabled={isRestricted}
            onClick={() => run(onStartRegionSnip)}
            className="w-full px-2 py-1.5 rounded-lg flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-left cursor-pointer"
          >
            <Crop className="w-4 h-4 text-cyan-500 shrink-0" />
            <span>Snip region on page</span>
          </button>

          <button
            type="button"
            disabled={isRestricted}
            onClick={() => run(onAttachConsoleLogs)}
            className="w-full px-2 py-1.5 rounded-lg flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-left cursor-pointer"
          >
            <Terminal className="w-4 h-4 text-rose-500 shrink-0" />
            <span>Attach console warnings & errors</span>
          </button>

          <button
            type="button"
            disabled={!isYouTube}
            onClick={() => run(onAttachYouTubeTranscript)}
            className="w-full px-2 py-1.5 rounded-lg flex items-center justify-between gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-left cursor-pointer"
          >
            <span className="flex items-center gap-2.5">
              <Youtube className="w-4 h-4 text-red-600 shrink-0" />
              <span>Attach YouTube transcript</span>
            </span>
            {isYouTube && (
              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300">
                Active
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => run(onInsertTabMention)}
            className="w-full px-2 py-1.5 rounded-lg flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-left cursor-pointer"
          >
            <Layers className="w-4 h-4 text-slate-500 shrink-0" />
            <span>Attach other open tabs (@)</span>
          </button>
        </div>
      </div>

      {/* Section 3: Gemini Tools & Modes */}
      <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800">
        <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
          <BookOpen className="w-3 h-3" />
          Tools & Modes
        </div>
        <div className="space-y-0.5">
          {TOOL_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTools.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`plus-tool-${item.id}`}
                onClick={() => {
                  onToggleToolMode(item.id);
                  onClose();
                }}
                className={`w-full px-2 py-1.5 rounded-lg flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                  active
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                    : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-medium">{item.label}</div>
                    <div className="text-[10px] text-slate-400 truncate">{item.desc}</div>
                  </div>
                </div>
                {active && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
