import { useState } from 'react';
import { AlertCircle, Mail } from 'lucide-react';
import { isSendableProviderKey, type ProviderItem } from '../../../lib/api';
import { Alert } from '../../ui/Alert';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { EditProviderModal } from '../EditProviderModal';
import { EmailProviderForm } from './EmailProviderForm';
import { EmailProviderList } from './EmailProviderList';
import { useEmailProviders, type SettingsStatus } from './useEmailProviders';

export function EmailDeliverySettings() {
  const [statusMessage, setStatusMessage] = useState<SettingsStatus | null>(null);
  const [providerIdPendingDelete, setProviderIdPendingDelete] = useState<string | null>(null);
  const [editingProvider, setEditingProvider] = useState<ProviderItem | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState<boolean>(false);

  const {
    providers,
    providersLoadError,
    reloadProviders,
    verifyProvider,
    deleteProvider,
    verifyingId,
    deletingId,
  } = useEmailProviders(setStatusMessage);

  const hasNonSendableProvider = providers.some((p) => !isSendableProviderKey(p));

  const handleEditProvider = (provider: ProviderItem) => {
    setEditingProvider(provider);
    setIsEditModalOpen(true);
  };

  const handleConfirmDelete = (id: string) => {
    setProviderIdPendingDelete(null);
    deleteProvider(id);
  };

  return (
    <div className="space-y-6">
      {statusMessage && <Alert tone={statusMessage.tone}>{statusMessage.text}</Alert>}

      <div className="rounded-2xl border border-line bg-surface/60 p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-xl bg-brand/10 text-brand-text border border-brand/20">
            <Mail className="size-4.5" />
          </div>
          <div>
            <h3 className="font-bold text-white text-base">Email Delivery Drivers</h3>
            <p className="text-xs text-fg-muted">
              Encrypted at rest with AES-256-GCM. Connect Resend or Mailchimp to send from your own domain.
            </p>
          </div>
        </div>

        {/* Verification requirement notice */}
        <div
          className={`flex items-start gap-2.5 rounded-xl p-3.5 text-xs leading-relaxed ${
            hasNonSendableProvider
              ? 'border border-warning/30 bg-warning/10 text-warning-200'
              : 'border border-line bg-app/80 text-fg-body'
          }`}
        >
          <AlertCircle
            className={`size-4 shrink-0 mt-0.5 ${
              hasNonSendableProvider ? 'text-warning-400' : 'text-brand-text'
            }`}
          />
          <div>
            <span className="font-semibold text-white">Verification required before sending:</span>{' '}
            A connected Resend or Mailchimp key must be <strong>Verified</strong> before campaigns, test sends, and double opt-in subscribe confirmations can use it. Changing a key&apos;s <strong>From Email</strong> address or rotating its API key un-verifies it until you verify it again.
          </div>
        </div>

        <EmailProviderList
          providers={providers}
          loadError={providersLoadError}
          verifyingId={verifyingId}
          deletingId={deletingId}
          onRetry={reloadProviders}
          onVerify={verifyProvider}
          onEdit={handleEditProvider}
          onDelete={setProviderIdPendingDelete}
        />

        <EmailProviderForm onStatus={setStatusMessage} onSaved={reloadProviders} />
      </div>

      {providerIdPendingDelete && (
        <ConfirmDialog
          title="Delete provider"
          message="Delete this provider integration?"
          confirmLabel="Delete"
          onConfirm={() => handleConfirmDelete(providerIdPendingDelete)}
          onCancel={() => setProviderIdPendingDelete(null)}
        />
      )}

      <EditProviderModal
        provider={editingProvider}
        isOpen={isEditModalOpen}
        onClose={() => {
          setIsEditModalOpen(false);
          setEditingProvider(null);
        }}
        onSaved={(updated) => {
          setStatusMessage({
            tone: 'success',
            text:
              updated && !updated.verified
                ? 'Provider updated and marked unverified. Click "Verify" before using it for campaigns, test sends, or subscribe confirmations.'
                : 'Email provider configuration updated successfully.',
          });
          reloadProviders();
        }}
      />
    </div>
  );
}
