import { useState, type ReactNode } from 'react';
import {
  LayoutDashboard,
  Newspaper,
  Sparkles,
  Users,
  Send,
  Webhook,
  Zap,
  Settings,
  LogOut,
  Copy,
  Check,
  Menu,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { TopUpModal } from '../billing/TopUpModal';

export type DashboardTab =
  | 'dashboard'
  | 'newsletters'
  | 'studio'
  | 'contacts'
  | 'campaigns'
  | 'webhooks'
  | 'billing'
  | 'settings';

interface AppShellProps {
  activeTab: DashboardTab;
  onSelectTab: (tab: DashboardTab) => void;
  children: ReactNode;
}


export function AppShell({ activeTab, onSelectTab, children }: AppShellProps) {
  const { npub, profile, balanceCredits, logout, authMethod } = useAuth();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isTopUpOpen, setIsTopUpOpen] = useState(false);
  const [copiedNpub, setCopiedNpub] = useState(false);
  const displayName = profile?.displayName || profile?.name || (profile?.nip05 ? profile.nip05.split('@')[0] : 'Nostr Creator');
  const displayHandle = profile?.nip05 || (profile?.name ? `@${profile.name}` : (profile?.displayName ? `@${profile.displayName}` : '@creator'));
  const primaryBadgeLabel = profile?.nip05 || profile?.displayName || profile?.name || 'Nostr Creator';

  const copyIdentity = () => {
    const textToCopy = profile?.nip05 || npub || '';
    if (textToCopy) {
      navigator.clipboard.writeText(textToCopy);
      setCopiedNpub(true);
      setTimeout(() => setCopiedNpub(false), 2000);
    }
  };

  const navItems = [
    { id: 'dashboard' as DashboardTab, label: 'Dashboard', icon: LayoutDashboard },
    { id: 'newsletters' as DashboardTab, label: 'Newsletters', icon: Newspaper },
    { id: 'studio' as DashboardTab, label: 'Newsletter Studio', icon: Sparkles, badge: 'AI' },
    { id: 'contacts' as DashboardTab, label: 'Audience & Subscribers', icon: Users },
    { id: 'campaigns' as DashboardTab, label: 'Campaigns', icon: Send },
    { id: 'webhooks' as DashboardTab, label: 'Outgoing Webhooks', icon: Webhook },
    { id: 'billing' as DashboardTab, label: 'Lightning & Billing', icon: Zap },
    { id: 'settings' as DashboardTab, label: 'Provider & Security Settings', icon: Settings },
  ];

  return (
    <div className="flex min-h-screen bg-slate-950 text-slate-100">
      {/* Mobile Sidebar Overlay */}
      {isSidebarOpen && (
        <div
          onClick={() => setIsSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/80 backdrop-blur-sm lg:hidden"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-800 bg-slate-900/95 backdrop-blur-md transition-transform duration-200 lg:static lg:translate-x-0 ${
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Sidebar Header */}
        <div className="flex h-16 items-center justify-between px-5 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-tr from-purple-600 to-indigo-600 text-white shadow-md shadow-purple-500/20">
              <Sparkles className="size-4.5" />
            </div>
            <div>
              <span className="font-bold tracking-tight text-white">Nostr<span className="text-purple-400">Letter</span></span>
              <span className="ml-1.5 rounded bg-purple-500/20 px-1 py-0.2 text-[10px] font-semibold text-purple-300">
                PRO
              </span>
            </div>
          </div>
          <button
            onClick={() => setIsSidebarOpen(false)}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 lg:hidden"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Nav Links */}
        <nav className="flex-1 space-y-1.5 p-3 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <a
                key={item.id}
                href={`/${item.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  onSelectTab(item.id);
                  setIsSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                  isActive
                    ? 'bg-purple-600/20 text-purple-300 border border-purple-500/30'
                    : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center gap-3">
                  <Icon
                    className={`size-4.5 ${
                      isActive ? 'text-purple-400' : 'text-slate-400'
                    }`}
                  />
                  <span>{item.label}</span>
                </div>
                {item.badge && (
                  <span className="rounded-full bg-purple-500/20 px-2 py-0.5 text-[10px] font-bold text-purple-300 border border-purple-500/30">
                    {item.badge}
                  </span>
                )}
              </a>
            );
          })}
        </nav>

        {/* Sidebar Footer / User Profile & Logout */}
        <div className="p-3 border-t border-slate-800">
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-3">
            <div className="flex items-center gap-2.5">
              {profile?.picture ? (
                <img
                  src={profile.picture}
                  alt="Profile"
                  className="size-8 rounded-full object-cover border border-slate-700"
                />
              ) : (
                <div className="flex size-8 items-center justify-center rounded-full bg-purple-600/30 text-purple-300 font-bold text-xs border border-purple-500/30">
                  {profile?.displayName
                    ? profile.displayName.slice(0, 2).toUpperCase()
                    : (profile?.name ? profile.name.slice(0, 2).toUpperCase() : (profile?.nip05 ? profile.nip05.slice(0, 2).toUpperCase() : 'NO'))}
                </div>
              )}
              <div className="flex-1 min-w-0">
                <div className="truncate text-xs font-semibold text-white">
                  {displayName}
                </div>
                <div className="truncate font-mono text-[10px] text-purple-300/90 flex items-center gap-1">
                  {profile?.nip05 && <span className="text-emerald-400 text-[10px]">✓</span>}
                  <span>{displayHandle}</span>
                </div>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-slate-900 pt-2">
              <span className="text-[10px] text-slate-500 uppercase font-semibold">
                Auth: <span className="text-purple-400">{authMethod || 'Active'}</span>
              </span>
              <button
                onClick={logout}
                className="flex items-center gap-1 text-xs font-medium text-rose-400 hover:text-rose-300"
              >
                <LogOut className="size-3.5" />
                <span>Disconnect</span>
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Area */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Top Header */}
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-800/80 bg-slate-900/60 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setIsSidebarOpen(true)}
              className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
            >
              <Menu className="size-5" />
            </button>
            <div className="flex items-center gap-2">
              <div className="size-2 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400/50 animate-pulse" />
              <span className="text-xs font-medium text-slate-400 hidden sm:inline">
                Edge Connected
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* NIP-05 / Identity badge with copy */}
            {primaryBadgeLabel && (
              <button
                onClick={copyIdentity}
                title={profile?.nip05 ? `NIP-05: ${profile.nip05} (Click to copy)` : `Public Key: ${npub || ''} (Click to copy)`}
                className="hidden md:flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-xs text-slate-300 hover:border-purple-500/40 hover:text-white transition-colors"
              >
                {profile?.nip05 ? (
                  <span className="inline-flex items-center gap-1 font-mono text-purple-300">
                    <span className="text-emerald-400 text-[11px]">✓</span>
                    <span>{profile.nip05}</span>
                  </span>
                ) : (
                  <span className="font-mono text-slate-400">{primaryBadgeLabel}</span>
                )}
                {copiedNpub ? (
                  <Check className="size-3 text-emerald-400" />
                ) : (
                  <Copy className="size-3 text-slate-500 hover:text-slate-300" />
                )}
              </button>
            )}

            {/* Credit Balance Badge & Top Up Button */}
            <div className="flex items-center rounded-xl border border-amber-500/30 bg-amber-500/10 p-1">
              <div className="flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-bold text-amber-300">
                <Zap className="size-3.5 fill-amber-400 text-amber-400" />
                <span>{balanceCredits.toLocaleString()} Credits</span>
              </div>
              <button
                onClick={() => setIsTopUpOpen(true)}
                className="rounded-lg bg-amber-500 px-2 py-0.5 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors"
              >
                Top Up
              </button>
            </div>
          </div>
        </header>

        {/* View Content */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 bg-slate-950">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>

      {/* Top Up Modal */}
      <TopUpModal isOpen={isTopUpOpen} onClose={() => setIsTopUpOpen(false)} />
    </div>
  );
}
