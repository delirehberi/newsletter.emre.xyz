import { Plus, Save, Trash2, Loader2 } from 'lucide-react';
import { Alert } from '../ui/Alert';
import { DeleteDraftModal } from '../studio/DeleteDraftModal';
import { DraftPicker } from '../studio/DraftPicker';
import { IngestionPanel } from '../studio/IngestionPanel';
import { PreviewPanel } from '../studio/PreviewPanel';
import { SynthesisSettingsPanel } from '../studio/SynthesisSettingsPanel';
import { useNewsletterActions } from '../studio/useNewsletterActions';
import { useNostrActivity } from '../studio/useNostrActivity';
import { useStudioEditor } from '../studio/useStudioEditor';

interface StudioViewProps {
  initialNewsletterId?: string | null;
}

export function StudioView({ initialNewsletterId }: StudioViewProps = {}) {
  const editor = useStudioEditor(initialNewsletterId);
  const activity = useNostrActivity();
  const actions = useNewsletterActions(editor, activity);

  const startNewDigest = () => {
    activity.resetActivity();
    actions.resetSynthesisSettings();
    editor.startNewDigest();
  };

  const { newsletter, isSaving, statusMessage, isLoadingDrafts, draftLoadError, handleSave, triggerDeleteDraft } = editor;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-white">Newsletter Studio</h1>
          <p className="text-xs text-slate-400">
            Curate Nostr activity, synthesize with Gemini AI, and craft responsive emails.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* "New Newsletter" action button */}
          <button
            type="button"
            onClick={startNewDigest}
            className="inline-flex items-center gap-1.5 rounded-xl border border-purple-500/30 bg-purple-500/10 px-3.5 py-2 text-xs font-semibold text-purple-300 hover:bg-purple-500/20 transition-all"
            title="Start a fresh, new AI newsletter edition"
          >
            <Plus className="size-3.5" />
            <span>New Newsletter</span>
          </button>

          {/* "Load different draft" picker */}
          <DraftPicker editor={editor} onStartNewDigest={startNewDigest} />

          {/* Loading indicator while hydrating on mount */}
          {isLoadingDrafts && !newsletter && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <Loader2 className="size-3.5 animate-spin" />
              Loading drafts…
            </span>
          )}

          {draftLoadError && (
            <span role="alert" className="text-xs text-rose-300">
              {draftLoadError}
            </span>
          )}

          {newsletter && (
            <>
              <button
                onClick={handleSave}
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                <Save className="size-3.5" />
                <span>{isSaving ? 'Saving...' : 'Save Draft'}</span>
              </button>

              <button
                onClick={() => triggerDeleteDraft(newsletter)}
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 transition-colors"
                title="Delete current draft"
              >
                <Trash2 className="size-3.5" />
                <span className="hidden sm:inline">Delete</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Status Alert */}
      {statusMessage && <Alert tone={statusMessage.type}>{statusMessage.text}</Alert>}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Nostr Curation & AI Synthesizer Controls */}
        <div className="space-y-6 lg:col-span-5">
          <IngestionPanel activity={activity} />
          <SynthesisSettingsPanel editor={editor} actions={actions} />
        </div>

        {/* Right Column: Live Dual-Mode Preview & Test Send */}
        <PreviewPanel editor={editor} actions={actions} />
      </div>

      <DeleteDraftModal editor={editor} />
    </div>
  );
}
