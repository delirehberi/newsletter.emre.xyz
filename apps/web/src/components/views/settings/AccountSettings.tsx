import { Shield } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';

export function AccountSettings() {
  const { pubkey, npub, profile, authMethod, logout } = useAuth();

  return (
    <div className="rounded-2xl border border-line bg-surface/60 p-6 space-y-4">
      <div className="flex items-center gap-2.5">
        <div className="flex size-9 items-center justify-center rounded-xl bg-brand/10 text-brand-text border border-brand/20">
          <Shield className="size-4.5" />
        </div>
        <div>
          <h3 className="font-bold text-white text-base">Security Vault & Session</h3>
          <p className="text-xs text-fg-muted">
            Active cryptographic keys and session isolation.
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-app p-4 space-y-3 text-xs">
        {profile?.displayName && (
          <div>
            <span className="text-fg-subtle">Display Name:</span>
            <div className="font-semibold text-white mt-0.5">{profile.displayName}</div>
          </div>
        )}
        {profile?.nip05 && (
          <div>
            <span className="text-fg-subtle">NIP-05 Identifier:</span>
            <div className="font-mono text-success-400 mt-0.5 flex items-center gap-1.5">
              <span>✓</span>
              <span>{profile.nip05}</span>
            </div>
          </div>
        )}
        <div>
          <span className="text-fg-subtle">Public Key (npub):</span>
          <div className="font-mono text-brand-soft mt-0.5 break-all">{npub}</div>
        </div>
        <div>
          <span className="text-fg-subtle">Public Key (Hex):</span>
          <div className="font-mono text-fg-body mt-0.5 break-all">{pubkey}</div>
        </div>
        <div>
          <span className="text-fg-subtle">Authentication Method:</span>
          <div className="font-semibold text-white mt-0.5 capitalize">{authMethod || 'Active'}</div>
        </div>
      </div>

      <div className="pt-2 flex justify-end">
        <button
          onClick={logout}
          className="rounded-xl border border-error/30 bg-error/10 px-4 py-2 text-xs font-semibold text-error-300 hover:bg-error/20 transition-colors"
        >
          Log out
        </button>
      </div>
    </div>
  );
}
