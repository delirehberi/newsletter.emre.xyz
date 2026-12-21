import { useEffect, useState } from 'react';
import {
  Sparkles,
  Users,
  Send,
  Zap,
  FileText,
  ChevronRight,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type { DashboardTab } from '../layout/AppShell';
import type { NewsletterItem, CampaignItem, NostrNewsletterClient } from '../../lib/api';
import { LANGUAGES } from '../../lib/languages';

interface DashboardViewProps {
  onNavigate: (tab: DashboardTab, newsletterId?: string) => void;
}

export interface DashboardOverview {
  newsletters: NewsletterItem[];
  newsletterTotal: number;
  campaigns: CampaignItem[];
  campaignTotal: number;
  subscriberCount: number;
}

/**
 * Loads the dashboard cards. Counts come from the API `total`, not from the
 * length of the limited page, and "Active subscribers" counts only subscribed contacts.
 */
export async function loadDashboardOverview(client: NostrNewsletterClient): Promise<DashboardOverview> {
  const overview: DashboardOverview = {
    newsletters: [],
    newsletterTotal: 0,
    campaigns: [],
    campaignTotal: 0,
    subscriberCount: 0,
  };

  const newsRes = await client.listNewsletters(1, 5);
  if (!newsRes.success || !newsRes.data) {
    throw new Error(newsRes.error || 'Failed to load editions');
  }
  overview.newsletters = newsRes.data.items || [];
  overview.newsletterTotal = newsRes.data.total ?? 0;

  const campRes = await client.listCampaigns(1, 5);
  if (!campRes.success || !campRes.data) {
    throw new Error(campRes.error || 'Failed to load campaigns');
  }
  overview.campaigns = campRes.data.items || [];
  overview.campaignTotal = campRes.data.total;

  const contactsRes = await client.listContacts({ status: 'subscribed', limit: 1 });
  if (!contactsRes.success || !contactsRes.data) {
    throw new Error(contactsRes.error || 'Failed to load subscriber count');
  }
  overview.subscriberCount = contactsRes.data.total;

  return overview;
}

export function DashboardView({ onNavigate }: DashboardViewProps) {
  const { client, profile, balanceCredits } = useAuth();

  const [newsletters, setNewsletters] = useState<NewsletterItem[]>([]);
  const [newsletterTotal, setNewsletterTotal] = useState<number>(0);
  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [campaignTotal, setCampaignTotal] = useState<number>(0);
  const [subscriberCount, setSubscriberCount] = useState<number>(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState<number>(0);

  useEffect(() => {
    let isMounted = true;
    const loadOverview = async () => {
      try {
        const overview = await loadDashboardOverview(client);
        if (!isMounted) return;
        setLoadError(null);
        setNewsletters(overview.newsletters);
        setNewsletterTotal(overview.newsletterTotal);
        setCampaigns(overview.campaigns);
        setCampaignTotal(overview.campaignTotal);
        setSubscriberCount(overview.subscriberCount);
      } catch (err) {
        if (!isMounted) return;
        setLoadError((err as Error).message);
      }
    };

    loadOverview();
    return () => {
      isMounted = false;
    };
  }, [client, loadAttempt]);

  return (
    <div className="space-y-8 animate-fade-in">
      {/* Header Banner */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Welcome back, {profile?.displayName || profile?.name || profile?.nip05 || 'Creator'} 👋
          </p>
          <p className="mt-1 text-sm text-slate-400">
            Synthesize Nostr activity into curated email newsletters and dispatch globally on local subscriber time.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => onNavigate('studio')}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-purple-600/30 transition-all hover:opacity-95"
          >
            <Sparkles className="size-4" />
            <span>New AI Newsletter</span>
          </button>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300"
        >
          <span>Dashboard data could not be loaded: {loadError}</span>
          <button
            type="button"
            onClick={() => setLoadAttempt((attempt) => attempt + 1)}
            className="shrink-0 rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-500/20"
          >
            Retry
          </button>
        </div>
      )}

      {/* Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Metric 1 */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Audience</span>
            <div className="flex size-8 items-center justify-center rounded-lg bg-indigo-500/10 text-indigo-400">
              <Users className="size-4" />
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold text-white">
            {subscriberCount.toLocaleString()}
          </div>
          <div className="mt-1 flex items-center gap-1 text-xs text-slate-400">
            <span>Active subscribers</span>
          </div>
        </div>

        {/* Metric 2 */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Editions Created</span>
            <div className="flex size-8 items-center justify-center rounded-lg bg-purple-500/10 text-purple-400">
              <Sparkles className="size-4" />
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold text-white">
            {newsletterTotal.toLocaleString()}
          </div>
          <div className="mt-1 flex items-center gap-1 text-xs text-purple-400">
            <span>Synthesized with Gemini</span>
          </div>
        </div>

        {/* Metric 3 */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Campaigns</span>
            <div className="flex size-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-400">
              <Send className="size-4" />
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold text-white">
            {campaignTotal.toLocaleString()}
          </div>
          <div className="mt-1 flex items-center gap-1 text-xs text-emerald-400">
            <span>Timezone windowed</span>
          </div>
        </div>

        {/* Metric 4 */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Available Credits</span>
            <div className="flex size-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-400">
              <Zap className="size-4 fill-amber-400" />
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold text-amber-400">
            {balanceCredits.toLocaleString()}
          </div>
          <div className="mt-1 flex items-center justify-between text-xs text-slate-400">
            <span>Lightning Balance</span>
            <button
              onClick={() => onNavigate('billing')}
              className="text-amber-400 hover:underline font-medium"
            >
              Top Up
            </button>
          </div>
        </div>
      </div>

      {/* Quick Launch Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <button
          type="button"
          onClick={() => onNavigate('studio')}
          className="group block w-full cursor-pointer rounded-2xl border border-purple-500/30 bg-gradient-to-b from-purple-950/20 to-slate-900/60 p-6 text-left transition-all hover:border-purple-500/60 hover:shadow-lg hover:shadow-purple-950/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
        >
          <span className="flex size-10 items-center justify-center rounded-xl bg-purple-500/20 text-purple-400 group-hover:scale-110 transition-transform">
            <Sparkles className="size-5" />
          </span>
          <span className="mt-4 block text-base font-bold text-white group-hover:text-purple-300">
            Newsletter Studio
          </span>
          <span className="mt-1 block text-xs text-slate-400">
            Fetch notes, run Gemini AI synthesis in {LANGUAGES.length} languages, and preview the 4 email templates.
          </span>
          <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-purple-400">
            <span>Launch Studio</span>
            <ChevronRight className="size-3.5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('contacts')}
          className="group block w-full cursor-pointer rounded-2xl border border-indigo-500/30 bg-gradient-to-b from-indigo-950/20 to-slate-900/60 p-6 text-left transition-all hover:border-indigo-500/60 hover:shadow-lg hover:shadow-indigo-950/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
        >
          <span className="flex size-10 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-400 group-hover:scale-110 transition-transform">
            <Users className="size-5" />
          </span>
          <span className="mt-4 block text-base font-bold text-white group-hover:text-indigo-300">
            Audience & Subscribers
          </span>
          <span className="mt-1 block text-xs text-slate-400">
            Import CSV contact lists with timezone auto-detection and organize audience tags.
          </span>
          <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-indigo-400">
            <span>Manage Subscribers</span>
            <ChevronRight className="size-3.5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('campaigns')}
          className="group block w-full cursor-pointer rounded-2xl border border-emerald-500/30 bg-gradient-to-b from-emerald-950/20 to-slate-900/60 p-6 text-left transition-all hover:border-emerald-500/60 hover:shadow-lg hover:shadow-emerald-950/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
        >
          <span className="flex size-10 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400 group-hover:scale-110 transition-transform">
            <Send className="size-5" />
          </span>
          <span className="mt-4 block text-base font-bold text-white group-hover:text-emerald-300">
            Campaigns
          </span>
          <span className="mt-1 block text-xs text-slate-400">
            Schedule 3-step timezone windowed campaigns dispatched at 08:00 in each subscriber&apos;s local timezone.
          </span>
          <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-emerald-400">
            <span>Create Campaign</span>
            <ChevronRight className="size-3.5" />
          </span>
        </button>
      </div>

      {/* Recent Activity Sections */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Recent Newsletters */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <h3 className="font-bold text-white">Recent Newsletters</h3>
            <button
              onClick={() => onNavigate('newsletters')}
              className="text-xs text-purple-400 hover:underline font-medium"
            >
              View All
            </button>
          </div>

          <div className="mt-4 space-y-3">
            {newsletters.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No newsletters created yet. Click &quot;New AI Newsletter&quot; to synthesize your first edition.
              </div>
            ) : (
              newsletters.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => onNavigate('studio', item.id)}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-800/80 bg-slate-950/40 p-3.5 text-left hover:border-slate-700 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <FileText className="size-5 text-purple-400 shrink-0" />
                    <span className="block min-w-0">
                      <span className="block truncate text-sm font-semibold text-white">
                        {item.title || 'Untitled Edition'}
                      </span>
                      <span className="block text-[11px] text-slate-400">
                        Edition #{item.editionNumber} • {item.templateSlug}
                      </span>
                    </span>
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      item.status === 'ready'
                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                        : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                    }`}
                  >
                    {item.status}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Recent Campaigns */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
          <div className="flex items-center justify-between pb-4 border-b border-slate-800">
            <h3 className="font-bold text-white">Campaign Dispatches</h3>
            <button
              onClick={() => onNavigate('campaigns')}
              className="text-xs text-emerald-400 hover:underline font-medium"
            >
              View All
            </button>
          </div>

          <div className="mt-4 space-y-3">
            {campaigns.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No campaigns scheduled yet. Prepare an edition in Studio to launch a campaign.
              </div>
            ) : (
              campaigns.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => onNavigate('campaigns')}
                  className="flex w-full items-center justify-between rounded-xl border border-slate-800/80 bg-slate-950/40 p-3.5 text-left hover:border-slate-700 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Send className="size-5 text-emerald-400 shrink-0" />
                    <span className="block min-w-0">
                      <span className="block truncate text-sm font-semibold text-white">
                        {item.name}
                      </span>
                      <span className="block text-[11px] text-slate-400">
                        {item.dispatchMode} • {item.recipientCount} recipients
                      </span>
                    </span>
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      item.status === 'completed'
                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                        : item.status === 'scheduled'
                        ? 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/20'
                        : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                    }`}
                  >
                    {item.status}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
