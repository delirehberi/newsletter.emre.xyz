import { Modal } from './Modal';

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

const CANCEL_LABEL = 'Cancel';
const CANCEL_BUTTON_CLASSES =
  'rounded-xl border border-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white';
const CONFIRM_BUTTON_CLASSES =
  'rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500';

export function ConfirmDialog({ title, message, confirmLabel, onConfirm, onCancel }: ConfirmDialogProps) {
  return (
    <Modal title={title} onClose={onCancel}>
      <p className="mt-4 text-xs text-slate-300">{message}</p>
      <div className="mt-6 flex justify-end gap-3">
        <button type="button" onClick={onCancel} className={CANCEL_BUTTON_CLASSES}>
          {CANCEL_LABEL}
        </button>
        <button type="button" onClick={onConfirm} className={CONFIRM_BUTTON_CLASSES}>
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
