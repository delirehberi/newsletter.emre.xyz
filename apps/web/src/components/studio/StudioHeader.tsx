import { Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { DraftPicker } from './DraftPicker';
import type { StudioEditor } from './useStudioDrafts';

const SAVE_BUTTON_CLASS = 'inline-flex items-center gap-1.5 rounded-xl border border-line-strong bg-surface px-3.5 py-2 text-xs font-semibold text-fg-soft hover:bg-raised';
const DELETE_BUTTON_CLASS = 'inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 transition-colors';

function DraftActionButtons({ editor }: { editor: StudioEditor }) {
  const { newsletter, isSaving, handleSave, triggerDeleteDraft } = editor;
  if (!newsletter) return null;

  return (
    <>
      <button onClick={handleSave} disabled={isSaving} className={SAVE_BUTTON_CLASS}>
        <Save className="size-3.5" />
        <span>{isSaving ? 'Saving...' : 'Save Draft'}</span>
      </button>

      <button
        onClick={() => triggerDeleteDraft(newsletter)}
        disabled={isSaving}
        className={DELETE_BUTTON_CLASS}
        title="Delete current draft"
      >
        <Trash2 className="size-3.5" />
        <span className="hidden sm:inline">Delete</span>
      </button>
    </>
  );
}

function DraftStatusIndicators({ editor }: { editor: StudioEditor }) {
  const { newsletter, isLoadingDrafts, draftLoadError } = editor;
  return (
    <>
      {isLoadingDrafts && !newsletter && (
        <span className="inline-flex items-center gap-1.5 text-xs text-fg-subtle">
          <Loader2 className="size-3.5 animate-spin" />
          Loading drafts…
        </span>
      )}

      {draftLoadError && (
        <span role="alert" className="text-xs text-rose-300">
          {draftLoadError}
        </span>
      )}
    </>
  );
}

interface StudioHeaderProps {
  editor: StudioEditor;
  onStartNewDigest: () => void;
}

/** Title row with the new-edition, draft picker, save and delete actions. */
export function StudioHeader({ editor, onStartNewDigest }: StudioHeaderProps) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold text-white">Newsletter Studio</h1>
        <p className="text-xs text-fg-muted">
          Curate Nostr activity, synthesize with Gemini AI, and craft responsive emails.
        </p>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onStartNewDigest}
          className="inline-flex items-center gap-1.5 rounded-xl border border-brand/30 bg-brand/10 px-3.5 py-2 text-xs font-semibold text-brand-soft hover:bg-brand/20 transition-all"
          title="Start a fresh, new AI newsletter edition"
        >
          <Plus className="size-3.5" />
          <span>New Newsletter</span>
        </button>

        <DraftPicker editor={editor} onStartNewDigest={onStartNewDigest} />

        <DraftStatusIndicators editor={editor} />
        <DraftActionButtons editor={editor} />
      </div>
    </div>
  );
}
