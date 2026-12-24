import { useEffect, useState } from 'react';
import {
  Sparkles,
  Users,
  Send,
  Zap,
  FileText,
  ChevronRight,
  CheckCircle2,
  Circle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Link } from '../../context/RouterContext';
import type { DashboardTab } from '../layout/AppShell';
import {
  isSendableProviderKey,
  type NewsletterItem,
  type CampaignItem,
  type NostrNewsletterClient,
} from '../../lib/api';
import { LANGUAGES } from '../../lib/languages';
import { DASHBOARD_PATHS } from '../../lib/router';

interface DashboardViewProps {
  onNavigate: (tab: DashboardTab, newsletterId?: string) => void;
}

export interface DashboardOverview {
  newsletters: NewsletterItem[];
  newsletterTotal: number;
  campaigns: CampaignItem[];
  campaignTotal: number;
  subscriberCount: number;
  hasVerifiedProvider: boolean;
}

type OnboardingStepId = 'provider' | 'subscriber' | 'edition' | 'campaign';

export interface OnboardingStep {
  id: OnboardingStepId;
  title: string;
  description: string;
  href: string;
  done: boolean;
}

const EMAIL_SETTINGS_PATH = `${DASHBOARD_PATHS.settings}/email`;

/**
 * Derives the four onboarding steps from the overview counts, in the order a
 * first campaign needs them. Each step is complete only from API data.
 */
