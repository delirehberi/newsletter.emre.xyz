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
          ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
          : 'border border-rose-500/30 bg-rose-500/10 text-rose-300'
      }`}
    >
      {isSuccess ? <Check className="size-4 shrink-0 mt-0.5" /> : <AlertCircle className="size-4 shrink-0 mt-0.5" />}
      <span className="leading-relaxed">{message.text}</span>
    </div>
  );
}
