import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Settings, Sparkles, Zap, LogOut, Copy, Check, Menu, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { DASHBOARD_ROUTES, type DashboardTab } from '../../lib/router';

export type { DashboardTab } from '../../lib/router';

const COPY_FEEDBACK_MS = 2000;

type CopyState = 'idle' | 'copied' | 'failed';

interface AppShellProps {
  activeTab: DashboardTab;
  onSelectTab: (tab: DashboardTab) => void;
  onTopUp: () => void;
  children: ReactNode;
}


export function AppShell({ activeTab, onSelectTab, onTopUp, children }: AppShellProps) {
  const { npub, profile, balanceCredits, logout } = useAuth();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const userMenuRef = useRef<HTMLDivElement>(null);
  const displayName = profile?.displayName || profile?.name || (profile?.nip05 ? profile.nip05.split('@')[0] : 'Nostr Creator');
  const displayHandle = profile?.nip05 || (profile?.name ? `@${profile.name}` : (profile?.displayName ? `@${profile.displayName}` : '@creator'));
  const avatarInitials = profile?.displayName
    ? profile.displayName.slice(0, 2).toUpperCase()
    : (profile?.name ? profile.name.slice(0, 2).toUpperCase() : (profile?.nip05 ? profile.nip05.slice(0, 2).toUpperCase() : 'NO'));
  const identityToCopy = profile?.nip05 || npub || '';
  const copyLabel = profile?.nip05 ? 'Copy NIP-05' : 'Copy npub';

  useEffect(() => {
    if (!isUserMenuOpen) return;

    const closeOnOutsidePointer = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Node && userMenuRef.current?.contains(target)) return;
      setIsUserMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsUserMenuOpen(false);
    };

    document.addEventListener('mousedown', closeOnOutsidePointer);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutsidePointer);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [isUserMenuOpen]);

  const copyIdentity = async () => {
    if (!identityToCopy) return;
    try {
      await navigator.clipboard.writeText(identityToCopy);
      setCopyState('copied');
    } catch {
      setCopyState('failed');
    }
    setTimeout(() => setCopyState('idle'), COPY_FEEDBACK_MS);
  };

  const copyStatusLabel = copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Copy failed' : copyLabel;

  return (
    <div className="flex min-h-screen bg-app text-fg">
      {/* Mobile Sidebar Overlay */}
      {isSidebarOpen && (
        <div
          onClick={() => setIsSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/80 backdrop-blur-sm lg:hidden"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-line bg-surface/95 backdrop-blur-md transition-transform duration-200 lg:static lg:translate-x-0 ${
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Sidebar Header */}
        <div className="flex h-16 items-center justify-between px-5 border-b border-line">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-tr from-brand-strong to-info-600 text-white shadow-md shadow-brand/20">
              <Sparkles className="size-4.5" />
            </div>
            <div>
              <span className="font-bold tracking-tight text-white">Nostr<span className="text-brand-text">Letter</span></span>
            </div>
          </div>
          <button
            onClick={() => setIsSidebarOpen(false)}
            className="rounded-lg p-1 text-fg-muted hover:bg-raised lg:hidden"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Nav Links */}
        <nav className="flex-1 space-y-1.5 p-3 overflow-y-auto">
          {DASHBOARD_ROUTES.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.name;
            return (
              <a
                key={item.name}
                href={item.path}
                onClick={(e) => {
                  e.preventDefault();
                  onSelectTab(item.name);
                  setIsSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-brand-strong/20 text-brand-soft border border-brand/30'
                    : 'text-fg-muted hover:bg-raised/60 hover:text-fg-soft'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Icon
                    className={`size-4.5 ${
                      isActive ? 'text-brand-text' : 'text-fg-muted'
                    }`}
                  />
                  <span>{item.label}</span>
                </div>
                {'badge' in item && (
                  <span className="rounded-full bg-brand/20 px-2 py-0.5 text-[10px] font-bold text-brand-soft border border-brand/30">
                    {item.badge}
                  </span>
                )}
              </a>
            );
          })}
        </nav>
      </aside>

      {/* Main Area */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Top Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-line/80 bg-surface/60 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setIsSidebarOpen(true)}
              className="rounded-lg p-2 text-fg-muted hover:bg-raised hover:text-white lg:hidden"
            >
              <Menu className="size-5" />
            </button>
          </div>

          {/* User Menu: identity, copy, settings, credits and logout */}
          <div ref={userMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setIsUserMenuOpen((isOpen) => !isOpen)}
              aria-haspopup="menu"
              aria-expanded={isUserMenuOpen}
              aria-controls="user-menu"
              className="flex items-center gap-2.5 rounded-xl border border-line bg-app px-2 py-1.5 hover:border-brand/40 transition-colors"
            >
              {profile?.picture ? (
                <img
                  src={profile.picture}
                  alt=""
                  className="size-8 rounded-full object-cover border border-line-strong"
                />
              ) : (
                <div className="flex size-8 items-center justify-center rounded-full bg-brand-strong/30 text-brand-soft font-bold text-xs border border-brand/30">
                  {avatarInitials}
                </div>
              )}
              <span className="hidden max-w-40 truncate text-xs font-semibold text-white sm:block">
                {displayName}
              </span>
              <ChevronDown className="size-3.5 text-fg-subtle" />
            </button>

            <div
              id="user-menu"
              role="menu"
              hidden={!isUserMenuOpen}
              className="absolute right-0 z-40 mt-2 w-72 rounded-xl border border-line bg-surface p-2 shadow-lg"
            >
              <div className="px-2.5 py-2">
                <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
                  {profile?.nip05 && <span className="text-success-400 text-[11px]">✓</span>}
                  <span className="truncate">{displayName}</span>
                </div>
                <div className="truncate font-mono text-[11px] text-brand-soft/90">{displayHandle}</div>
              </div>

              <button
                type="button"
                role="menuitem"
                onClick={copyIdentity}
                disabled={!identityToCopy}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs text-fg-body hover:bg-raised hover:text-white disabled:opacity-50 transition-colors"
              >
                <span>{copyStatusLabel}</span>
                {copyState === 'copied' ? (
                  <Check className="size-3.5 text-success-400" />
                ) : (
                  <Copy className="size-3.5 text-fg-subtle" />
                )}
              </button>

              <div className="my-1.5 border-t border-line-subtle" />

              <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-warning-300">
                  <Zap className="size-3.5 fill-warning-400 text-warning-400" />
                  <span>{balanceCredits.toLocaleString()} Credits</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    onTopUp();
                  }}
                  className="rounded-lg bg-warning px-2.5 py-1 text-xs font-bold text-fg-inverse hover:bg-warning-400 transition-colors"
                >
                  Top Up
                </button>
              </div>

              <div className="my-1.5 border-t border-line-subtle" />

              <a
                href="/settings"
                role="menuitem"
                onClick={(e) => {
                  e.preventDefault();
                  setIsUserMenuOpen(false);
                  onSelectTab('settings');
                }}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-fg-body hover:bg-raised hover:text-white transition-colors"
              >
                <Settings className="size-3.5 text-fg-subtle" />
                <span>Settings</span>
              </a>

              <button
                type="button"
                role="menuitem"
                onClick={logout}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-error-400 hover:bg-error/10 hover:text-error-300 transition-colors"
              >
                <LogOut className="size-3.5" />
                <span>Log out</span>
              </button>
            </div>
          </div>
        </header>

        {/* View Content */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 bg-app">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
