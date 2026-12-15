import { useState, useEffect, type FormEvent } from 'react';
import {
  X,
  Key,
  ShieldCheck,
  Sparkles,
  Copy,
  Check,
  AlertCircle,
  ExternalLink,
  Radio,
  Eye,
  EyeOff,
  Lock,
  Zap,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: 'nip07' | 'nsec' | 'register' | 'bunker';
}

export function AuthModal({ isOpen, onClose, initialTab = 'nip07' }: AuthModalProps) {
  const {
    loginWithExtension,
    loginWithNsec,
    registerWithGeneratedKey,
    loginWithBunker,
    bunkerAuthUrl,
    isLoading,
    error,
    clearError,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<'nip07' | 'nsec' | 'register' | 'bunker'>(initialTab);
  const [nsecInput, setNsecInput] = useState('');
  const [showNsec, setShowNsec] = useState(false);
  const [bunkerInput, setBunkerInput] = useState('');
  const [generatedCreds, setGeneratedCreds] = useState<{ nsec: string; npub: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<'nsec' | 'npub' | null>(null);
  const [hasBackedUp, setHasBackedUp] = useState(false);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
    clearError();
  }, [initialTab, isOpen, clearError]);

  if (!isOpen) return null;

  const handleExtensionLogin = async () => {
    const success = await loginWithExtension();
    if (success) onClose();
  };

  const handleNsecLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (!nsecInput.trim()) return;
    const success = await loginWithNsec(nsecInput.trim());
    if (success) onClose();
  };

  const handleGenerateAccount = async () => {
    try {
      const creds = await registerWithGeneratedKey();
      setGeneratedCreds(creds);
    } catch {
      // error handled in context
    }
  };

  const handleBunkerLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (!bunkerInput.trim()) return;
    const success = await loginWithBunker(bunkerInput.trim());
    if (success) onClose();
  };

  const copyToClipboard = (text: string, type: 'nsec' | 'npub') => {
    navigator.clipboard.writeText(text);
    setCopiedKey(type);
    setTimeout(() => setCopiedKey(null), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-lg rounded-xl border border-[var(--color-rule)] bg-[var(--color-paper-2)] p-6 shadow-2xl sm:p-8">
        {/* Header */}
        <div className="flex items-center justify-between pb-5 border-b border-[var(--color-rule)]">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-lg bg-[var(--color-paper)] border border-[var(--color-rule)] text-[var(--color-accent)]">
              <Key className="size-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[var(--color-ink)]">Nostr Authentication</h2>
              <p className="text-xs text-[var(--color-ink-2)]">Decentralized, passwordless cryptographic sign-in</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--color-ink-3)] transition-colors hover:bg-[var(--color-paper)] hover:text-[var(--color-ink)]"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Tab Selection */}
        <div className="mt-5 grid grid-cols-4 gap-1 rounded-lg bg-[var(--color-paper)] p-1 border border-[var(--color-rule)]">
          <button
            onClick={() => {
              setActiveTab('nip07');
              clearError();
            }}
            className={`rounded-md py-2 text-xs font-semibold font-mono transition-all ${
              activeTab === 'nip07'
                ? 'bg-[var(--color-paper-2)] text-[var(--color-accent)] border border-[var(--color-rule)] shadow-sm'
                : 'text-[var(--color-ink-2)] hover:text-[var(--color-ink)]'
            }`}
          >
            Extension
          </button>
          <button
            onClick={() => {
              setActiveTab('nsec');
              clearError();
            }}
            className={`rounded-md py-2 text-xs font-semibold font-mono transition-all ${
              activeTab === 'nsec'
                ? 'bg-[var(--color-paper-2)] text-[var(--color-accent)] border border-[var(--color-rule)] shadow-sm'
                : 'text-[var(--color-ink-2)] hover:text-[var(--color-ink)]'
            }`}
          >
            Secret Key
          </button>
          <button
            onClick={() => {
              setActiveTab('register');
              clearError();
            }}
            className={`rounded-md py-2 text-xs font-semibold font-mono transition-all ${
              activeTab === 'register'
                ? 'bg-[var(--color-paper-2)] text-[var(--color-accent)] border border-[var(--color-rule)] shadow-sm'
                : 'text-[var(--color-ink-2)] hover:text-[var(--color-ink)]'
            }`}
          >
            New Keypair
          </button>
          <button
            onClick={() => {
              setActiveTab('bunker');
              clearError();
            }}
            className={`rounded-md py-2 text-xs font-semibold font-mono transition-all ${
              activeTab === 'bunker'
                ? 'bg-[var(--color-paper-2)] text-[var(--color-accent)] border border-[var(--color-rule)] shadow-sm'
                : 'text-[var(--color-ink-2)] hover:text-[var(--color-ink)]'
            }`}
          >
            NIP-46
          </button>
        </div>

        {/* Error Alert */}
        {error && (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-[var(--color-error)]/40 bg-[var(--color-error)]/10 p-3 text-xs text-rose-300">
            <AlertCircle className="size-4 shrink-0 mt-0.5 text-rose-400" />
            <div className="flex-1">{error}</div>
          </div>
        )}

        {/* Tab 1: Extension Login */}
        {activeTab === 'nip07' && (
          <div className="mt-6 space-y-4">
            <div className="rounded-lg border border-[var(--color-rule)] bg-[var(--color-paper)] p-4 text-center">
              <ShieldCheck className="mx-auto size-9 text-[var(--color-success)] mb-2" />
              <h3 className="font-semibold text-[var(--color-ink)] text-sm">NIP-07 Browser Extension</h3>
              <p className="mt-1 text-xs text-[var(--color-ink-2)]">
                Sign in securely with Alby, nos2x, Amber, or any NIP-07 compatible Nostr browser extension.
              </p>
            </div>

            <button
              onClick={handleExtensionLogin}
              disabled={isLoading}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-[var(--color-accent)] py-3 text-xs font-bold text-[var(--color-accent-ink)] transition-all hover:bg-[var(--color-accent-hover)] active:translate-y-px disabled:opacity-50"
            >
              <Zap className="size-4 fill-[var(--color-accent-ink)]" />
              <span>{isLoading ? 'Connecting Extension...' : 'Connect with Extension'}</span>
            </button>

            <div className="text-center">
              <a
                href="https://getalby.com"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs text-[var(--color-accent)] hover:underline"
              >
                <span>Don&apos;t have a Nostr extension? Get Alby</span>
                <ExternalLink className="size-3" />
              </a>
            </div>
          </div>
        )}

        {/* Tab 2: Secret Key (nsec) Login */}
        {activeTab === 'nsec' && (
          <form onSubmit={handleNsecLogin} className="mt-6 space-y-4">
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
              <span className="font-bold">Security Recommendation:</span> Prefer a{' '}
              <button
                type="button"
                onClick={() => {
                  setActiveTab('nip07');
                  clearError();
                }}
                className="underline font-semibold text-[var(--color-accent)] hover:text-amber-100"
              >
                NIP-07 Browser Extension
              </button>{' '}
              or{' '}
              <button
                type="button"
                onClick={() => {
                  setActiveTab('bunker');
                  clearError();
                }}
                className="underline font-semibold text-[var(--color-accent)] hover:text-amber-100"
              >
                NIP-46 Bunker
              </button>{' '}
              so your raw <code className="font-mono">nsec</code> never enters a browser tab.
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--color-ink)] mb-1.5 font-mono">
                Nostr Secret Key (<span className="text-[var(--color-accent)]">nsec1...</span> or 64-char Hex)
              </label>
              <div className="relative">
                <input
                  type={showNsec ? 'text' : 'password'}
                  value={nsecInput}
                  onChange={(e) => setNsecInput(e.target.value)}
                  placeholder="nsec1xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                  className="w-full rounded-lg border border-[var(--color-rule)] bg-[var(--color-paper)] px-3.5 py-2.5 pr-10 text-xs font-mono text-[var(--color-ink)] placeholder-[var(--color-ink-3)] focus:border-[var(--color-accent)] focus:outline-none"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowNsec(!showNsec)}
                  className="absolute right-3 top-2.5 text-[var(--color-ink-3)] hover:text-[var(--color-ink)]"
                >
                  {showNsec ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-[var(--color-ink-3)]">
                Your key is encrypted with a non-extractable WebCrypto AES-GCM key for this browser tab only and wiped on sign-out.
              </p>
            </div>

            <button
              type="submit"
              disabled={isLoading || !nsecInput.trim()}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-[var(--color-accent)] py-3 text-xs font-bold text-[var(--color-accent-ink)] transition-all hover:bg-[var(--color-accent-hover)] active:translate-y-px disabled:opacity-50"
            >
              <Lock className="size-4" />
              <span>{isLoading ? 'Verifying & Signing In...' : 'Log In with Secret Key'}</span>
            </button>
          </form>
        )}

        {/* Tab 3: Create New Account (Register) */}
        {activeTab === 'register' && (
          <div className="mt-6 space-y-4">
            {!generatedCreds ? (
              <div className="space-y-4 text-center">
                <div className="rounded-lg border border-[var(--color-rule)] bg-[var(--color-paper)] p-5">
                  <Sparkles className="mx-auto size-9 text-[var(--color-accent)] mb-2" />
                  <h3 className="font-semibold text-[var(--color-ink)] text-sm">Generate Nostr Keypair</h3>
                  <p className="mt-1 text-xs text-[var(--color-ink-2)]">
                    Generates a cryptographic keypair locally. You own your public key and subscribers with zero platform lock-in.
                  </p>
                </div>

                <button
                  onClick={handleGenerateAccount}
                  disabled={isLoading}
                  className="w-full flex items-center justify-center gap-2 rounded-lg bg-[var(--color-accent)] py-3 text-xs font-bold text-[var(--color-accent-ink)] transition-all hover:bg-[var(--color-accent-hover)] active:translate-y-px disabled:opacity-50"
                >
                  <Key className="size-4" />
                  <span>{isLoading ? 'Generating Keypair...' : 'Generate New Keypair'}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-lg border border-[var(--color-accent)]/40 bg-[var(--color-accent)]/10 p-3.5 text-xs text-amber-200">
                  <span className="font-bold">⚠️ Backup Required:</span> Copy and save your secret key (<code className="font-mono">nsec</code>) safely. It cannot be recovered if lost!
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--color-ink-2)] mb-1 font-mono">
                      Public Key (npub - Shareable)
                    </label>
                    <div className="flex items-center gap-2 rounded-lg border border-[var(--color-rule)] bg-[var(--color-paper)] p-2.5">
                      <span className="flex-1 truncate font-mono text-xs text-[var(--color-ink)]">
                        {generatedCreds.npub}
                      </span>
                      <button
                        onClick={() => copyToClipboard(generatedCreds.npub, 'npub')}
                        className="rounded bg-[var(--color-paper-2)] p-1.5 text-[var(--color-ink-2)] hover:text-[var(--color-ink)]"
                      >
                        {copiedKey === 'npub' ? <Check className="size-3.5 text-[var(--color-success)]" /> : <Copy className="size-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--color-ink-2)] mb-1 font-mono">
                      Secret Key (nsec - Keep Private!)
                    </label>
                    <div className="flex items-center gap-2 rounded-lg border border-[var(--color-accent)]/50 bg-[var(--color-paper)] p-2.5">
                      <span className="flex-1 truncate font-mono text-xs text-[var(--color-accent)]">
                        {generatedCreds.nsec}
                      </span>
                      <button
                        onClick={() => copyToClipboard(generatedCreds.nsec, 'nsec')}
                        className="rounded bg-[var(--color-paper-2)] p-1.5 text-[var(--color-accent)] hover:text-white"
                      >
                        {copiedKey === 'nsec' ? <Check className="size-3.5 text-[var(--color-success)]" /> : <Copy className="size-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    id="backupConfirm"
                    checked={hasBackedUp}
                    onChange={(e) => setHasBackedUp(e.target.checked)}
                    className="size-4 rounded border-[var(--color-rule)] bg-[var(--color-paper)] text-[var(--color-accent)] focus:ring-[var(--color-accent)]"
                  />
                  <label htmlFor="backupConfirm" className="text-xs text-[var(--color-ink-2)] cursor-pointer">
                    I have safely backed up my secret key (<code className="font-mono text-[var(--color-accent)]">nsec</code>)
                  </label>
                </div>

                <button
                  onClick={onClose}
                  disabled={!hasBackedUp}
                  className="w-full flex items-center justify-center gap-2 rounded-lg bg-[var(--color-accent)] py-3 text-xs font-bold text-[var(--color-accent-ink)] transition-all hover:bg-[var(--color-accent-hover)] active:translate-y-px disabled:opacity-40"
                >
                  <span>Enter Dashboard</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Tab 4: NIP-46 Bunker */}
        {activeTab === 'bunker' && (
          <form onSubmit={handleBunkerLogin} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[var(--color-ink)] mb-1.5 font-mono">
                NIP-46 Nostr Connect URI
              </label>
              <input
                type="text"
                value={bunkerInput}
                onChange={(e) => setBunkerInput(e.target.value)}
                placeholder="bunker://... or nostrconnect://..."
                className="w-full rounded-lg border border-[var(--color-rule)] bg-[var(--color-paper)] px-3.5 py-2.5 text-xs font-mono text-[var(--color-ink)] placeholder-[var(--color-ink-3)] focus:border-[var(--color-accent)] focus:outline-none"
                required
              />
              <p className="mt-1.5 text-[11px] text-[var(--color-ink-3)]">
                Connect via remote signer Bunker (Amber, nsec.app, Coracle).
              </p>
            </div>

            {bunkerAuthUrl && (
              <div className="flex items-start gap-2.5 rounded-lg border border-[var(--color-accent)]/40 bg-[var(--color-accent)]/10 p-3 text-xs text-[var(--color-ink)]">
                <ExternalLink className="size-4 shrink-0 mt-0.5 text-[var(--color-accent)]" />
                <div className="flex-1 space-y-2">
                  <p>Your bunker needs approval. Open it to approve this login, then return here.</p>
                  <a
                    href={bunkerAuthUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-bold text-[var(--color-accent)] underline underline-offset-2"
                  >
                    Open to approve
                  </a>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isLoading || !bunkerInput.trim()}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-[var(--color-accent)] py-3 text-xs font-bold text-[var(--color-accent-ink)] transition-all hover:bg-[var(--color-accent-hover)] active:translate-y-px disabled:opacity-50"
            >
              <Radio className="size-4" />
              <span>{isLoading ? 'Connecting to Bunker...' : 'Connect via Bunker'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
