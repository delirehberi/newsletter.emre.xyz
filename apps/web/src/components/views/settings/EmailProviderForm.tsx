import { useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import type { UserEmailProvider } from '../../../lib/api';
import { PROVIDER_DRIVER_OPTIONS } from './emailProviderOptions';
import type { SettingsStatus } from './useEmailProviders';

interface EmailProviderFormProps {
  onStatus: (status: SettingsStatus | null) => void;
  onSaved: () => void;
}

const SAVE_SUCCESS_MESSAGE =
  'Email provider saved as unverified. Click "Verify" on the key below before using it for campaigns, test sends, or subscribe confirmations.';
const SAVE_FALLBACK_MESSAGE = 'Failed to configure provider';

export function EmailProviderForm({ onStatus, onSaved }: EmailProviderFormProps) {
  const { client } = useAuth();

  const [selectedDriver, setSelectedDriver] = useState<UserEmailProvider>('resend');
  const [apiKey, setApiKey] = useState<string>('');
  const [fromName, setFromName] = useState<string>('');
  const [fromEmail, setFromEmail] = useState<string>('');
  const [replyTo, setReplyTo] = useState<string>('');
  const [isDefaultDriver, setIsDefaultDriver] = useState<boolean>(true);
  const [isSavingDriver, setIsSavingDriver] = useState<boolean>(false);

  const handleSaveProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKey.trim()) return;

    setIsSavingDriver(true);
    onStatus(null);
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

      if (!res.success) {
        throw new Error(res.error || SAVE_FALLBACK_MESSAGE);
      }
      setApiKey('');
      setFromName('');
      setFromEmail('');
      setReplyTo('');
      onStatus({ tone: 'success', text: SAVE_SUCCESS_MESSAGE });
      onSaved();
    } catch (err) {
      onStatus({ tone: 'error', text: (err as Error).message });
    } finally {
      setIsSavingDriver(false);
    }
  };

  return (
    <form onSubmit={handleSaveProvider} className="rounded-xl border border-line bg-app p-4 space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-semibold text-fg-body mb-1">
            Provider Driver *
          </label>
          <select
            value={selectedDriver}
            onChange={(e) => setSelectedDriver(e.target.value as UserEmailProvider)}
            className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-xs text-white focus:border-brand focus:outline-none"
          >
            {PROVIDER_DRIVER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-fg-body mb-1">
            API Key / Secret Token *
          </label>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="re_xxxxxxxxxxxxxx"
            className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-xs font-mono text-white placeholder-fg-faint focus:border-brand focus:outline-none"
            required
          />
        </div>
      </div>

      {/* Sender Identity Section */}
      <div className="rounded-xl border border-line/80 bg-surface/40 p-3.5 space-y-3">
        <div className="text-xs font-bold text-white flex items-center gap-1.5">
          <span>Sender Identity (From Email Configuration)</span>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="block text-[11px] font-medium text-fg-muted mb-1">
              Sender / From Name
            </label>
            <input
              type="text"
              value={fromName}
              onChange={(e) => setFromName(e.target.value)}
              placeholder="Nostr Digest"
              className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-white placeholder-fg-faint focus:border-brand focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-fg-muted mb-1">
              From Email Address *
            </label>
            <input
              type="email"
              value={fromEmail}
              onChange={(e) => setFromEmail(e.target.value)}
              placeholder="newsletter@yourdomain.com"
              className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-white placeholder-fg-faint focus:border-brand focus:outline-none"
              required
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-fg-muted mb-1">
              Reply-To Email (Optional)
            </label>
            <input
              type="email"
              value={replyTo}
              onChange={(e) => setReplyTo(e.target.value)}
              placeholder="contact@yourdomain.com"
              className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-white placeholder-fg-faint focus:border-brand focus:outline-none"
            />
          </div>
        </div>

        <p className="text-[11px] text-fg-muted leading-relaxed">
          {selectedDriver === 'resend' ? (
            <span>
              💡 <strong>Resend Tip:</strong> Your From Email domain must be verified in your{' '}
              <a href="https://resend.com/domains" target="_blank" rel="noreferrer" className="text-brand-text underline hover:text-brand-soft">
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
        <label className="flex items-center gap-2 text-xs text-fg-body cursor-pointer">
          <input
            type="checkbox"
            checked={isDefaultDriver}
            onChange={(e) => setIsDefaultDriver(e.target.checked)}
            className="size-3.5 rounded border-line-strong bg-surface text-brand-strong focus:ring-brand"
          />
          <span>Set as default delivery driver</span>
        </label>

        <button
          type="submit"
          disabled={isSavingDriver || !apiKey.trim() || !fromEmail.trim()}
          className="rounded-xl bg-brand-strong px-4 py-2 text-xs font-semibold text-white hover:bg-brand disabled:opacity-50 transition-colors"
        >
          {isSavingDriver ? 'Saving & Encrypting...' : 'Save Driver Key'}
        </button>
      </div>
    </form>
  );
}
