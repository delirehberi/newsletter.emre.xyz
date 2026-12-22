import type { ReactNode } from 'react';

export type StatusTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const TONE_CLASSES: Record<StatusTone, string> = {
  success: 'bg-success/10 border-success/20 text-success-400',
  warning: 'bg-warning/10 border-warning/20 text-warning-400',
  danger: 'bg-error/10 border-error/20 text-error-400',
  info: 'bg-info/10 border-info/20 text-info-400',
  neutral: 'bg-fg-subtle/10 border-fg-subtle/20 text-fg-muted',
};

interface StatusBadgeProps {
  tone: StatusTone;
  children: ReactNode;
}

export function StatusBadge({ tone, children }: StatusBadgeProps) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${TONE_CLASSES[tone]}`}>
      {children}
    </span>
  );
}
