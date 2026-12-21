import { useEffect, useState } from 'react';
import {
  CREDIT_PACKAGES,
  DEFAULT_EMAIL_DELIVERY_UNIT_CREDITS,
  DEFAULT_EMAIL_DELIVERY_UNIT_RECIPIENTS,
  DEFAULT_FREE_MODEL,
  DEFAULT_PREMIUM_MODEL,
  GEMINI_MODELS,
  calculateAiGenerationCost,
  type CreditPackage,
} from '@nostr-newsletter/core';
import {
  Radio,
  Zap,
  Cpu,
  ArrowRight,
  Shield,
  Clock,
  CheckCircle2,
  Terminal,
  ExternalLink,
  Lock,
  Compass,
  Maximize2,
  X,
  Sliders,
  Layers,
  Sparkles,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RouterProvider, useRouter } from './context/RouterContext';
import { buildUrl, type AuthTabType } from './lib/router';
import { Navbar } from './components/layout/Navbar';
import { AuthModal } from './components/auth/AuthModal';
import { AppShell, type DashboardTab } from './components/layout/AppShell';

// Dashboard Views
import { DashboardView } from './components/views/DashboardView';
import { NewslettersView } from './components/views/NewslettersView';
import { StudioView } from './components/views/StudioView';
import { ContactsView } from './components/views/ContactsView';
import { CampaignsView } from './components/views/CampaignsView';
import { WebhooksView } from './components/views/WebhooksView';
import { BillingView } from './components/views/BillingView';
import { SettingsView } from './components/views/SettingsView';
import { LANGUAGES } from './lib/languages';

const SYNTHESIS_CREDIT_COST = calculateAiGenerationCost(DEFAULT_FREE_MODEL);
const LANDING_MODEL_FREE_LABEL = GEMINI_MODELS[DEFAULT_FREE_MODEL].name;
const LANDING_MODEL_PREMIUM_LABEL = GEMINI_MODELS[DEFAULT_PREMIUM_MODEL].name;

function findCreditPackage(packageId: string): CreditPackage {
  const creditPackage = CREDIT_PACKAGES.find((candidate) => candidate.id === packageId);
  if (!creditPackage) {
    throw new Error(`Landing pricing expects credit package "${packageId}" in core CREDIT_PACKAGES`);
  }
  return creditPackage;
}

function formatLandingNumber(value: number): string {
  return value.toLocaleString('en-US');
}

/** Whole AI syntheses a credit balance buys at the default free model's core cost. */
function synthesesForCredits(credits: number): number {
  return Math.floor(credits / SYNTHESIS_CREDIT_COST);
}

/** Recipients covered by a credit balance under the platform sender's core delivery pricing. */
function deliveriesForCredits(credits: number): number {
  return Math.floor(credits / DEFAULT_EMAIL_DELIVERY_UNIT_CREDITS) * DEFAULT_EMAIL_DELIVERY_UNIT_RECIPIENTS;
}

const STARTER_PACKAGE = findCreditPackage('starter');
const GROWTH_PACKAGE = findCreditPackage('growth');
const PRO_PACKAGE = findCreditPackage('pro');

interface ShowcaseTemplate {
  slug: string;
  name: string;
  category: string;
  badge: string;
  description: string;
  image: string;
  features: string[];
}

const TEMPLATE_SHOWCASE: ShowcaseTemplate[] = [
  {
    slug: 'atelier-magazine',
    name: 'Atelier Magazine',
    category: 'Editorial Luxury',
    badge: 'Flagship',
    description: 'Literary serif typography, warm ivory paper canvas, terracotta accents, lead essay formatting, and author signature blocks.',
    image: '/images/templates/atelier-magazine.png',
    features: ['Serif Typography', 'Pull Quotes', 'Author Bio Card'],
  },
  {
    slug: 'bento-workbench',
    name: 'Bento Workbench',
    category: 'Modular Tech',
    badge: 'High Signal',
    description: 'Structured modular bento cards, bulleted takeaways, code blocks, and crisp Sans + Mono contrast.',
    image: '/images/templates/bento-workbench.png',
    features: ['Card Grid', 'Key Takeaways', 'Tech Specs'],
  },
  {
    slug: 'terminal-signal',
    name: 'Terminal Signal',
    category: 'Cyber Monospace',
    badge: 'Dark Mode',
    description: 'Atmospheric dark mode terminal aesthetic with monospace telemetry, phosphor green highlights, and ASCII data tables.',
    image: '/images/templates/terminal-signal.png',
    features: ['Dark Canvas', 'Phosphor Accents', 'ASCII Tables'],
  },
  {
    slug: 'riso-indie',
    name: 'Riso Indie Zine',
    category: 'Tactile Print',
    badge: 'Artisan',
    description: 'Playful tactile print zine layout with warm cream paper, dashed riso borders, cobalt & coral ink, and rich media blocks.',
    image: '/images/templates/riso-indie.png',
    features: ['Riso Print Effect', 'Dashed Borders', 'Media Highlights'],
  },
];

const REDIRECT_QUERY_PARAM = 'redirect';