export function deriveOnboardingSteps(overview: DashboardOverview): OnboardingStep[] {
  return [
    {
      id: 'provider',
      title: 'Connect and verify an email provider',
      description: 'Add a Resend or Mailchimp key and verify it in Settings. Without one, sends use built-in platform delivery.',
      href: EMAIL_SETTINGS_PATH,
      done: overview.hasVerifiedProvider,
    },
    {
      id: 'subscriber',
      title: 'Add your first subscriber',
      description: 'Import a CSV or paste the subscription form on your site.',
      href: DASHBOARD_PATHS.contacts,
      done: overview.subscriberCount > 0,
    },
    {
      id: 'edition',
      title: 'Create your first edition in Studio',
      description: 'Fetch notes and run AI synthesis to draft an edition.',
      href: DASHBOARD_PATHS.studio,
      done: overview.newsletterTotal > 0,
    },
    {
      id: 'campaign',
      title: 'Send your first campaign',
      description: 'Schedule a timezone-windowed campaign for an edition.',
      href: DASHBOARD_PATHS.campaigns,
      done: overview.campaignTotal > 0,
    },
  ];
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
    hasVerifiedProvider: false,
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

  const providersRes = await client.listProviders();
  if (!providersRes.success || !providersRes.data) {
    throw new Error(providersRes.error || 'Failed to load email providers');
  }
  overview.hasVerifiedProvider = providersRes.data.some((provider) => isSendableProviderKey(provider));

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
  const [onboardingSteps, setOnboardingSteps] = useState<OnboardingStep[] | null>(null);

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
        setOnboardingSteps(deriveOnboardingSteps(overview));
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
          <p className="mt-1 text-sm text-fg-muted">
            Welcome back, {profile?.displayName || profile?.name || profile?.nip05 || 'Creator'} 👋
          </p>
          <p className="mt-1 text-sm text-fg-muted">
            Synthesize Nostr activity into curated email newsletters and dispatch globally on local subscriber time.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => onNavigate('studio')}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-brand-strong to-info-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-brand-strong/30 transition-all hover:opacity-95"
          >
            <Sparkles className="size-4" />
            <span>New AI Newsletter</span>
          </button>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 rounded-xl border border-error/30 bg-error/10 px-4 py-3 text-sm text-error-300"
        >
          <span>Dashboard data could not be loaded: {loadError}</span>
          <button
            type="button"
            onClick={() => setLoadAttempt((attempt) => attempt + 1)}
            className="shrink-0 rounded-lg border border-error/40 px-3 py-1.5 text-xs font-semibold text-error-200 transition-colors hover:bg-error/20"
          >
            Retry
          </button>
        </div>
      )}

      {onboardingSteps && onboardingSteps.some((step) => !step.done) && (
        <section className="rounded-2xl border border-line bg-surface/60 p-6">
          <h2 className="font-bold text-white">Get your first campaign out</h2>
          <p className="mt-1 text-xs text-fg-muted">
            Complete these steps in order. This checklist disappears once all four are done.
          </p>
          <ol className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {onboardingSteps.map((step) => (
              <li key={step.id}>
                <Link
                  to={step.href}
                  className="flex items-start gap-3 rounded-xl border border-line/80 bg-app/40 p-3.5 transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-text focus-visible:ring-offset-2 focus-visible:ring-offset-app"
                >
                  {step.done ? (
                    <CheckCircle2 aria-label="Completed" className="mt-0.5 size-5 shrink-0 text-success-400" />
                  ) : (
                    <Circle aria-label="Not completed" className="mt-0.5 size-5 shrink-0 text-fg-subtle" />
                  )}
                  <span className="block min-w-0">
                    <span
                      className={`block text-sm font-semibold ${step.done ? 'text-fg-muted line-through' : 'text-white'}`}
                    >
                      {step.title}
                    </span>
                    <span className="block text-[11px] text-fg-muted">{step.description}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Metric Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Metric 1 */}
        <div className="rounded-2xl border border-line bg-surface/60 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-fg-muted">Audience</span>
            <div className="flex size-8 items-center justify-center rounded-lg bg-info/10 text-info-400">
              <Users className="size-4" />
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold text-white">
            {subscriberCount.toLocaleString()}
          </div>
          <div className="mt-1 flex items-center gap-1 text-xs text-fg-muted">
            <span>Active subscribers</span>
          </div>
        </div>

        {/* Metric 2 */}
        <div className="rounded-2xl border border-line bg-surface/60 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-fg-muted">Editions Created</span>
            <div className="flex size-8 items-center justify-center rounded-lg bg-brand/10 text-brand-text">
              <Sparkles className="size-4" />
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold text-white">
            {newsletterTotal.toLocaleString()}
          </div>
          <div className="mt-1 flex items-center gap-1 text-xs text-brand-text">
            <span>Synthesized with Gemini</span>
          </div>
        </div>

        {/* Metric 3 */}
        <div className="rounded-2xl border border-line bg-surface/60 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-fg-muted">Campaigns</span>
            <div className="flex size-8 items-center justify-center rounded-lg bg-success/10 text-success-400">
              <Send className="size-4" />
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold text-white">
            {campaignTotal.toLocaleString()}
          </div>
          <div className="mt-1 flex items-center gap-1 text-xs text-success-400">
            <span>Timezone windowed</span>
          </div>
        </div>

        {/* Metric 4 */}
        <div className="rounded-2xl border border-line bg-surface/60 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-fg-muted">Available Credits</span>
            <div className="flex size-8 items-center justify-center rounded-lg bg-warning/10 text-warning-400">
              <Zap className="size-4 fill-warning-400" />
            </div>
          </div>
          <div className="mt-3 text-2xl font-bold text-warning-400">
            {balanceCredits.toLocaleString()}
          </div>
          <div className="mt-1 flex items-center justify-between text-xs text-fg-muted">
            <span>Lightning Balance</span>
            <button
              onClick={() => onNavigate('billing')}
              className="text-warning-400 hover:underline font-medium"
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
          className="group block w-full cursor-pointer rounded-2xl border border-brand/30 bg-gradient-to-b from-brand-deep/20 to-surface/60 p-6 text-left transition-all hover:border-brand/60 hover:shadow-lg hover:shadow-brand-deep/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-text focus-visible:ring-offset-2 focus-visible:ring-offset-app"
        >
          <span className="flex size-10 items-center justify-center rounded-xl bg-brand/20 text-brand-text group-hover:scale-110 transition-transform">
            <Sparkles className="size-5" />
          </span>
          <span className="mt-4 block text-base font-bold text-white group-hover:text-brand-soft">
            Studio
          </span>
          <span className="mt-1 block text-xs text-fg-muted">
            Fetch notes, run Gemini AI synthesis in {LANGUAGES.length} languages, and preview the 4 email templates.
          </span>
          <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-brand-text">
            <span>Launch Studio</span>
            <ChevronRight className="size-3.5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('contacts')}
          className="group block w-full cursor-pointer rounded-2xl border border-info/30 bg-gradient-to-b from-info-950/20 to-surface/60 p-6 text-left transition-all hover:border-info/60 hover:shadow-lg hover:shadow-info-950/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-info-400 focus-visible:ring-offset-2 focus-visible:ring-offset-app"
        >
          <span className="flex size-10 items-center justify-center rounded-xl bg-info/20 text-info-400 group-hover:scale-110 transition-transform">
            <Users className="size-5" />
          </span>
          <span className="mt-4 block text-base font-bold text-white group-hover:text-info-300">
            Audience
          </span>
          <span className="mt-1 block text-xs text-fg-muted">
            Import CSV contact lists with timezone auto-detection and organize audience tags.
          </span>
          <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-info-400">
            <span>Manage Subscribers</span>
            <ChevronRight className="size-3.5" />
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('campaigns')}
          className="group block w-full cursor-pointer rounded-2xl border border-success/30 bg-gradient-to-b from-success-950/20 to-surface/60 p-6 text-left transition-all hover:border-success/60 hover:shadow-lg hover:shadow-success-950/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success-400 focus-visible:ring-offset-2 focus-visible:ring-offset-app"
        >
          <span className="flex size-10 items-center justify-center rounded-xl bg-success/20 text-success-400 group-hover:scale-110 transition-transform">
            <Send className="size-5" />
          </span>
          <span className="mt-4 block text-base font-bold text-white group-hover:text-success-300">
            Campaigns
          </span>
          <span className="mt-1 block text-xs text-fg-muted">
            Schedule 3-step timezone windowed campaigns dispatched at 08:00 in each subscriber&apos;s local timezone.
          </span>
          <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-success-400">
            <span>Create Campaign</span>
            <ChevronRight className="size-3.5" />
          </span>
        </button>
      </div>

      {/* Recent Activity Sections */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Recent Newsletters */}
        <div className="rounded-2xl border border-line bg-surface/60 p-6">
          <div className="flex items-center justify-between pb-4 border-b border-line">
            <h3 className="font-bold text-white">Recent Newsletters</h3>
            <button
              onClick={() => onNavigate('newsletters')}
              className="text-xs text-brand-text hover:underline font-medium"
            >
              View All
            </button>
          </div>

          <div className="mt-4 space-y-3">
            {newsletters.length === 0 ? (
              <div className="py-8 text-center text-xs text-fg-subtle">
                No newsletters created yet. Click &quot;New AI Newsletter&quot; to synthesize your first edition.
              </div>
            ) : (
              newsletters.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => onNavigate('studio', item.id)}
                  className="flex w-full items-center justify-between rounded-xl border border-line/80 bg-app/40 p-3.5 text-left hover:border-line-strong cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-text focus-visible:ring-offset-2 focus-visible:ring-offset-app"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <FileText className="size-5 text-brand-text shrink-0" />
                    <span className="block min-w-0">
                      <span className="block truncate text-sm font-semibold text-white">
                        {item.title || 'Untitled Edition'}
                      </span>
                      <span className="block text-[11px] text-fg-muted">
                        Edition #{item.editionNumber} • {item.templateSlug}
                      </span>
                    </span>
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      item.status === 'ready'
                        ? 'bg-success/10 text-success-400 border border-success/20'
                        : 'bg-warning/10 text-warning-400 border border-warning/20'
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
        <div className="rounded-2xl border border-line bg-surface/60 p-6">
          <div className="flex items-center justify-between pb-4 border-b border-line">
            <h3 className="font-bold text-white">Campaign Dispatches</h3>
            <button
              onClick={() => onNavigate('campaigns')}
              className="text-xs text-success-400 hover:underline font-medium"
            >
              View All
            </button>
          </div>

          <div className="mt-4 space-y-3">
            {campaigns.length === 0 ? (
              <div className="py-8 text-center text-xs text-fg-subtle">
                No campaigns scheduled yet. Prepare an edition in Studio to launch a campaign.
              </div>
            ) : (
              campaigns.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => onNavigate('campaigns')}
                  className="flex w-full items-center justify-between rounded-xl border border-line/80 bg-app/40 p-3.5 text-left hover:border-line-strong cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success-400 focus-visible:ring-offset-2 focus-visible:ring-offset-app"
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Send className="size-5 text-success-400 shrink-0" />
                    <span className="block min-w-0">
                      <span className="block truncate text-sm font-semibold text-white">
                        {item.name}
                      </span>
                      <span className="block text-[11px] text-fg-muted">
                        {item.dispatchMode} • {item.recipientCount} recipients
                      </span>
                    </span>
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      item.status === 'completed'
                        ? 'bg-success/10 text-success-400 border border-success/20'
                        : item.status === 'scheduled'
                        ? 'bg-info/10 text-info-400 border border-info/20'
                        : 'bg-warning/10 text-warning-400 border border-warning/20'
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
