import { Loader2, Trash2 } from 'lucide-react';
import { Modal } from '../ui/Modal';
import type { StudioEditor } from './useStudioEditor';

interface DeleteDraftModalProps {
  editor: StudioEditor;
}

/**
 * Confirmation dialog for deleting a draft. `closeDisabled` keeps the modal
 * open while the delete request is in flight, so the target cannot be
 * dismissed mid-request.
 */
export function DeleteDraftModal({ editor }: DeleteDraftModalProps) {
  const { deleteDraftTarget, setDeleteDraftTarget, isDeletingDraft, handleConfirmDeleteDraft } = editor;

  if (!deleteDraftTarget) return null;

  return (
    <Modal
      title="Delete Draft"
      leading={
        <div className="flex size-10 items-center justify-center rounded-xl bg-rose-500/10 text-rose-400 border border-rose-500/20 shrink-0">
          <Trash2 className="size-5" />
        </div>
      }
      onClose={() => setDeleteDraftTarget(null)}
      closeDisabled={isDeletingDraft}
    >
      <p className="mt-4 text-xs text-slate-400">
        Are you sure you want to delete <strong className="text-white">"{deleteDraftTarget.title}"</strong>?
        This action will permanently delete this draft.
      </p>

      <div className="flex items-center justify-end gap-3 pt-2">
        <button
          type="button"
          onClick={() => setDeleteDraftTarget(null)}
          disabled={isDeletingDraft}
          className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 transition-colors"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleConfirmDeleteDraft}
          disabled={isDeletingDraft}
          className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500 transition-colors shadow-lg shadow-rose-600/30 disabled:opacity-50"
        >
          {isDeletingDraft ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
          <span>{isDeletingDraft ? 'Deleting...' : 'Delete Draft'}</span>
        </button>
      </div>
    </Modal>
  );
}
