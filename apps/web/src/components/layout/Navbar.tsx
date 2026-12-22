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
    <header className="sticky top-0 z-40 w-full border-b border-line bg-app/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        {/* Brand with Protocol Badge */}
        <div className="flex items-center gap-4">
          <a href="/" className="flex items-center gap-2.5 group">
            <div className="flex size-9 items-center justify-center rounded-lg bg-surface border border-line text-brand shadow-sm transition-colors group-hover:border-brand">
              <Radio className="size-4.5" />
            </div>
            <div className="flex flex-col">
              <span className="text-base font-bold tracking-tight text-fg flex items-center gap-1.5">
                Nostr<span className="text-brand">Letter</span>
              </span>
            </div>
          </a>
        </div>

        {/* Center Nav Links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-fg-muted">
          <a
            href="#features"
            className="transition-colors hover:text-fg focus-visible:text-fg"
          >
            Capabilities
          </a>
          <a
            href="#synthesis"
            className="transition-colors hover:text-fg focus-visible:text-fg"
          >
            AI Engine
          </a>
          <a
            href="#templates"
            className="transition-colors hover:text-fg focus-visible:text-fg"
          >
            Templates
          </a>
          <a
            href="#pricing"
            className="transition-colors hover:text-fg focus-visible:text-fg"
          >
            Sat Pricing
          </a>
          <a
            href="https://github.com/delirehberi/nostr-newsletter"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-fg-subtle transition-colors hover:text-fg"
          >
            <span>GitHub</span>
            <ArrowUpRight className="size-3" />
          </a>
        </nav>

        {/* Right CTA Area */}
        <div className="flex items-center gap-3">
          {isAuthenticated ? (
            <div className="flex items-center gap-3">
              <div className="hidden sm:flex items-center gap-2 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-mono font-medium text-brand">
                <Zap className="size-3.5 fill-brand" />
                <span>{balanceCredits.toLocaleString()} sats credit</span>
              </div>

              <button
                onClick={onGoToDashboard}
                className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-xs font-bold text-brand-ink transition-all hover:bg-brand-strong active:translate-y-px"
              >
                <LayoutDashboard className="size-4" />
                <span>Open Dashboard</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5">
              <button
                onClick={() => onOpenAuth('register')}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-fg transition-colors hover:bg-raised hover:border-fg-subtle active:translate-y-px"
              >
                <ShieldCheck className="size-3.5 text-fg-muted" />
                <span>New Account</span>
              </button>

              <button
                onClick={() => onOpenAuth('nip07')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-xs font-bold text-brand-ink transition-all hover:bg-brand-strong active:translate-y-px shadow-sm"
              >
                <Zap className="size-3.5 fill-brand-ink" />
                <span>Connect Nostr</span>
              </button>
            </div>
          )}

          {/* Mobile menu button */}
          <button
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="rounded-lg border border-line p-2 text-fg-muted hover:bg-surface md:hidden"
            aria-label="Toggle Menu"
          >
            {mobileMenuOpen ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileMenuOpen && (
        <div className="border-b border-line bg-app p-4 md:hidden">
          <nav className="flex flex-col gap-3 text-sm font-medium text-fg-muted">
            <a
              href="#features"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1 hover:text-fg"
            >
              Capabilities
            </a>
            <a
              href="#synthesis"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1 hover:text-fg"
            >
              AI Engine
            </a>
            <a
              href="#templates"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1 hover:text-fg"
            >
              Templates
            </a>
            <a
              href="#pricing"
              onClick={() => setMobileMenuOpen(false)}
              className="py-1 hover:text-fg"
            >
              Sat Pricing
            </a>
            <div className="pt-2 border-t border-line flex flex-col gap-2">
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAuth('nip07');
                }}
                className="w-full text-center rounded-lg bg-brand py-2.5 text-xs font-bold text-brand-ink"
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
