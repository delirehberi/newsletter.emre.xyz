import { useState, useEffect } from 'react';
import {
  X,
  Mail,
  Loader2,
  Key,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { ProviderItem } from '../../lib/api';

interface EditProviderModalProps {
  provider: ProviderItem | null;
  isOpen: boolean;
  onClose: () => void;
  onSaved: (updated?: ProviderItem) => void;
}

export function getProviderTitle(p: string): string {
  switch (p) {
    case 'resend':
      return 'Resend API';
    case 'mailchimp':
      return 'Mailchimp / Mandrill API';
    default:
      return p.replace('_', ' ').toUpperCase();
  }
}

export function willProviderUpdateResetVerification(
  provider: Pick<ProviderItem, 'verified' | 'fromEmail'>,
  nextFromEmail: string,
  nextApiKey: string
): boolean {
  if (!provider.verified) return false;
  const normalizedNextFrom = nextFromEmail.trim().toLowerCase();
  const normalizedCurrentFrom = (provider.fromEmail || '').trim().toLowerCase();
  return normalizedNextFrom !== normalizedCurrentFrom || Boolean(nextApiKey.trim());
}

export function EditProviderModal({
  provider,
  isOpen,
  onClose,
  onSaved,
}: EditProviderModalProps) {
  const { client } = useAuth();

  const [fromName, setFromName] = useState<string>('');
  const [fromEmail, setFromEmail] = useState<string>('');
  const [replyTo, setReplyTo] = useState<string>('');
  const [apiKey, setApiKey] = useState<string>('');
  const [isDefault, setIsDefault] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (provider && isOpen) {
      setFromName(provider.fromName || '');
      setFromEmail(provider.fromEmail || '');
      setReplyTo(provider.replyTo || '');
      setApiKey('');
      setIsDefault(provider.isDefault || false);
      setError(null);
    }
  }, [provider, isOpen]);

  if (!isOpen || !provider) return null;

  const resetsVerification = willProviderUpdateResetVerification(provider, fromEmail, apiKey);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fromEmail.trim()) {
      setError('From Email address is required.');
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      const payload: {
        fromName?: string;
        fromEmail?: string;
        replyTo?: string;
        isDefault?: boolean;
        config?: Record<string, any>;
      } = {
        fromName: fromName.trim() || undefined,
        fromEmail: fromEmail.trim(),
        replyTo: replyTo.trim() || undefined,
        isDefault,
      };

      if (apiKey.trim()) {
        payload.config = { apiKey: apiKey.trim() };
      }

      const res = await client.updateProvider(provider.id, payload);

      if (res.success) {
        onSaved(res.data);
        onClose();
      } else {
        throw new Error(res.error || 'Failed to update provider configuration');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl sm:p-7">
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400">
              <Mail className="size-4.5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                Edit {getProviderTitle(provider.provider)}
              </h2>
              <p className="text-xs text-slate-400">
                Update sender identity, default priority, or rotate encrypted API keys.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <X className="size-5" />
          </button>
        </div>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            <ShieldAlert className="size-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Sender Identity Details */}
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-4 space-y-3.5">
            <div className="text-xs font-bold text-white">Sender Identity Configuration</div>

            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">
                Sender / From Name
              </label>
              <input
                type="text"
                value={fromName}
                onChange={(e) => setFromName(e.target.value)}
                placeholder="e.g. Satoshi Nakamoto"
                className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none"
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
                className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none"
                required
              />
              <p className="mt-1.5 text-[11px] text-slate-400">
                Changing the From Email address marks this key unverified until you verify it again.
              </p>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">
                Reply-To Email Address (Optional)
              </label>
              <input
                type="email"
                value={replyTo}
                onChange={(e) => setReplyTo(e.target.value)}
                placeholder="contact@yourdomain.com"
                className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none"
              />
            </div>
          </div>

          {/* API Key / Secret Rotation */}
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white">
              <Key className="size-3.5 text-purple-400" />
              <span>Rotate API Key / Secret (Optional)</span>
            </div>
            <p className="text-[11px] text-slate-400">
              Leave this blank to keep your existing encrypted credentials. Rotating the API key also requires re-verifying the key before sending.
            </p>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Enter new API key to rotate secrets (re_... / key_...)"
              className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs font-mono text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none"
            />
          </div>

          {resetsVerification && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              <ShieldAlert className="size-4 shrink-0 text-amber-400 mt-0.5" />
              <span>
                Saving these changes will un-verify this key. Click <strong>Verify</strong> afterwards before using it for campaigns, test sends, or subscribe confirmations.
              </span>
            </div>
          )}

          {/* Default Driver Checkbox */}
          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="size-4 rounded border-slate-700 bg-slate-900 text-purple-600 focus:ring-purple-500 cursor-pointer"
              />
              <span>Set as primary default delivery driver</span>
            </label>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-700 hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving || !fromEmail.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50 transition-colors shadow-md shadow-purple-600/30"
            >
              {isSaving && <Loader2 className="size-3.5 animate-spin" />}
              <span>{isSaving ? 'Saving Changes...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
