import { ChevronDown, FolderOpen, Plus, Trash2 } from 'lucide-react';
import { formatDate } from '../ui/formatDate';
import type { NewsletterItem } from '../../lib/api';
import { DEFAULT_TARGET_LANGUAGE } from './studioCompile';
import type { StudioEditor } from './useStudioDrafts';

interface DraftPickerItemProps {
  draft: NewsletterItem;
  isActive: boolean;
  onLoad: () => void;
  onDelete: (e: React.MouseEvent) => void;
}

function DraftPickerItem({ draft, isActive, onLoad, onDelete }: DraftPickerItemProps) {
  return (
    <li className="flex items-center justify-between hover:bg-raised/60 transition-colors">
      <button onClick={onLoad} className={`flex-1 text-left px-3.5 py-2.5 ${isActive ? 'bg-brand-deep/20' : ''}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-white truncate">{draft.title}</span>
          {isActive && <span className="shrink-0 text-[10px] text-brand-text font-semibold">Active</span>}
        </div>
        <p className="text-[10px] text-fg-subtle mt-0.5 font-mono">
          {formatDate(draft.createdAt, { month: 'short', day: 'numeric' })}
          {draft.targetLanguage !== DEFAULT_TARGET_LANGUAGE &&` · ${draft.targetLanguage.toUpperCase()}`}
        </p>
      </button>
      <button
        type="button"
        onClick={onDelete}
        title="Delete draft"
        className="px-3 py-2 text-fg-subtle hover:text-error-400 transition-colors"
      >
        <Trash2 className="size-3.5" />
      </button>
    </li>
  );
}

interface DraftPickerProps {
  editor: StudioEditor;
  onStartNewDigest: () => void;
}

/** Header dropdown listing recent drafts, with a shortcut to start a blank edition. */
export function DraftPicker({ editor, onStartNewDigest }: DraftPickerProps) {
  const { recentDrafts, newsletter, isDraftPickerOpen, setIsDraftPickerOpen, draftPickerRef, loadDraft, triggerDeleteDraft } = editor;

  if (recentDrafts.length === 0) return null;

  return (
    <div className="relative" ref={draftPickerRef}>
      <button
        onClick={() => setIsDraftPickerOpen(!isDraftPickerOpen)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3.5 py-2 text-xs font-semibold text-fg-body hover:bg-raised"
      >
        <FolderOpen className="size-3.5" />
        <span>Drafts</span>
        <ChevronDown className="size-3 ml-0.5" />
      </button>

      {isDraftPickerOpen && (
        <div className="absolute right-0 top-full mt-1.5 z-50 w-80 rounded-2xl border border-line-strong bg-surface shadow-2xl shadow-black/50 overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-line flex items-center justify-between">
            <p className="text-[11px] font-semibold text-fg-muted uppercase tracking-wider">Recent Newsletters</p>
            <span className="text-[10px] text-fg-subtle font-mono">{recentDrafts.length} drafts</span>
          </div>
          <div className="p-2 border-b border-line bg-app/40">
            <button
              type="button"
              onClick={onStartNewDigest}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-brand/20 bg-brand/10 px-3 py-1.5 text-xs font-semibold text-brand-soft hover:bg-brand/20 transition-colors"
            >
              <Plus className="size-3.5" />
              <span>Start New Newsletter</span>
            </button>
          </div>
          <ul className="max-h-72 overflow-y-auto divide-y divide-line/50">
            {recentDrafts.map((draft) => (
              <DraftPickerItem
                key={draft.id}
                draft={draft}
                isActive={newsletter?.id === draft.id}
                onLoad={() => loadDraft(draft)}
                onDelete={(e) => triggerDeleteDraft(draft, e)}
              />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
