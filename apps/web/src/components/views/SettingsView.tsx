import { useState, useEffect } from 'react';
import {
  Mail,
  Shield,
  CheckCircle2,
  AlertCircle,
  Trash2,
  Edit2,
  CheckCircle,
  Loader2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  isSendableProviderKey,
  isUserEmailProvider,
  type ApiResponse,
  type ProviderItem,
  type UserEmailProvider,
} from '../../lib/api';
import { EditProviderModal } from './EditProviderModal';

export const PROVIDER_DRIVER_OPTIONS: ReadonlyArray<{
  value: UserEmailProvider;
  label: string;
}> = [
  { value: 'resend', label: 'Resend API (Recommended)' },
  { value: 'mailchimp', label: 'Mailchimp / Mandrill API' },
];

export function resolveDeleteProviderError(res: Pick<ApiResponse, 'error' | 'httpStatus'>): string {
  if (res.error) return res.error;
  if (res.httpStatus === 409) {
    return 'This provider is used by a campaign that has not finished sending. Cancel the campaign first.';
  }
  return 'Failed to delete provider integration.';
}

export function SettingsView() {
  const { client, pubkey, npub, profile, authMethod, logout } = useAuth();

  const [providers, setProviders] = useState<ProviderItem[]>([]);

  // New provider form
  const [selectedDriver, setSelectedDriver] = useState<UserEmailProvider>('resend');
  const [apiKey, setApiKey] = useState<string>('');
  const [fromName, setFromName] = useState<string>('');
  const [fromEmail, setFromEmail] = useState<string>('');
  const [replyTo, setReplyTo] = useState<string>('');
  const [isDefaultDriver, setIsDefaultDriver] = useState<boolean>(true);
  const [isSavingDriver, setIsSavingDriver] = useState<boolean>(false);

  const [editingProvider, setEditingProvider] = useState<ProviderItem | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState<boolean>(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [providersLoadError, setProvidersLoadError] = useState<string | null>(null);

  const loadProviders = async () => {
    try {
      const res = await client.listProviders();
      if (!res.success || !res.data) {
        throw new Error(res.error || 'Failed to load providers');
      }
      setProvidersLoadError(null);
      setProviders(res.data);
    } catch (err) {
      setProvidersLoadError((err as Error).message);
    }
  };

  useEffect(() => {
    loadProviders();
  }, []);

  const handleEditProvider = (provider: ProviderItem) => {
    setEditingProvider(provider);
    setIsEditModalOpen(true);
  };

  const handleVerifyProvider = async (id: string) => {
    setVerifyingId(id);
    setStatusMessage(null);
    try {
      const res = await client.verifyProvider(id);
      if (res.success && res.data?.verified) {
        setStatusMessage({
          type: 'success',
          text: res.data?.message || 'Provider credentials verified successfully against API driver.',
        });
        loadProviders();
      } else {
        throw new Error(res.error || res.data?.message || 'Verification failed. Please check API credentials.');
      }
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setVerifyingId(null);
    }
  };

  const handleSaveProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim()) return;

    setIsSavingDriver(true);
    setStatusMessage(null);
    try {
      const config: { apiKey: string } = { apiKey: apiKey.trim() };
      const res = await client.createProvider({
        provider: selectedDriver,
        config,
        fromName: fromName.trim() || undefined,
        fromEmail: fromEmail.trim() || undefined,
        replyTo: replyTo.trim() || undefined,
        isDefault: isDefaultDriver,
      });

      if (res.success) {
        setApiKey('');
        setFromName('');
        setFromEmail('');
        setReplyTo('');
        setStatusMessage({
          type: 'success',
          text: 'Email provider saved as unverified. Click "Verify" on the key below before using it for campaigns, test sends, or subscribe confirmations.',
        });
        loadProviders();
      } else {
        throw new Error(res.error || 'Failed to configure provider');
      }
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setIsSavingDriver(false);
    }
  };

  const handleDeleteProvider = async (id: string) => {
    if (!confirm('Delete this provider integration?')) return;
    setDeletingId(id);
    setStatusMessage(null);
    try {
      const res = await client.deleteProvider(id);
      if (res.success) {
        setStatusMessage({
          type: 'success',
          text: 'Email provider integration removed.',
        });
        loadProviders();
      } else {
        throw new Error(resolveDeleteProviderError(res));
      }
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setDeletingId(null);
    }
  };

  const hasNonSendableProvider = providers.some((p) => !isSendableProviderKey(p));

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-white">Provider & Security Settings</h1>
        <p className="text-xs text-slate-400">
          Configure email delivery keys, sender identities, and security session credentials.
        </p>
      </div>

      {statusMessage && (
        <div
          role="alert"
          className={`flex items-center gap-2 rounded-xl p-3 text-xs ${
            statusMessage.type === 'success'
              ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 className="size-4 shrink-0" />
          ) : (
            <AlertCircle className="size-4 shrink-0" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Email Delivery Drivers */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-xl bg-purple-500/10 text-purple-400 border border-purple-500/20">
            <Mail className="size-4.5" />
          </div>
          <div>
            <h3 className="font-bold text-white text-base">Email Delivery Drivers</h3>
            <p className="text-xs text-slate-400">
              Encrypted at rest with AES-256-GCM. Connect Resend or Mailchimp to send from your own domain.
            </p>
          </div>
        </div>

        {/* Verification requirement notice */}
        <div
          className={`flex items-start gap-2.5 rounded-xl p-3.5 text-xs leading-relaxed ${
            hasNonSendableProvider
              ? 'border border-amber-500/30 bg-amber-500/10 text-amber-200'
              : 'border border-slate-800 bg-slate-950/80 text-slate-300'
          }`}
        >
          <AlertCircle
            className={`size-4 shrink-0 mt-0.5 ${
              hasNonSendableProvider ? 'text-amber-400' : 'text-purple-400'
            }`}
          />
          <div>
            <span className="font-semibold text-white">Verification required before sending:</span>{' '}
            A connected Resend or Mailchimp key must be <strong>Verified</strong> before campaigns, test sends, and double opt-in subscribe confirmations can use it. Changing a key&apos;s <strong>From Email</strong> address or rotating its API key un-verifies it until you verify it again.
          </div>
        </div>

        {/* Existing Configured Providers */}
        <div className="space-y-2">
          {providersLoadError ? (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300"
            >
              <span>Email providers could not be loaded: {providersLoadError}</span>
              <button
                type="button"
                onClick={() => loadProviders()}
                className="shrink-0 rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-500/20"
              >
                Retry
              </button>
            </div>
          ) : providers.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs text-slate-500 text-center">
              No custom email delivery drivers configured yet. Add and verify your Resend or Mailchimp credentials below, or leave empty to send with built-in platform delivery.
            </div>
          ) : (
            providers.map((p) => {
              const supported = isUserEmailProvider(p.provider);
              return (
                <div
                  key={p.id}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 p-3.5 text-xs gap-3"
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-bold text-white uppercase">{p.provider.replace('_', ' ')}</span>
                    {p.isDefault && (
                      <span className="rounded-full bg-purple-500/10 border border-purple-500/20 px-2 py-0.5 text-[10px] font-semibold text-purple-300">
                        Default Driver
                      </span>
                    )}
                    {!supported ? (
                      <span className="rounded-full bg-rose-500/10 border border-rose-500/30 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                        Unsupported — reconnect with Resend or Mailchimp
                      </span>
                    ) : p.verified ? (
                      <span className="rounded-full bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                        Verified
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                        Unverified — click Verify to enable sending
                      </span>
                    )}
                    {p.fromEmail && (
                      <span className="rounded-lg bg-slate-900 border border-slate-800 px-2 py-0.5 text-[11px] text-slate-300 font-mono">
                        From: {p.fromName ? `${p.fromName} <${p.fromEmail}>` : p.fromEmail}
                      </span>
                    )}
                    {p.replyTo && (
                      <span className="rounded-lg bg-slate-900 border border-slate-800 px-2 py-0.5 text-[11px] text-slate-400 font-mono">
                        Reply-To: {p.replyTo}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {supported && (
                      <>
                        <button
                          onClick={() => handleVerifyProvider(p.id)}
                          disabled={verifyingId === p.id}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-50 transition-colors"
                          title="Test and verify provider credentials and From domain"
                        >
                          {verifyingId === p.id ? (
                            <Loader2 className="size-3 animate-spin text-purple-400" />
                          ) : (
                            <CheckCircle className="size-3 text-emerald-400" />
                          )}
                          <span>{verifyingId === p.id ? 'Verifying...' : 'Verify'}</span>
                        </button>

                        <button
                          onClick={() => handleEditProvider(p)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
                          title="Edit provider configuration"
                        >
                          <Edit2 className="size-3.5" />
                        </button>
                      </>
                    )}

                    <button
                      onClick={() => handleDeleteProvider(p.id)}
                      disabled={deletingId === p.id}
                      className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-50 transition-colors"
                      title="Delete provider"
                    >
                      {deletingId === p.id ? (
                        <Loader2 className="size-3.5 animate-spin text-rose-400" />
                      ) : (
                        <Trash2 className="size-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Add / Update Driver Form */}
        <form onSubmit={handleSaveProvider} className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Provider Driver *
              </label>
              <select
                value={selectedDriver}
                onChange={(e) => setSelectedDriver(e.target.value as UserEmailProvider)}
                className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
              >
                {PROVIDER_DRIVER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                API Key / Secret Token *
              </label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="re_xxxxxxxxxxxxxx"
                className="w-full rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-mono text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none"
                required
              />
            </div>
          </div>

          {/* Sender Identity Section */}
          <div className="rounded-xl border border-slate-800/80 bg-slate-900/40 p-3.5 space-y-3">
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <span>Sender Identity (From Email Configuration)</span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Sender / From Name
                </label>
                <input
                  type="text"
                  value={fromName}
                  onChange={(e) => setFromName(e.target.value)}
                  placeholder="Nostr Digest"
                  className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  From Email Address *
                </label>
                <input
                  type="email"
                  value={fromEmail}
                  onChange={(e) => setFromEmail(e.target.value)}
                  placeholder="newsletter@yourdomain.com"
                  className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">
                  Reply-To Email (Optional)
                </label>
                <input
                  type="email"
                  value={replyTo}
                  onChange={(e) => setReplyTo(e.target.value)}
                  placeholder="contact@yourdomain.com"
                  className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none"
                />
              </div>
            </div>

            <p className="text-[11px] text-slate-400 leading-relaxed">
              {selectedDriver === 'resend' ? (
                <span>
                  💡 <strong>Resend Tip:</strong> Your From Email domain must be verified in your{' '}
                  <a href="https://resend.com/domains" target="_blank" rel="noreferrer" className="text-purple-400 underline hover:text-purple-300">
                    Resend Domains dashboard
                  </a>{' '}
                  with SPF & DKIM records. For testing, you can use <code>onboarding@resend.dev</code>.
                </span>
              ) : (
                <span>
                  💡 <strong>Mandrill Tip:</strong> Ensure SPF/DKIM authentication is configured in your Mandrill sending domains.
                </span>
              )}{' '}
              New keys start unverified — click <strong>Verify</strong> after saving.
            </p>
          </div>

          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isDefaultDriver}
                onChange={(e) => setIsDefaultDriver(e.target.checked)}
                className="size-3.5 rounded border-slate-700 bg-slate-900 text-purple-600 focus:ring-purple-500"
              />
              <span>Set as default delivery driver</span>
            </label>

            <button
              type="submit"
              disabled={isSavingDriver || !apiKey.trim() || !fromEmail.trim()}
              className="rounded-xl bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50 transition-colors"
            >
              {isSavingDriver ? 'Saving & Encrypting...' : 'Save Driver Key'}
            </button>
          </div>
        </form>
      </div>

      {/* Security Vault & Session Inspector */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="flex size-9 items-center justify-center rounded-xl bg-purple-500/10 text-purple-400 border border-purple-500/20">
            <Shield className="size-4.5" />
          </div>
          <div>
            <h3 className="font-bold text-white text-base">Security Vault & Session</h3>
            <p className="text-xs text-slate-400">
              Active cryptographic keys and session isolation.
            </p>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3 text-xs">
          {profile?.displayName && (
            <div>
              <span className="text-slate-500">Display Name:</span>
              <div className="font-semibold text-white mt-0.5">{profile.displayName}</div>
            </div>
          )}
          {profile?.nip05 && (
            <div>
              <span className="text-slate-500">NIP-05 Identifier:</span>
              <div className="font-mono text-emerald-400 mt-0.5 flex items-center gap-1.5">
                <span>✓</span>
                <span>{profile.nip05}</span>
              </div>
            </div>
          )}
          <div>
            <span className="text-slate-500">Public Key (npub):</span>
            <div className="font-mono text-purple-300 mt-0.5 break-all">{npub}</div>
          </div>
          <div>
            <span className="text-slate-500">Public Key (Hex):</span>
            <div className="font-mono text-slate-300 mt-0.5 break-all">{pubkey}</div>
          </div>
          <div>
            <span className="text-slate-500">Authentication Method:</span>
            <div className="font-semibold text-white mt-0.5 capitalize">{authMethod || 'Active'}</div>
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            onClick={logout}
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 transition-colors"
          >
            Clear Session & Disconnect
          </button>
        </div>
      </div>

      {/* Edit Provider Modal */}
      <EditProviderModal
        provider={editingProvider}
        isOpen={isEditModalOpen}
        onClose={() => {
          setIsEditModalOpen(false);
          setEditingProvider(null);
        }}
        onSaved={(updated) => {
          setStatusMessage({
            type: 'success',
            text:
              updated && !updated.verified
                ? 'Provider updated and marked unverified. Click "Verify" before using it for campaigns, test sends, or subscribe confirmations.'
                : 'Email provider configuration updated successfully.',
          });
          loadProviders();
        }}
      />
    </div>
  );
}
