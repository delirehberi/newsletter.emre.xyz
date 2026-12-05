import { useState } from 'react';
import { Radio, Zap, LayoutDashboard, Menu, X, ArrowUpRight, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

interface NavbarProps {
  onOpenAuth: (tab?: 'nip07' | 'nsec' | 'register' | 'bunker') => void;
  onGoToDashboard?: () => void;
}

export function Navbar({ onOpenAuth, onGoToDashboard }: NavbarProps) {
  const { isAuthenticated, balanceCredits } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[var(--color-rule)] bg-[var(--color-paper)]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Brand with Protocol Badge */}
        <div className="flex items-center gap-4">
          <a href="/" className="flex items-center gap-2.5 group">
            <div className="flex size-9 items-center justify-center rounded-lg bg-[var(--color-paper-2)] border border-[var(--color-rule)] text-[var(--color-accent)] shadow-sm transition-colors group-hover:border-[var(--color-accent)]">
              <Radio className="size-4.5" />
            </div>
            <div className="flex flex-col">
              <span className="text-base font-bold tracking-tight text-[var(--color-ink)] flex items-center gap-1.5">
                Nostr<span className="text-[var(--color-accent)]">Letter</span>
              </span>
            </div>
          </a>

          <div className="hidden lg:flex items-center gap-1.5 rounded-full border border-[var(--color-rule)] bg-[var(--color-paper-2)] px-2.5 py-0.5 text-[11px] font-mono text-[var(--color-ink-2)]">
            <span className="size-1.5 rounded-full bg-[var(--color-success)] animate-pulse" />
            <span>NIP-98 Authenticated</span>
          </div>
        </div>

        {/* Center Nav Links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[var(--color-ink-2)]">
          <a
            href="#features"
            className="transition-colors hover:text-[var(--color-ink)] focus-visible:text-[var(--color-ink)]"
          >
            Capabilities
          </a>
          <a
            href="#synthesis"
            className="transition-colors hover:text-[var(--color-ink)] focus-visible:text-[var(--color-ink)]"
          >
            AI Engine
          </a>
          <a
            href="#templates"
            className="transition-colors hover:text-[var(--color-ink)] focus-visible:text-[var(--color-ink)]"
          >
            Templates
          </a>
          <a
            href="#pricing"
            className="transition-colors hover:text-[var(--color-ink)] focus-visible:text-[var(--color-ink)]"
          >
            Sat Pricing
          </a>
          <a
            href="https://github.com/delirehberi/nostr-newsletter"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[var(--color-ink-3)] transition-colors hover:text-[var(--color-ink)]"
          >
            <span>GitHub</span>
            <ArrowUpRight className="size-3" />
          </a>
        </nav>

        {/* Right CTA Area */}
        <div className="flex items-center gap-3">
          {isAuthenticated ? (
            <div className="flex items-center gap-3">
              <div className="hidden sm:flex items-center gap-2 rounded-lg border border-[var(--color-rule)] bg-[var(--color-paper-2)] px-3 py-1.5 text-xs font-mono font-medium text-[var(--color-accent)]">
                <Zap className="size-3.5 fill-[var(--color-accent)]" />
                <span>{balanceCredits.toLocaleString()} sats credit</span>
              </div>

              <button
                onClick={onGoToDashboard}
                className="inline-flex items-center gap-2 rounded-lg bg-[var(--color-accent)] px-4 py-2 text-xs font-bold text-[var(--color-accent-ink)] transition-all hover:bg-[var(--color-accent-hover)] active:translate-y-px"
              >
                <LayoutDashboard className="size-4" />
                <span>Open Dashboard</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              <button
                onClick={() => onOpenAuth('register')}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-rule)] bg-[var(--color-paper-2)] px-3.5 py-1.5 text-xs font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-paper-3)] hover:border-[var(--color-ink-3)] active:translate-y-px"
              >
                <ShieldCheck className="size-3.5 text-[var(--color-ink-2)]" />
                <span>New Account</span>
              </button>

              <button
                onClick={() => onOpenAuth('nip07')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-accent)] px-4 py-2 text-xs font-bold text-[var(--color-accent-ink)] transition-all hover:bg-[var(--color-accent-hover)] active:translate-y-px shadow-sm"
              >
                <Zap className="size-3.5 fill-[var(--color-accent-ink)]" />
                <span>Connect Nostr</span>
              </button>
            </div>
          )}

          {/* Mobile menu button */}
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="rounded-lg border border-[var(--color-rule)] p-2 text-[var(--color-ink-2)] hover:bg-[var(--color-paper-2)] md:hidden"
            aria-label="Toggle Menu"
          >
            {mobileMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileMenuOpen && (
        <div className="border-b border-[var(--color-rule)] bg-[var(--color-paper)] p-4 md:hidden">
          <nav className="flex flex-col gap-3 text-sm font-medium text-[var(--color-ink-2)]">
            <a
              href="#features"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1 hover:text-[var(--color-ink)]"
            >
              Capabilities
            </a>
            <a
              href="#synthesis"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1 hover:text-[var(--color-ink)]"
            >
              AI Engine
            </a>
            <a
              href="#templates"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1 hover:text-[var(--color-ink)]"
            >
              Templates
            </a>
            <a
              href="#pricing"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1 hover:text-[var(--color-ink)]"
            >
              Sat Pricing
            </a>
            <div className="pt-2 border-t border-[var(--color-rule)] flex flex-col gap-2">
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAuth('nip07');
                }}
                className="w-full text-center rounded-lg bg-[var(--color-accent)] py-2.5 text-xs font-bold text-[var(--color-accent-ink)]"
              >
                Connect with Nostr
              </button>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
