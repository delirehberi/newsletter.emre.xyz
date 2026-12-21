import type { ReactNode } from 'react';
import { AlertCircle, Check, X } from 'lucide-react';

export type AlertTone = 'success' | 'error';

interface AlertProps {
  tone: AlertTone;
  children: ReactNode;
  onDismiss?: () => void;
}

const DISMISS_LABEL = 'Dismiss message';

export function Alert({ tone, children, onDismiss }: AlertProps) {
  const isSuccess = tone === 'success';

  return (
    <div
      role={isSuccess ? 'status' : 'alert'}
      className={`flex items-center justify-between gap-2 rounded-xl p-3 text-xs ${
        isSuccess
          ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
          : 'border border-rose-500/30 bg-rose-500/10 text-rose-300'
      }`}
    >
      <div className="flex items-center gap-2">
        {isSuccess ? <Check className="size-4 shrink-0" /> : <AlertCircle className="size-4 shrink-0" />}
        <span>{children}</span>
      </div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label={DISMISS_LABEL} className="text-slate-400 hover:text-white">
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}
