import { AlertCircle, Check } from 'lucide-react';
import type { StatusMessage } from './useNostrActivity';

interface StatusNoticeProps {
  message: StatusMessage;
}

/** Inline success or error notice shared by the ingestion and synthesis panels. */
export function StatusNotice({ message }: StatusNoticeProps) {
  const isSuccess = message.type === 'success';
  return (
    <div
      className={`flex items-start gap-2 rounded-xl p-3 text-xs ${
        isSuccess
          ? 'border border-success/30 bg-success/10 text-success-300'
          : 'border border-error/30 bg-error/10 text-error-300'
      }`}
    >
      {isSuccess ? <Check className="size-4 shrink-0 mt-0.5" /> : <AlertCircle className="size-4 shrink-0 mt-0.5" />}
      <span className="leading-relaxed">{message.text}</span>
    </div>
  );
}
