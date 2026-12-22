import { Edit2, CheckCircle, Loader2, Trash2 } from 'lucide-react';
import { isUserEmailProvider, type ProviderItem } from '../../../lib/api';

interface EmailProviderListProps {
  providers: ProviderItem[];
  loadError: string | null;
  verifyingId: string | null;
  deletingId: string | null;
  onRetry: () => void;
  onVerify: (id: string) => void;
  onEdit: (provider: ProviderItem) => void;
  onDelete: (id: string) => void;
}

interface EmailProviderRowProps {
  provider: ProviderItem;
  isVerifying: boolean;
  isDeleting: boolean;
  onVerify: (id: string) => void;
  onEdit: (provider: ProviderItem) => void;
  onDelete: (id: string) => void;
}

function EmailProviderRow({ provider, isVerifying, isDeleting, onVerify, onEdit, onDelete }: EmailProviderRowProps) {
  const supported = isUserEmailProvider(provider.provider);

  return (
    <div className="flex items-center justify-between rounded-xl border border-line bg-app p-3.5 text-xs gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="font-bold text-white uppercase">{provider.provider.replace('_', ' ')}</span>
        {provider.isDefault && (
          <span className="rounded-full bg-brand/10 border border-brand/20 px-2 py-0.5 text-[10px] font-semibold text-brand-soft">
            Default Driver
          </span>
        )}
        {!supported ? (
          <span className="rounded-full bg-error/10 border border-error/30 px-2 py-0.5 text-[10px] font-semibold text-error-300">
            Unsupported — reconnect with Resend or Mailchimp
          </span>
        ) : provider.verified ? (
          <span className="rounded-full bg-success/10 border border-success/20 px-2 py-0.5 text-[10px] font-semibold text-success-400">
            Verified
          </span>
        ) : (
          <span className="rounded-full bg-warning/10 border border-warning/30 px-2 py-0.5 text-[10px] font-semibold text-warning-300">
            Unverified — click Verify to enable sending
          </span>
        )}
        {provider.fromEmail && (
          <span className="rounded-lg bg-surface border border-line px-2 py-0.5 text-[11px] text-fg-body font-mono">
            From: {provider.fromName ? `${provider.fromName} <${provider.fromEmail}>` : provider.fromEmail}
          </span>
        )}
        {provider.replyTo && (
          <span className="rounded-lg bg-surface border border-line px-2 py-0.5 text-[11px] text-fg-muted font-mono">
            Reply-To: {provider.replyTo}
          </span>
        )}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {supported && (
          <>
            <button
              onClick={() => onVerify(provider.id)}
              disabled={isVerifying}
              className="inline-flex items-center gap-1 rounded-lg border border-line-strong bg-surface px-2 py-1 text-[11px] font-medium text-fg-body hover:bg-raised hover:text-white disabled:opacity-50 transition-colors"
              title="Test and verify provider credentials and From domain"
            >
              {isVerifying ? (
                <Loader2 className="size-3 animate-spin text-brand-text" />
              ) : (
                <CheckCircle className="size-3 text-success-400" />
              )}
              <span>{isVerifying ? 'Verifying...' : 'Verify'}</span>
            </button>

            <button
              onClick={() => onEdit(provider)}
              className="rounded-lg p-1.5 text-fg-muted hover:bg-raised hover:text-white transition-colors"
              title="Edit provider configuration"
            >
              <Edit2 className="size-3.5" />
            </button>
          </>
        )}

        <button
          onClick={() => onDelete(provider.id)}
          disabled={isDeleting}
          className="rounded-lg p-1.5 text-fg-subtle hover:bg-error/10 hover:text-error-400 disabled:opacity-50 transition-colors"
          title="Delete provider"
        >
          {isDeleting ? (
            <Loader2 className="size-3.5 animate-spin text-error-400" />
          ) : (
            <Trash2 className="size-3.5" />
          )}
        </button>
      </div>
    </div>
  );
}

export function EmailProviderList({
  providers,
  loadError,
  verifyingId,
  deletingId,
  onRetry,
  onVerify,
  onEdit,
  onDelete,
}: EmailProviderListProps) {
  if (loadError) {
    return (
      <div
        role="alert"
        className="flex items-center justify-between gap-3 rounded-xl border border-error/30 bg-error/10 p-4 text-xs text-error-300"
      >
        <span>Email providers could not be loaded: {loadError}</span>
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 rounded-lg border border-error/40 px-3 py-1.5 text-xs font-semibold text-error-200 transition-colors hover:bg-error/20"
        >
          Retry
        </button>
      </div>
    );
  }

  if (providers.length === 0) {
    return (
      <div className="rounded-xl border border-line bg-app p-4 text-xs text-fg-subtle text-center">
        No custom email delivery drivers configured yet. Add and verify your Resend or Mailchimp credentials below, or leave empty to send with built-in platform delivery.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {providers.map((provider) => (
        <EmailProviderRow
          key={provider.id}
          provider={provider}
          isVerifying={verifyingId === provider.id}
          isDeleting={deletingId === provider.id}
          onVerify={onVerify}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      ))}
    </div>
  );
}
