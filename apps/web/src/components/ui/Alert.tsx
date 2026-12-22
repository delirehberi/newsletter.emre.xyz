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
          ? 'border border-success/30 bg-success/10 text-success-300'
          : 'border border-error/30 bg-error/10 text-error-300'
      }`}
    >
      <div className="flex items-center gap-2">
        {isSuccess ? <Check className="size-4 shrink-0" /> : <AlertCircle className="size-4 shrink-0" />}
        <span>{children}</span>
      </div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label={DISMISS_LABEL} className="text-fg-muted hover:text-white">
          <X className="size-4" />
        </button>
      )}
    </div>
  );
}