function AppContent() {
  const { isAuthenticated, isLoading } = useAuth();
  const {
    pathname,
    routeName,
    activeDashboardTab,
    activeNewsletterId,
    authModalTab,
    isAuthModalOpen,
    redirectTarget,
    query,
    hash,
    navigate,
  } = useRouter();

  const [authModalOverride, setAuthModalOverride] = useState<boolean | null>(null);
  const [authTabOverride, setAuthTabOverride] = useState<AuthTabType | null>(null);

  // Interactive Live Workbench State for Hero
  const [workbenchStep, setWorkbenchStep] = useState<'ingest' | 'synthesis' | 'preview'>('synthesis');

  // Product Experience Tour State
  const [activeTourTab, setActiveTourTab] = useState<'studio' | 'dashboard' | 'providers'>('studio');

  // Lightbox Modal for Full Image Inspection
  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    title: string;
    category?: string;
    description?: string;
  } | null>(null);

  const effectiveAuthModalOpen = authModalOverride ?? isAuthModalOpen;
  const effectiveAuthTab: AuthTabType = authTabOverride ?? authModalTab ?? 'nip07';

  // Handle opening auth modal with URL synchronization
  const handleOpenAuth = (tab: AuthTabType = 'nip07') => {
    setAuthTabOverride(tab);
    setAuthModalOverride(true);
    if (pathname !== '/login' && pathname !== '/register') {
      navigate(`/login?tab=${tab}`);
    }
  };

  const handleCloseAuth = () => {
    setAuthModalOverride(false);
    setAuthTabOverride(null);
    if (pathname === '/login' || pathname === '/register') {
      navigate('/', { replace: true });
    }
  };

  const handleNavigate = (tab: DashboardTab, newsletterId?: string) => {
    if (newsletterId) {
      navigate(`/${tab}?id=${encodeURIComponent(newsletterId)}`);
    } else {
      navigate(`/${tab}`);
    }
  };

  // Redirect to target destination after successful authentication.
  // redirectTarget is already same-origin; a rejected ?redirect= is stripped from the URL.
  useEffect(() => {
    if (!isAuthenticated) return;
    if (redirectTarget) {
      navigate(redirectTarget, { replace: true });
      return;
    }
    if ('redirect' in query) {
      const remainingQuery = Object.fromEntries(
        Object.entries(query).filter(([key]) => key !== REDIRECT_QUERY_PARAM)
      );
      navigate(buildUrl(pathname, remainingQuery, hash), { replace: true });
      return;
    }
    if (routeName === 'login' || routeName === 'register') {
      navigate('/dashboard', { replace: true });
    }
  }, [isAuthenticated, redirectTarget, query, pathname, hash, routeName, navigate]);

  // Loading Screen while restoring session
  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-950 text-slate-100">
        <div className="flex flex-col items-center gap-4">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-gradient-to-tr from-purple-600 to-indigo-600 shadow-lg shadow-purple-500/20 animate-pulse">
            <Radio className="size-6 text-white" />
          </div>
          <p className="text-xs font-mono text-slate-400">Restoring cryptographic session...</p>
        </div>
      </div>
    );
  }

  // If user is authenticated, render the full Dashboard AppShell
  if (isAuthenticated) {
    const currentTab: DashboardTab = activeDashboardTab || 'dashboard';

    return (
      <AppShell
        activeTab={currentTab}
        onSelectTab={(tab) => {
          navigate(`/${tab}`);
        }}
        onTopUp={() => navigate('/billing')}
      >
        {currentTab === 'dashboard' && <DashboardView onNavigate={handleNavigate} />}
        {currentTab === 'newsletters' && <NewslettersView onNavigate={handleNavigate} />}
        {currentTab === 'studio' && <StudioView initialNewsletterId={activeNewsletterId} />}
        {currentTab === 'contacts' && <ContactsView />}
        {currentTab === 'campaigns' && <CampaignsView initialNewsletterId={activeNewsletterId} />}
        {currentTab === 'webhooks' && <WebhooksView />}
        {currentTab === 'billing' && <BillingView />}
        {currentTab === 'settings' && <SettingsView />}

        {routeName === 'not_found' && (
          <div className="flex flex-col items-center justify-center py-24 text-center">
            <div className="flex size-14 items-center justify-center rounded-2xl bg-slate-900 border border-slate-800 text-slate-400 mb-4">
              <Compass className="size-7" />
            </div>
            <h2 className="text-xl font-bold text-white">Page Not Found</h2>
            <p className="text-xs text-slate-400 mt-1.5 max-w-sm">
              The requested route <span className="font-mono text-purple-400">{pathname}</span> does not exist or has been moved.
            </p>
            <button
              onClick={() => navigate('/dashboard')}
              className="mt-6 inline-flex items-center gap-2 rounded-xl bg-purple-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-purple-500 transition-colors"
            >
              Return to Dashboard
            </button>
          </div>
        )}
      </AppShell>
    );
  }

  // Clean, Beautiful Light Mode Landing Page
  return (
    <div className="min-h-screen bg-[var(--color-paper)] text-[var(--color-ink)] selection:bg-amber-100 selection:text-amber-900">
      {/* Sticky Hallmark Navbar */}
      <Navbar
        onOpenAuth={handleOpenAuth}
        onGoToDashboard={() => navigate('/dashboard')}
      />

      {/* Hero Section: Split-Rail Layout with Live Telemetry Workbench */}
      <section className="relative border-b border-[var(--color-rule)] pt-14 pb-16 lg:pt-20 lg:pb-24 bg-gradient-to-b from-[var(--color-paper)] to-[var(--color-paper-2)]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:items-center">
            {/* Left Column: Heading & Value Proposition */}
            <div className="lg:col-span-6 space-y-6">
              {/* Protocol Spec Badge */}
              <div className="inline-flex items-center gap-2 rounded-full border border-[var(--color-rule)] bg-[var(--color-paper-2)] px-3.5 py-1 text-xs font-mono text-[var(--color-ink-2)] shadow-xs">
                <span className="size-2 rounded-full bg-[var(--color-accent)] animate-pulse" />
                <span>Nostr NIP-23 · Google Gemini 3 · Bitcoin Lightning</span>
              </div>

              {/* Main Headline */}
              <h1 className="text-4xl font-bold tracking-tight text-[var(--color-ink)] sm:text-5xl lg:text-6xl leading-[1.08]">
                Turn Nostr notes into curated newsletters.
              </h1>

              {/* Honest Subtitle */}
              <p className="text-base text-[var(--color-ink-2)] sm:text-lg leading-relaxed max-w-xl">
                Autonomous AI digests synthesized from your Kind 1 notes and NIP-23 articles.
                Formatted in responsive HTML layouts, dispatched on recipient local time, monetized in Satoshis.
              </p>

              {/* Action Buttons */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                <button
                  onClick={() => handleOpenAuth('nip07')}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--color-accent)] px-6 py-3.5 text-sm font-bold text-[var(--color-accent-ink)] transition-all hover:bg-[var(--color-accent-hover)] active:translate-y-px shadow-sm hover:shadow-md"
                >
                  <Zap className="size-4 fill-[var(--color-accent-ink)]" />
                  <span>Connect with Nostr</span>
                  <ArrowRight className="size-4" />
                </button>

                <button
                  onClick={() => handleOpenAuth('register')}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--color-rule)] bg-[var(--color-paper-2)] px-6 py-3.5 text-sm font-semibold text-[var(--color-ink)] transition-colors hover:bg-[var(--color-paper-3)] hover:border-[var(--color-ink-2)] active:translate-y-px shadow-xs"
                >
                  <Shield className="size-4 text-[var(--color-ink-2)]" />
                  <span>Generate Keypair</span>
                </button>
              </div>

              {/* Verified Technical Guarantees */}
              <div className="pt-6 border-t border-[var(--color-rule-subtle)] grid grid-cols-3 gap-4 text-left">
                <div className="rounded-lg bg-[var(--color-paper)] p-3 border border-[var(--color-rule)]">
                  <div className="text-xs font-mono font-bold text-[var(--color-accent)]">24 Windows</div>
                  <div className="text-[11px] text-[var(--color-ink-2)] mt-0.5">Local timezone queues</div>
                </div>
                <div className="rounded-lg bg-[var(--color-paper)] p-3 border border-[var(--color-rule)]">
                  <div className="text-xs font-mono font-bold text-[var(--color-ink)]">4 Layouts</div>
                  <div className="text-[11px] text-[var(--color-ink-2)] mt-0.5">Inlined responsive CSS</div>
                </div>
                <div className="rounded-lg bg-[var(--color-paper)] p-3 border border-[var(--color-rule)]">
                  <div className="text-xs font-mono font-bold text-[var(--color-success)]">AES-256-GCM</div>
                  <div className="text-[11px] text-[var(--color-ink-2)] mt-0.5">Encrypted secrets</div>
                </div>
              </div>
            </div>

            {/* Right Column: Interactive Synthesis Workbench */}
            <div className="lg:col-span-6">
              <div className="rounded-xl border border-[var(--color-rule)] bg-[var(--color-paper-2)] overflow-hidden shadow-xl">
                {/* Workbench Top Bar */}
                <div className="flex items-center justify-between border-b border-[var(--color-rule)] bg-[var(--color-paper)] px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Terminal className="size-4 text-[var(--color-accent)]" />
                    <span className="text-xs font-mono font-semibold text-[var(--color-ink)]">
                      pipeline.nostr-synthesis.engine
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="size-2 rounded-full bg-[var(--color-success)] animate-pulse" />
                    <span className="text-[11px] font-mono text-[var(--color-ink-2)] font-medium">wss://relay.damus.io</span>
                  </div>
                </div>

                {/* Pipeline Step Selector Tabs */}
                <div className="grid grid-cols-3 border-b border-[var(--color-rule)] bg-[var(--color-paper-3)] text-xs font-mono">
                  <button
                    onClick={() => setWorkbenchStep('ingest')}
                    className={`py-2.5 px-3 border-r border-[var(--color-rule)] text-center transition-colors ${
                      workbenchStep === 'ingest'
                        ? 'bg-[var(--color-paper-2)] text-[var(--color-accent)] font-bold border-b-2 border-b-[var(--color-accent)]'
                        : 'text-[var(--color-ink-2)] hover:text-[var(--color-ink)]'
                    }`}
                  >
                    1. Ingest (Kind 30023)
                  </button>
                  <button
                    onClick={() => setWorkbenchStep('synthesis')}
                    className={`py-2.5 px-3 border-r border-[var(--color-rule)] text-center transition-colors ${
                      workbenchStep === 'synthesis'
                        ? 'bg-[var(--color-paper-2)] text-[var(--color-accent)] font-bold border-b-2 border-b-[var(--color-accent)]'
                        : 'text-[var(--color-ink-2)] hover:text-[var(--color-ink)]'
                    }`}
                  >
                    2. Gemini AI
                  </button>
                  <button
                    onClick={() => setWorkbenchStep('preview')}
                    className={`py-2.5 px-3 text-center transition-colors ${
                      workbenchStep === 'preview'
                        ? 'bg-[var(--color-paper-2)] text-[var(--color-accent)] font-bold border-b-2 border-b-[var(--color-accent)]'
                        : 'text-[var(--color-ink-2)] hover:text-[var(--color-ink)]'
                    }`}
                  >
                    3. Inlined HTML
                  </button>
                </div>

                {/* Step Content Area */}
                <div className="p-5 font-mono text-xs">
                  {workbenchStep === 'ingest' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-[11px] text-[var(--color-ink-2)] font-medium">
                        <span>EVENT_ID: 9a7b...82f1</span>
                        <span className="rounded bg-[var(--color-paper-3)] px-1.5 py-0.5 text-[var(--color-ink)]">KIND: 30023 (Longform)</span>
                      </div>
                      <div className="rounded-lg bg-[var(--color-paper)] p-3.5 border border-[var(--color-rule)] text-[var(--color-ink)] space-y-1.5 overflow-x-auto text-[11px]">
                        <div><span className="text-[var(--color-accent)] font-bold">pubkey:</span> "npub1der...92z"</div>
                        <div><span className="text-[var(--color-accent)] font-bold">title:</span> "Decentralized Publishing & Sovereign Cash"</div>
                        <div><span className="text-[var(--color-accent)] font-bold">content:</span> "Nostr removes the platform layer between writers and readers..."</div>
                        <div><span className="text-[var(--color-accent)] font-bold">tags:</span> [["t", "bitcoin"], ["t", "nostr"], ["zap", "90%"]]</div>
                      </div>
                      <div className="flex items-center justify-between text-[11px] pt-1">
                        <span className="text-[var(--color-success)] font-medium flex items-center gap-1">
                          <CheckCircle2 className="size-3.5" /> Signature verified via schnorr
                        </span>
                        <button
                          onClick={() => setWorkbenchStep('synthesis')}
                          className="text-[var(--color-accent)] font-bold hover:underline flex items-center gap-1"
                        >
                          Next: Run AI synthesis &rarr;
                        </button>
                      </div>
                    </div>
                  )}

                  {workbenchStep === 'synthesis' && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-[11px] text-[var(--color-ink-2)]">
                        <span className="flex items-center gap-1.5 text-[var(--color-accent)] font-bold">
                          <Cpu className="size-3.5" /> Model: {LANDING_MODEL_FREE_LABEL}
                        </span>
                        <span className="font-sans font-medium text-[var(--color-ink-3)]">Prompt: Editorial Synthesis</span>
                      </div>
                      <div className="rounded-lg bg-[var(--color-paper)] p-3.5 border border-[var(--color-rule)] space-y-2 text-[11px]">
                        <div className="text-[var(--color-ink)] font-bold font-sans text-xs">
                          Weekly Decentralized Dispatch #42
                        </div>
                        <p className="font-sans text-[11px] leading-relaxed text-[var(--color-ink-2)]">
                          • Nostr NIP-23 architecture establishes censorship-resistant content distribution without centralized host lock-in.<br />
                          • Recipient timezone routing optimizes email engagement across global reader hubs.<br />
                          • Pay-per-dispatch satoshi micropayments eliminate SaaS credit card subscriptions.
                        </p>
                      </div>
                      <div className="flex items-center justify-between text-[11px] pt-1">
                        <span className="text-[var(--color-ink-3)] font-mono">Cost: {SYNTHESIS_CREDIT_COST} credits</span>
                        <button
                          onClick={() => setWorkbenchStep('preview')}
                          className="text-[var(--color-accent)] font-bold hover:underline flex items-center gap-1"
                        >
                          Next: Inspect inlined email &rarr;
                        </button>
                      </div>
                    </div>
                  )}

                  {workbenchStep === 'preview' && (
                    <div className="space-y-3 font-sans">
                      <div className="rounded-lg bg-white p-4 text-slate-900 border border-slate-300 shadow-xs space-y-2.5 text-xs">
                        <div className="border-b border-slate-200 pb-2 flex justify-between items-center text-[10px] text-slate-500 font-mono">
                          <span>FROM: newsletter@relay-edge.net</span>
                          <span className="text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">Inlined CSS (Universal)</span>
                        </div>
                        <h4 className="font-bold text-sm text-slate-900 font-serif">
                          Weekly Decentralized Dispatch #42
                        </h4>
                        <p className="text-[11px] leading-relaxed text-slate-700">
                          Welcome to this week's curated notes from the Nostr network. Here are the key developments in sovereign publishing...
                        </p>
                        <div className="pt-2 border-t border-slate-100 flex justify-between items-center text-[10px] text-slate-500">
                          <span className="font-medium text-amber-700">⚡ 21 sats zap attached</span>
                          <span className="font-mono text-slate-400">Unsubscribe via NIP-01</span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono text-[var(--color-ink-2)]">
                        <span>Dispatch: Cloudflare Queues</span>
                        <button
                          onClick={() => setWorkbenchStep('ingest')}
                          className="text-[var(--color-accent)] font-bold hover:underline"
                        >
                          Restart simulation
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities Section: 3 Tactile Feature Pillars */}
      <section id="features" className="border-b border-[var(--color-rule)] py-20 bg-[var(--color-paper)]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl">
            <div className="text-xs font-mono font-bold text-[var(--color-accent)] uppercase tracking-wider">
              Core Capabilities
            </div>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-[var(--color-ink)] sm:text-4xl">
              Engineered for writers, curators, and protocol builders.
            </h2>
            <p className="mt-3 text-sm text-[var(--color-ink-2)] leading-relaxed">
              No bloated CRM interfaces or recurring credit card lock-ins. A clean, sovereign newsletter engine designed around Nostr and Bitcoin.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-3">
            {/* Pillar 1: Nostr Ingestion */}
            <div className="rounded-xl border border-[var(--color-rule)] bg-[var(--color-paper-2)] p-6 space-y-4 hover:border-[var(--color-accent)] hover:shadow-md transition-all">
              <div className="flex size-10 items-center justify-center rounded-lg bg-[var(--color-paper-3)] text-[var(--color-accent)] border border-[var(--color-rule)]">
                <Radio className="size-5" />
              </div>
              <h3 className="text-lg font-bold text-[var(--color-ink)]">
                Multi-Relay Ingestion
              </h3>
              <p className="text-xs leading-relaxed text-[var(--color-ink-2)]">
                Directly queries user-configured Nostr relays for Kind 1 notes and NIP-23 articles. Automatically dedupes events and checks Schnorr signatures client-side and at the edge.
              </p>
              <div className="pt-2 flex items-center gap-2 text-[11px] font-mono text-[var(--color-accent)] font-medium">
                <span>NIP-01 · NIP-23 · NIP-65</span>
              </div>
            </div>

            {/* Pillar 2: AI Curation & Synthesis */}
            <div id="synthesis" className="rounded-xl border border-[var(--color-rule)] bg-[var(--color-paper-2)] p-6 space-y-4 hover:border-[var(--color-accent)] hover:shadow-md transition-all">
              <div className="flex size-10 items-center justify-center rounded-lg bg-[var(--color-paper-3)] text-[var(--color-accent)] border border-[var(--color-rule)]">
                <Cpu className="size-5" />
              </div>
              <h3 className="text-lg font-bold text-[var(--color-ink)]">
                Gemini 3 Curation
              </h3>
              <p className="text-xs leading-relaxed text-[var(--color-ink-2)]">
                Uses Google Gemini models to synthesize high-signal digests. Customize your publication voice, generate structured key takeaways, and translate into {LANGUAGES.map((language) => language.code.toUpperCase()).join(', ')}.
              </p>
              <div className="pt-2 flex items-center gap-2 text-[11px] font-mono text-[var(--color-accent)] font-medium">
                <span>{LANDING_MODEL_FREE_LABEL} / {LANDING_MODEL_PREMIUM_LABEL}</span>
              </div>
            </div>

            {/* Pillar 3: Distributed Timezone Queues */}
            <div className="rounded-xl border border-[var(--color-rule)] bg-[var(--color-paper-2)] p-6 space-y-4 hover:border-[var(--color-accent)] hover:shadow-md transition-all">
              <div className="flex size-10 items-center justify-center rounded-lg bg-[var(--color-paper-3)] text-[var(--color-accent)] border border-[var(--color-rule)]">
                <Clock className="size-5" />
              </div>
              <h3 className="text-lg font-bold text-[var(--color-ink)]">
                24-Hour Timezone Dispatch
              </h3>
              <p className="text-xs leading-relaxed text-[var(--color-ink-2)]">
                Recipients receive digests at their optimal local reading hour (e.g. 08:00 AM in Tokyo, Berlin, or New York) via Cloudflare Queues and hourly cron triggers.
              </p>
              <div className="pt-2 flex items-center gap-2 text-[11px] font-mono text-[var(--color-accent)] font-medium">
                <span>Edge Queues · Native Cloudflare Email</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Product Experience Tour: Real Dashboard & Studio Previews */}
      <section id="product-tour" className="border-b border-[var(--color-rule)] py-20 bg-[var(--color-paper-2)]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="max-w-2xl space-y-2">
              <div className="text-xs font-mono font-bold text-[var(--color-accent)] uppercase tracking-wider">
                Product Experience
              </div>
              <h2 className="text-3xl font-bold tracking-tight text-[var(--color-ink)] sm:text-4xl">
                A sovereign publishing workspace designed for speed.
              </h2>
              <p className="text-sm text-[var(--color-ink-2)] leading-relaxed">
                Experience end-to-end decentralized newsletter creation. Direct relay queries, Gemini AI synthesis, automated timezone routing, and Lightning satoshi balance telemetry.
              </p>
            </div>

            {/* Tour Switcher Tabs */}
            <div className="inline-flex rounded-xl border border-[var(--color-rule)] bg-[var(--color-paper)] p-1 text-xs font-mono shadow-xs shrink-0 self-start md:self-auto">
              <button
                onClick={() => setActiveTourTab('studio')}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-medium transition-all ${
                  activeTourTab === 'studio'
                    ? 'bg-[var(--color-accent)] text-[var(--color-accent-ink)] font-bold shadow-xs'
                    : 'text-[var(--color-ink-2)] hover:text-[var(--color-ink)]'
                }`}
              >
                <Sparkles className="size-3.5" />
                <span>Publishing Studio</span>
              </button>
              <button
                onClick={() => setActiveTourTab('dashboard')}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-medium transition-all ${
                  activeTourTab === 'dashboard'
                    ? 'bg-[var(--color-accent)] text-[var(--color-accent-ink)] font-bold shadow-xs'
                    : 'text-[var(--color-ink-2)] hover:text-[var(--color-ink)]'
                }`}
              >
                <Layers className="size-3.5" />
                <span>Dashboard & Metrics</span>
              </button>
              <button
                onClick={() => setActiveTourTab('providers')}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-medium transition-all ${
                  activeTourTab === 'providers'
                    ? 'bg-[var(--color-accent)] text-[var(--color-accent-ink)] font-bold shadow-xs'
                    : 'text-[var(--color-ink-2)] hover:text-[var(--color-ink)]'
                }`}
              >
                <Sliders className="size-3.5" />
                <span>Relays & Providers</span>
              </button>
            </div>
          </div>

          {/* Active Preview Frame */}
          <div className="mt-10 rounded-2xl border border-[var(--color-rule)] bg-[var(--color-paper)] p-2 sm:p-4 shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--color-rule)] px-3 py-2.5 bg-[var(--color-paper-2)] rounded-t-xl mb-3">
              <div className="flex items-center gap-2">
                <span className="size-3 rounded-full bg-rose-400/80 inline-block" />
                <span className="size-3 rounded-full bg-amber-400/80 inline-block" />
                <span className="size-3 rounded-full bg-emerald-400/80 inline-block" />
                <span className="ml-2 text-xs font-mono text-[var(--color-ink-3)] hidden sm:inline-block">
                  {activeTourTab === 'studio' && 'workspace.nostr-newsletter.app/studio'}
                  {activeTourTab === 'dashboard' && 'workspace.nostr-newsletter.app/dashboard'}
                  {activeTourTab === 'providers' && 'workspace.nostr-newsletter.app/settings'}
                </span>
              </div>
              <button
                onClick={() => {
                  if (activeTourTab === 'studio') {
                    setLightboxImage({
                      url: '/images/previews/newsletter-studio-preview.png',
                      title: 'Newsletter Studio Editor',
                      category: 'AI Synthesis & Live Compiler',
                      description: 'Dual-pane workspace with browser Nostr relay ingestion, Google Gemini synthesis parameters, and live HTML/Plain-Text preview.',
                    });
                  } else if (activeTourTab === 'dashboard') {
                    setLightboxImage({
                      url: '/images/previews/dashboard-preview.png',
                      title: 'Publisher Telemetry Dashboard',
                      category: 'Metrics & 24-Timezone Queues',
                      description: 'Live campaign overview, subscriber growth tracking, Satoshi credit balance telemetry, and timezone delivery schedules.',
                    });
                  } else {
                    setLightboxImage({
                      url: '/images/previews/provider-settings-preview.png',
                      title: 'Gateway & Provider Management',
                      category: 'Zero Lock-in Infrastructure',
                      description: 'Configure verified Resend or Mailchimp credentials, NWC Lightning Wallets, and custom Nostr relays.',
                    });
                  }
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--color-paper-3)] hover:bg-[var(--color-rule-subtle)] text-[11px] font-mono text-[var(--color-ink-2)] transition-colors"
                title="Expand full resolution"
              >
                <Maximize2 className="size-3.5" />
                <span>Full Resolution</span>
              </button>
            </div>

            <div
              className="relative group cursor-pointer overflow-hidden rounded-xl bg-slate-950 border border-[var(--color-rule)]"
              onClick={() => {
                if (activeTourTab === 'studio') {
                  setLightboxImage({
                    url: '/images/previews/newsletter-studio-preview.png',
                    title: 'Newsletter Studio Editor',
                    category: 'AI Synthesis & Live Compiler',
                    description: 'Dual-pane workspace with browser Nostr relay ingestion, Google Gemini synthesis parameters, and live HTML/Plain-Text preview.',
                  });
                } else if (activeTourTab === 'dashboard') {
                  setLightboxImage({
                    url: '/images/previews/dashboard-preview.png',
                    title: 'Publisher Telemetry Dashboard',
                    category: 'Metrics & 24-Timezone Queues',
                    description: 'Live campaign overview, subscriber growth tracking, Satoshi credit balance telemetry, and timezone delivery schedules.',
                  });
                } else {
                  setLightboxImage({
                    url: '/images/previews/provider-settings-preview.png',
                    title: 'Gateway & Provider Management',
                    category: 'Zero Lock-in Infrastructure',
                    description: 'Configure verified Resend or Mailchimp credentials, NWC Lightning Wallets, and custom Nostr relays.',
                  });
                }
              }}
            >
              {activeTourTab === 'studio' && (
                <img
                  src="/images/previews/newsletter-studio-preview.png"
                  alt="Nostr Newsletter Studio workspace with live AI synthesis and template preview"
                  className="w-full h-auto object-cover rounded-lg transition-transform duration-300 group-hover:scale-[1.01]"
                  loading="lazy"
                />
              )}
              {activeTourTab === 'dashboard' && (
                <img
                  src="/images/previews/dashboard-preview.png"
                  alt="Nostr Newsletter Dashboard with subscriber metrics and satoshi balance telemetry"
                  className="w-full h-auto object-cover rounded-lg transition-transform duration-300 group-hover:scale-[1.01]"
                  loading="lazy"
                />
              )}
              {activeTourTab === 'providers' && (
                <img
                  src="/images/previews/provider-settings-preview.png"
                  alt="Nostr Newsletter Provider settings with email dispatch gateways and NWC Lightning wallet"
                  className="w-full h-auto object-cover rounded-lg transition-transform duration-300 group-hover:scale-[1.01]"
                  loading="lazy"
                />
              )}

              {/* Hover Overlay Hint */}
              <div className="absolute inset-0 bg-slate-950/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                <div className="bg-slate-900/90 text-white text-xs font-mono px-3.5 py-1.5 rounded-full border border-slate-700 shadow-lg flex items-center gap-2">
                  <Maximize2 className="size-3.5 text-[var(--color-accent)]" />
                  <span>Click to expand high-resolution preview</span>
                </div>
              </div>
            </div>

            {/* Feature Callouts under active preview */}
            <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-[var(--color-rule-subtle)] text-left">
              {activeTourTab === 'studio' && (
                <>
                  <div className="p-3 rounded-lg bg-[var(--color-paper-2)] border border-[var(--color-rule)]">
                    <div className="text-xs font-bold text-[var(--color-ink)]">Browser Relay Queries</div>
                    <div className="text-[11px] text-[var(--color-ink-2)] mt-0.5">Queries user relays directly via WebSocket without backend relay bottlenecks.</div>
                  </div>
                  <div className="p-3 rounded-lg bg-[var(--color-paper-2)] border border-[var(--color-rule)]">
                    <div className="text-xs font-bold text-[var(--color-ink)]">Gemini 3 Curation</div>
                    <div className="text-[11px] text-[var(--color-ink-2)] mt-0.5">Custom prompt tone instructions, takeaways, and {LANGUAGES.length}-language translation.</div>
                  </div>
                  <div className="p-3 rounded-lg bg-[var(--color-paper-2)] border border-[var(--color-rule)]">
                    <div className="text-xs font-bold text-[var(--color-ink)]">Inlined CSS Engine</div>
                    <div className="text-[11px] text-[var(--color-ink-2)] mt-0.5">Compiles responsive HTML & text fallbacks ready for 40+ email clients.</div>
                  </div>
                </>
              )}
              {activeTourTab === 'dashboard' && (
                <>
                  <div className="p-3 rounded-lg bg-[var(--color-paper-2)] border border-[var(--color-rule)]">
                    <div className="text-xs font-bold text-[var(--color-ink)]">Live Reader Growth</div>
                    <div className="text-[11px] text-[var(--color-ink-2)] mt-0.5">Track active subscriber counts, engagement rates, and unsubscribe NIPs.</div>
                  </div>
                  <div className="p-3 rounded-lg bg-[var(--color-paper-2)] border border-[var(--color-rule)]">
                    <div className="text-xs font-bold text-[var(--color-ink)]">24 Timezone Windows</div>
                    <div className="text-[11px] text-[var(--color-ink-2)] mt-0.5">Hourly queue dispatches deliver digests at 08:00 AM recipient local time.</div>
                  </div>
                  <div className="p-3 rounded-lg bg-[var(--color-paper-2)] border border-[var(--color-rule)]">
                    <div className="text-xs font-bold text-[var(--color-ink)]">Pay-As-You-Go Credits</div>
                    <div className="text-[11px] text-[var(--color-ink-2)] mt-0.5">Real-time Satoshi balance with one-click Lightning invoice top-ups.</div>
                  </div>
                </>
              )}
              {activeTourTab === 'providers' && (
                <>
                  <div className="p-3 rounded-lg bg-[var(--color-paper-2)] border border-[var(--color-rule)]">
                    <div className="text-xs font-bold text-[var(--color-ink)]">Cloudflare Email & Resend</div>
                    <div className="text-[11px] text-[var(--color-ink-2)] mt-0.5">Native worker sending or dedicated Resend/Mailchimp integration endpoints.</div>
                  </div>
                  <div className="p-3 rounded-lg bg-[var(--color-paper-2)] border border-[var(--color-rule)]">
                    <div className="text-xs font-bold text-[var(--color-ink)]">Nostr Wallet Connect</div>
                    <div className="text-[11px] text-[var(--color-ink-2)] mt-0.5">Automated satoshi top-ups via NIP-47 remote Lightning wallets.</div>
                  </div>
                  <div className="p-3 rounded-lg bg-[var(--color-paper-2)] border border-[var(--color-rule)]">
                    <div className="text-xs font-bold text-[var(--color-ink)]">AES-256-GCM Vault</div>
                    <div className="text-[11px] text-[var(--color-ink-2)] mt-0.5">All API keys, secrets, and connection strings encrypted at rest at the edge.</div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Templates Showcase: Inlined Email Layouts */}
      <section id="templates" className="border-b border-[var(--color-rule)] py-20 bg-[var(--color-paper)]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="max-w-2xl">
              <div className="text-xs font-mono font-bold text-[var(--color-accent)] uppercase tracking-wider">
                Layout Engine
              </div>
              <h2 className="mt-2 text-3xl font-bold tracking-tight text-[var(--color-ink)] sm:text-4xl">
                4 Universal Email Templates
              </h2>
              <p className="mt-3 text-sm text-[var(--color-ink-2)]">
                Tested against 40+ mail clients with pre-inlined styles, high-contrast typography, and ASCII fallbacks.
              </p>
            </div>
            <div className="text-xs font-mono text-[var(--color-ink-3)] font-medium">
              40+ mail clients tested • Zero tracking pixels
            </div>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {TEMPLATE_SHOWCASE.map((tmpl) => (
              <div
                key={tmpl.slug}
                className="group flex flex-col rounded-xl border border-[var(--color-rule)] bg-[var(--color-paper-2)] overflow-hidden hover:border-[var(--color-accent)] hover:shadow-lg transition-all"
              >
                {/* Template Thumbnail with Zoom Trigger */}
                <div
                  className="relative h-48 bg-slate-950 overflow-hidden cursor-pointer border-b border-[var(--color-rule)]"
                  onClick={() =>
                    setLightboxImage({
                      url: tmpl.image,
                      title: tmpl.name,
                      category: tmpl.category,
                      description: tmpl.description,
                    })
                  }
                >
                  <img
                    src={tmpl.image}
                    alt={`${tmpl.name} email newsletter template layout`}
                    className="w-full h-full object-cover object-top transition-transform duration-300 group-hover:scale-105"
                    loading="lazy"
                  />
                  <div className="absolute top-2.5 right-2.5">
                    <span className="rounded-full bg-slate-900/85 backdrop-blur-xs px-2.5 py-0.5 text-[10px] font-mono font-semibold text-white border border-slate-700 shadow-xs">
                      {tmpl.badge}
                    </span>
                  </div>
                  <div className="absolute inset-0 bg-slate-950/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-900/90 text-white text-[11px] font-mono border border-slate-700 shadow-md">
                      <Maximize2 className="size-3 text-[var(--color-accent)]" />
                      <span>Inspect Template</span>
                    </span>
                  </div>
                </div>

                {/* Template Meta Info */}
                <div className="p-5 flex-1 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center justify-between">
                      <h4 className="font-bold text-sm text-[var(--color-ink)]">{tmpl.name}</h4>
                      <span className="text-[10px] font-mono text-[var(--color-accent)] font-semibold">{tmpl.category}</span>
                    </div>
                    <p className="text-xs text-[var(--color-ink-2)] mt-1.5 leading-relaxed">
                      {tmpl.description}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-[var(--color-rule-subtle)] flex flex-wrap gap-1.5">
                    {tmpl.features.map((feat) => (
                      <span
                        key={feat}
                        className="rounded bg-[var(--color-paper-3)] px-2 py-0.5 text-[10px] font-mono text-[var(--color-ink-2)]"
                      >
                        {feat}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Sat-Based Pricing Section */}
      <section id="pricing" className="border-b border-[var(--color-rule)] py-20 bg-[var(--color-paper)]">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto">
            <div className="text-xs font-mono font-bold text-[var(--color-accent)] uppercase tracking-wider">
              Monetization
            </div>
            <h2 className="mt-2 text-3xl font-bold tracking-tight text-[var(--color-ink)] sm:text-4xl">
              Pay in Satoshis. No credit card subscriptions.
            </h2>
            <p className="mt-3 text-sm text-[var(--color-ink-2)]">
              Top up credits on-demand via BOLT-11 Lightning invoices or automated NIP-47 Nostr Wallet Connect.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 gap-6 sm:grid-cols-3">
            {/* Tier 1: Starter */}
            <div className="rounded-xl border border-[var(--color-rule)] bg-[var(--color-paper-2)] p-6 space-y-4 text-left shadow-xs hover:shadow-md transition-all">
              <div className="text-xs font-mono font-bold text-[var(--color-ink-3)] uppercase">{STARTER_PACKAGE.name}</div>
              <div className="flex items-baseline gap-1">
                <span className="text-3xl font-bold text-[var(--color-ink)]">{formatLandingNumber(STARTER_PACKAGE.priceSats)}</span>
                <span className="text-xs font-mono font-bold text-[var(--color-accent)]">SATS</span>
              </div>
              <p className="text-xs text-[var(--color-ink-2)]">
                {formatLandingNumber(STARTER_PACKAGE.credits)} Credits · {synthesesForCredits(STARTER_PACKAGE.credits)} AI syntheses or{' '}
                {formatLandingNumber(deliveriesForCredits(STARTER_PACKAGE.credits))} email deliveries. Perfect for testing and individual dispatches.
              </p>
              <ul className="text-xs text-[var(--color-ink-2)] space-y-2 pt-2 border-t border-[var(--color-rule-subtle)]">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-3.5 text-[var(--color-success)]" />
                  <span>4 Standard Email Templates</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-3.5 text-[var(--color-success)]" />
                  <span>NIP-07 & nsec Authentication</span>
                </li>
              </ul>
              <button
                onClick={() => handleOpenAuth('register')}
                className="w-full rounded-lg border border-[var(--color-rule)] bg-[var(--color-paper)] py-2.5 text-xs font-bold text-[var(--color-ink)] hover:bg-[var(--color-paper-3)] transition-colors"
              >
                Get Started
              </button>
            </div>

            {/* Tier 2: Creator Pro (Featured) */}
            <div className="rounded-xl border-2 border-[var(--color-accent)] bg-[var(--color-paper-2)] p-6 space-y-4 text-left relative shadow-lg">
              {GROWTH_PACKAGE.popular && (
                <div className="absolute -top-3 right-4 rounded-full bg-[var(--color-accent)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--color-accent-ink)] font-mono">
                  POPULAR
                </div>
              )}
              <div className="text-xs font-mono font-bold text-[var(--color-accent)] uppercase">{GROWTH_PACKAGE.name}</div>
              <div className="flex items-baseline gap-1">
                <span className="text-3xl font-bold text-[var(--color-ink)]">{formatLandingNumber(GROWTH_PACKAGE.priceSats)}</span>
                <span className="text-xs font-mono font-bold text-[var(--color-accent)]">SATS</span>
              </div>
              <p className="text-xs text-[var(--color-ink-2)]">
                {formatLandingNumber(GROWTH_PACKAGE.credits)} Credits · {synthesesForCredits(GROWTH_PACKAGE.credits)} AI syntheses or{' '}
                {formatLandingNumber(deliveriesForCredits(GROWTH_PACKAGE.credits))} email deliveries. Designed for growing publications.
              </p>
              <ul className="text-xs text-[var(--color-ink-2)] space-y-2 pt-2 border-t border-[var(--color-rule-subtle)]">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-3.5 text-[var(--color-accent)]" />
                  <span>Multi-Lingual AI Translation</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-3.5 text-[var(--color-accent)]" />
                  <span>24 Timezone Distribution</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-3.5 text-[var(--color-accent)]" />
                  <span>Custom Outgoing Webhooks</span>
                </li>
              </ul>
              <button
                onClick={() => handleOpenAuth('nip07')}
                className="w-full rounded-lg bg-[var(--color-accent)] py-2.5 text-xs font-bold text-[var(--color-accent-ink)] hover:bg-[var(--color-accent-hover)] transition-all shadow-sm"
              >
                Top Up with Lightning
              </button>
            </div>

            {/* Tier 3: Scale Publisher */}
            <div className="rounded-xl border border-[var(--color-rule)] bg-[var(--color-paper-2)] p-6 space-y-4 text-left shadow-xs hover:shadow-md transition-all">
              <div className="text-xs font-mono font-bold text-[var(--color-ink-3)] uppercase">{PRO_PACKAGE.name}</div>
              <div className="flex items-baseline gap-1">
                <span className="text-3xl font-bold text-[var(--color-ink)]">{formatLandingNumber(PRO_PACKAGE.priceSats)}</span>
                <span className="text-xs font-mono font-bold text-[var(--color-accent)]">SATS</span>
              </div>
              <p className="text-xs text-[var(--color-ink-2)]">
                {formatLandingNumber(PRO_PACKAGE.credits)} Credits · {synthesesForCredits(PRO_PACKAGE.credits)} AI syntheses or{' '}
                {formatLandingNumber(deliveriesForCredits(PRO_PACKAGE.credits))} email deliveries. Dedicated relay priority and custom Resend/Mailchimp integration endpoints.
              </p>
              <ul className="text-xs text-[var(--color-ink-2)] space-y-2 pt-2 border-t border-[var(--color-rule-subtle)]">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-3.5 text-[var(--color-success)]" />
                  <span>Unlimited Relay Subscriptions</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="size-3.5 text-[var(--color-success)]" />
                  <span>High-Capacity Edge Queues</span>
                </li>
              </ul>
              <button
                onClick={() => handleOpenAuth('register')}
                className="w-full rounded-lg border border-[var(--color-rule)] bg-[var(--color-paper)] py-2.5 text-xs font-bold text-[var(--color-ink)] hover:bg-[var(--color-paper-3)] transition-colors"
              >
                Get Started
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Ft5 Statement Footer */}
      <footer className="py-12 bg-[var(--color-paper)] text-xs text-[var(--color-ink-2)]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 gap-8 md:grid-cols-4 pb-8 border-b border-[var(--color-rule)]">
            {/* Col 1 */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <div className="flex size-7 items-center justify-center rounded bg-[var(--color-paper-2)] border border-[var(--color-rule)] text-[var(--color-accent)]">
                  <Radio className="size-4" />
                </div>
                <span className="font-bold text-[var(--color-ink)]">NostrLetter</span>
              </div>
              <p className="text-xs text-[var(--color-ink-2)] leading-relaxed">
                Autonomous AI newsletter digests synthesized from Nostr notes. Decentralized identity, Lightning monetization.
              </p>
            </div>

            {/* Col 2: Supported NIPs */}
            <div className="space-y-2">
              <div className="font-mono text-xs font-bold text-[var(--color-ink)]">Supported NIPs</div>
              <ul className="space-y-1 font-mono text-[11px] text-[var(--color-ink-2)]">
                <li>• NIP-01: Base Protocol & Signatures</li>
                <li>• NIP-07: Browser Extension Auth</li>
                <li>• NIP-23: Long-Form Content</li>
                <li>• NIP-46: Nostr Connect (Bunker)</li>
                <li>• NIP-47: Nostr Wallet Connect (NWC)</li>
                <li>• NIP-98: HTTP Auth Tokens</li>
              </ul>
            </div>

            {/* Col 3: Architecture & Edge */}
            <div className="space-y-2">
              <div className="font-mono text-xs font-bold text-[var(--color-ink)]">Edge Infrastructure</div>
              <ul className="space-y-1 text-[11px] text-[var(--color-ink-2)]">
                <li>• Cloudflare Workers & D1 Database</li>
                <li>• Cloudflare Queues (24 TZ Windows)</li>
                <li>• Google Gemini 3 Multi-Lingual AI</li>
                <li>• AES-256-GCM Secret Encryption</li>
              </ul>
            </div>

            {/* Col 4: Open Source */}
            <div className="space-y-2">
              <div className="font-mono text-xs font-bold text-[var(--color-ink)]">Open Source</div>
              <p className="text-[11px] text-[var(--color-ink-2)]">
                MIT Licensed. Built for the global Nostr & Bitcoin developer community.
              </p>
              <a
                href="https://github.com/delirehberi/nostr-newsletter"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[var(--color-accent)] hover:underline pt-1 font-medium"
              >
                <span>View on GitHub</span>
                <ExternalLink className="size-3" />
              </a>
            </div>
          </div>

          <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] text-[var(--color-ink-3)]">
            <div>
              &copy; {new Date().getFullYear()} Nostr Newsletter. Zero tracking pixels. Zero telemetry sellouts.
            </div>
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1 text-[var(--color-ink-2)]">
                <Lock className="size-3 text-[var(--color-success)]" /> Encrypted at rest
              </span>
              <span>•</span>
              <span className="flex items-center gap-1 text-[var(--color-ink-2)]">
                <Zap className="size-3 text-[var(--color-accent)]" /> Bitcoin Lightning Native
              </span>
            </div>
          </div>
        </div>
      </footer>

      {/* Auth Modal */}
      <AuthModal
        isOpen={effectiveAuthModalOpen}
        onClose={handleCloseAuth}
        initialTab={effectiveAuthTab}
      />

      {/* High-Resolution Template & App Screenshot Lightbox Modal */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/85 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => setLightboxImage(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="relative flex flex-col max-h-[92vh] max-w-5xl w-full rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-slate-950/90">
              <div className="flex items-center gap-3">
                <h3 className="text-sm font-bold text-white">{lightboxImage.title}</h3>
                {lightboxImage.category && (
                  <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[10px] font-mono text-[var(--color-accent)] border border-slate-700">
                    {lightboxImage.category}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={lightboxImage.url}
                  target="_blank"
                  rel="noreferrer"
                  className="hidden sm:inline-flex items-center gap-1 text-[11px] font-mono text-slate-400 hover:text-white transition-colors"
                >
                  <span>Open Full Size</span>
                  <ExternalLink className="size-3" />
                </a>
                <button
                  onClick={() => setLightboxImage(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                  aria-label="Close modal"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>

            {/* Modal Image Container */}
            <div className="flex-1 overflow-auto p-4 bg-slate-950/50 flex items-center justify-center">
              <img
                src={lightboxImage.url}
                alt={lightboxImage.title}
                className="max-h-[68vh] w-auto max-w-full object-contain rounded-lg border border-slate-800 shadow-lg"
              />
            </div>

            {/* Modal Footer Description */}
            {lightboxImage.description && (
              <div className="px-5 py-3 border-t border-slate-800 bg-slate-950/80 text-xs text-slate-300 leading-relaxed flex items-center justify-between">
                <span>{lightboxImage.description}</span>
                <span className="text-[10px] font-mono text-slate-500 shrink-0 ml-4 hidden sm:inline">
                  ESC or click outside to dismiss
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function App() {
  return (
    <AuthProvider>
      <RouterProvider>
        <AppContent />
      </RouterProvider>
    </AuthProvider>
  );
}

export default App;
