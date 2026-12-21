import { ChevronDown, FolderOpen, Plus, Trash2 } from 'lucide-react';
import { formatDate } from '../ui/formatDate';
import type { StudioEditor } from './useStudioEditor';

interface DraftPickerProps {
  editor: StudioEditor;
  onStartNewDigest: () => void;
}

/** Header dropdown listing recent drafts, with a shortcut to start a blank edition. */
export function DraftPicker({ editor, onStartNewDigest }: DraftPickerProps) {
  const {
    recentDrafts,
    newsletter,
    isDraftPickerOpen,
    setIsDraftPickerOpen,
    draftPickerRef,
    loadDraft,
    triggerDeleteDraft,
  } = editor;

  if (recentDrafts.length === 0) return null;

  return (
    <div className="relative" ref={draftPickerRef}>
      <button
        onClick={() => setIsDraftPickerOpen(!isDraftPickerOpen)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
      >
        <FolderOpen className="size-3.5" />
        <span>Drafts</span>
        <ChevronDown className="size-3 ml-0.5" />
      </button>

      {isDraftPickerOpen && (
        <div className="absolute right-0 top-full mt-1.5 z-50 w-80 rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl shadow-black/50 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between">
            <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Recent Newsletters</p>
            <span className="text-[10px] text-slate-500 font-mono">{recentDrafts.length} drafts</span>
          </div>
          <div className="p-2 border-b border-slate-800 bg-slate-950/40">
            <button
              type="button"
              onClick={onStartNewDigest}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-purple-500/20 bg-purple-500/10 px-3 py-1.5 text-xs font-semibold text-purple-300 hover:bg-purple-500/20 transition-colors"
            >
              <Plus className="size-3.5" />
              <span>Start New Newsletter</span>
            </button>
          </div>
          <ul className="max-h-72 overflow-y-auto divide-y divide-slate-800/50">
            {recentDrafts.map((draft) => (
              <li key={draft.id} className="flex items-center justify-between hover:bg-slate-800/60 transition-colors">
                <button
                  onClick={() => loadDraft(draft)}
                  className={`flex-1 text-left px-3.5 py-2.5 ${
                    newsletter?.id === draft.id ? 'bg-purple-950/20' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white truncate">{draft.title}</span>
                    {newsletter?.id === draft.id && (
                      <span className="shrink-0 text-[10px] text-purple-400 font-semibold">Active</span>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5 font-mono">
                    {formatDate(draft.createdAt, { month: 'short', day: 'numeric' })}
                    {draft.targetLanguage !== 'en' && ` · ${draft.targetLanguage.toUpperCase()}`}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={(e) => triggerDeleteDraft(draft, e)}
                  title="Delete draft"
                  className="px-3 py-2 text-slate-500 hover:text-rose-400 transition-colors"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
