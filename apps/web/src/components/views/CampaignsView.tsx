import { useState, useEffect } from 'react';
import {
  Send,
  Plus,
  Globe,
  AlertCircle,
  Loader2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  type CampaignItem,
  type NewsletterItem,
  type ProviderItem,
} from '../../lib/api';
import { selectCampaignSenderProvider } from '../../lib/campaign-provider';
import { Alert } from '../ui/Alert';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Modal } from '../ui/Modal';
import { PageHeader } from '../ui/PageHeader';
import { StatusBadge, type StatusTone } from '../ui/StatusBadge';
import { Link } from '../../context/RouterContext';
import { PROVIDER_DRIVER_OPTIONS } from './settings/emailProviderOptions';

const EMAIL_SETTINGS_PATH = '/settings/email';

interface CampaignsViewProps {
  initialNewsletterId?: string | null;
}

const CAMPAIGNS_PAGE_SIZE = 20;
const CAMPAIGN_STATUS_TONES: Partial<Record<string, StatusTone>> = {
  completed: 'success',
  scheduled: 'info',
  dispatching: 'warning',
};

export function CampaignsView({ initialNewsletterId }: CampaignsViewProps = {}) {
  const { client, balanceCredits, refreshBalance } = useAuth();

  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [campaignPage, setCampaignPage] = useState<number>(1);
  const [campaignTotal, setCampaignTotal] = useState<number>(0);
  const [campaignsReloadKey, setCampaignsReloadKey] = useState<number>(0);
  const [newsletters, setNewsletters] = useState<NewsletterItem[]>([]);
  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Wizard state
  const [isWizardOpen, setIsWizardOpen] = useState<boolean>(Boolean(initialNewsletterId));
  const [wizardStep, setWizardStep] = useState<number>(1);
  const [campaignName, setCampaignName] = useState<string>('');
  const [selectedNewsletterId, setSelectedNewsletterId] = useState<string>(initialNewsletterId || '');
  const [subject, setSubject] = useState<string>('');
  const [dispatchMode, setDispatchMode] = useState<'immediate' | 'timezone_window' | 'scheduled_utc'>('timezone_window');
  const [targetLocalHour] = useState<number>(8);
  const [estimation, setEstimation] = useState<{
    totalEligibleSubscribers: number;
    estimatedCreditCost: number;
    effectiveFromEmail?: string;
    balanceCredits: number;
    hasSufficientCredits: boolean;
    timezoneBuckets: { timezone: string; count: number; hourOffset: number }[];
  } | null>(null);

  const [isEstimating, setIsEstimating] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [campaignIdPendingCancel, setCampaignIdPendingCancel] = useState<string | null>(null);

  const senderProvider = selectCampaignSenderProvider(providers);
  const hasProviderKeys = providers.length > 0;
  const senderBlocked = hasProviderKeys && !senderProvider;

  const loadCampaigns = async (page: number, signal?: AbortSignal) => {
    setIsLoading(true);
    try {
      const res = await client.listCampaigns(page, CAMPAIGNS_PAGE_SIZE, signal);
      if (signal?.aborted) return;
      if (!res.success || !res.data) {
        throw new Error(res.error || 'Failed to load campaigns');
      }
      setLoadError(null);
      setCampaigns(res.data.items || []);
      setCampaignTotal(res.data.total ?? 0);
    } catch (err) {
      if (signal?.aborted) return;
      setLoadError((err as Error).message);
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    loadCampaigns(campaignPage, controller.signal);
    return () => controller.abort();
  }, [client, campaignPage, campaignsReloadKey]);

  const refreshCampaigns = () => setCampaignsReloadKey((key) => key + 1);
  const campaignTotalPages = Math.max(1, Math.ceil(campaignTotal / CAMPAIGNS_PAGE_SIZE));

  const loadData = async () => {
    try {
      const [newsRes, provRes] = await Promise.all([
        client.listNewsletters(1, 50, 'ready'),
        client.listProviders(),
      ]);

      if (!newsRes.success || !newsRes.data) {
        throw new Error(newsRes.error || 'Failed to load editions');
      }
      if (!provRes.success || !provRes.data) {
        throw new Error(provRes.error || 'Failed to load sender providers');
      }
      setNewsletters(newsRes.data.items || []);
      setProviders(provRes.data);
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleEstimate = async () => {
    if (!selectedNewsletterId || senderBlocked) return;
    setIsEstimating(true);
    setStatusMessage(null);
    try {
      const res = await client.estimateCampaign({
        newsletterId: selectedNewsletterId,
        providerKeyId: senderProvider?.id,
        provider: senderProvider?.provider,
      });

      if (res.success && res.data) {
        setEstimation(res.data);
        setWizardStep(3);
      } else {
        throw new Error(res.error || 'Failed to estimate campaign cost');
      }
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setIsEstimating(false);
    }
  };

  const handleScheduleCampaign = async () => {
    if (!campaignName.trim() || !selectedNewsletterId) return;
    setIsSubmitting(true);
    setStatusMessage(null);
    try {
      const res = await client.createCampaign({
        name: campaignName.trim(),
        newsletterId: selectedNewsletterId,
        providerKeyId: senderProvider?.id,
        provider: senderProvider?.provider,
        subject: subject.trim() || campaignName.trim(),
        dispatchMode,
        targetLocalHour: dispatchMode === 'timezone_window' ? targetLocalHour : undefined,
      });

      if (res.success) {
        setIsWizardOpen(false);
        setWizardStep(1);
        setCampaignName('');
        setSelectedNewsletterId('');
        setSubject('');
        setStatusMessage({ type: 'success', text: 'Campaign scheduled successfully!' });
        await refreshBalance();
        setCampaignPage(1);
        refreshCampaigns();
        loadData();
      } else {
        throw new Error(res.error || 'Failed to schedule campaign');
      }
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelCampaign = async (id: string) => {
    setCampaignIdPendingCancel(null);
    try {
      const res = await client.cancelCampaign(id);
      if (!res.success) {
        throw new Error(res.error || 'Failed to cancel campaign');
      }
      refreshCampaigns();
      loadData();
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    }
  };

  const senderFromEmail =
    senderProvider?.fromEmail || estimation?.effectiveFromEmail || 'Built-in platform sender';
  const senderDriverLabel = senderProvider
    ? PROVIDER_DRIVER_OPTIONS.find((option) => option.value === senderProvider.provider)?.label ?? senderProvider.provider
    : null;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <PageHeader
          title="Campaigns"
          description="Dispatch newsletters across global timezone windows or immediately to subscribers."
        />

        <button
          onClick={() => {
            setStatusMessage(null);
            setIsWizardOpen(true);
            setWizardStep(1);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-brand-strong px-4 py-2 text-xs font-semibold text-white hover:bg-brand shadow-md shadow-brand-strong/30"
        >
          <Plus className="size-3.5" />
          <span>New Campaign</span>
        </button>
      </div>

      {statusMessage && !isWizardOpen && <Alert tone={statusMessage.type}>{statusMessage.text}</Alert>}

      {/* Campaigns List */}
      <div className="space-y-4">
        {isLoading ? (
          <div className="rounded-2xl border border-line bg-surface/60 p-12 text-center text-fg-subtle">
            <Loader2 className="mx-auto size-6 animate-spin text-brand-text mb-2" />
            <span>Loading campaigns...</span>
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="rounded-2xl border border-error/30 bg-error/10 p-12 text-center text-error-300"
          >
            <AlertCircle className="mx-auto size-6 mb-2" />
            <p>Campaigns could not be loaded: {loadError}</p>
            <button
              type="button"
              onClick={() => refreshCampaigns()}
              className="mt-3 rounded-lg border border-error/40 px-3 py-1.5 text-xs font-semibold text-error-200 transition-colors hover:bg-error/20"
            >
              Retry
            </button>
          </div>
        ) : campaigns.length === 0 ? (
          <div className="rounded-2xl border border-line bg-surface/60 p-12 text-center text-fg-subtle">
            <Send className="mx-auto size-8 text-fg-dim mb-2" />
            <div className="font-semibold text-white">No campaigns scheduled</div>
            <p className="mt-1 text-xs">
              Click &quot;New Campaign&quot; to launch an edition to your subscriber list.
            </p>
          </div>
        ) : (
          campaigns.map((camp) => (
            <div
              key={camp.id}
              className="rounded-2xl border border-line bg-surface/60 p-5 space-y-4"
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="font-bold text-white text-base">{camp.name}</h3>
                  <div className="text-xs text-fg-muted mt-0.5">
                    {camp.newsletter?.title || 'Edition'} • Mode: <span className="text-brand-soft">{camp.dispatchMode}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <StatusBadge tone={CAMPAIGN_STATUS_TONES[camp.status] ?? 'neutral'}>{camp.status}</StatusBadge>

                  {(camp.status === 'scheduled' || camp.status === 'dispatching') && (
                    <button
                      onClick={() => setCampaignIdPendingCancel(camp.id)}
                      className="rounded-lg border border-line-strong bg-app px-2.5 py-1 text-xs font-medium text-error-400 hover:bg-error-950/40"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>

              {/* Progress & Stats Bar */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 rounded-xl border border-line bg-app p-3 text-xs">
                <div>
                  <span className="text-fg-subtle">Recipients</span>
                  <div className="font-bold text-white mt-0.5">{camp.recipientCount}</div>
                </div>
                <div>
                  <span className="text-fg-subtle">Dispatched</span>
                  <div className="font-bold text-info-400 mt-0.5">{camp.sentCount}</div>
                </div>
                <div>
                  <span className="text-fg-subtle">Delivered</span>
                  <div className="font-bold text-success-400 mt-0.5">{camp.deliveredCount}</div>
                </div>
                <div>
                  <span className="text-fg-subtle">Credits</span>
                  <div className="font-bold text-warning-400 mt-0.5">{camp.creditCost}</div>
                </div>
              </div>
            </div>
          ))
        )}
        {campaignTotalPages > 1 && (
          <div className="flex items-center justify-between rounded-2xl border border-line bg-surface/60 px-4 py-3 text-xs text-fg-muted">
            <div>
              Showing page <strong className="text-white">{campaignPage}</strong> of{' '}
              <strong className="text-white">{campaignTotalPages}</strong> ({campaignTotal} campaigns)
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCampaignPage((current) => Math.max(1, current - 1))}
                disabled={campaignPage === 1}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-app px-2.5 py-1 text-fg-body hover:bg-raised disabled:opacity-40 disabled:hover:bg-app"
              >
                <ChevronLeft className="size-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                onClick={() => setCampaignPage((current) => Math.min(campaignTotalPages, current + 1))}
                disabled={campaignPage === campaignTotalPages}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-app px-2.5 py-1 text-fg-body hover:bg-raised disabled:opacity-40 disabled:hover:bg-app"
              >
                <span>Next</span>
                <ChevronRight className="size-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {campaignIdPendingCancel && (
        <ConfirmDialog
          title="Cancel campaign"
          message="Are you sure you want to cancel this campaign?"
          confirmLabel="Cancel campaign"
          onConfirm={() => handleCancelCampaign(campaignIdPendingCancel)}
          onCancel={() => setCampaignIdPendingCancel(null)}
        />
      )}

      {/* Campaign Wizard Modal */}
      {isWizardOpen && (
        <Modal
          sizeClass="max-w-lg"
          title={
            wizardStep === 1
              ? 'Step 1: Select Edition'
              : wizardStep === 2
              ? 'Step 2: Schedule & Delivery'
              : 'Step 3: Review & Schedule'
          }
          leading={
            <span className="flex size-6 items-center justify-center rounded-full bg-brand-strong text-xs font-bold text-white">
              {wizardStep}
            </span>
          }
          onClose={() => setIsWizardOpen(false)}
        >
          {statusMessage && statusMessage.type === 'error' && (
            <div className="mt-4">
              <Alert tone="error">{statusMessage.text}</Alert>
            </div>
          )}

          {/* Step 1: Select Edition */}
          {wizardStep === 1 && (
            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-fg-body mb-1">
                  Campaign Name *
                </label>
                <input
                  type="text"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  placeholder="Weekly Nostr Digest #42"
                  className="w-full rounded-xl border border-line bg-app px-3 py-2 text-xs text-white focus:border-brand focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-fg-body mb-1">
                  Select Newsletter Draft / Edition *
                </label>
                {newsletters.length === 0 ? (
                  <div className="rounded-xl border border-line bg-app p-4 text-xs text-fg-muted text-center">
                    No ready newsletters found. Create an edition in Studio first.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {newsletters.map((n) => (
                      <button
                        type="button"
                        key={n.id}
                        aria-pressed={selectedNewsletterId === n.id}
                        onClick={() => {
                          setSelectedNewsletterId(n.id);
                          if (!subject) setSubject(n.title);
                        }}
                        className={`block w-full cursor-pointer rounded-xl border p-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-text focus-visible:ring-offset-2 focus-visible:ring-offset-app ${
                          selectedNewsletterId === n.id
                            ? 'border-brand bg-brand/10'
                            : 'border-line bg-app hover:border-line-strong'
                        }`}
                      >
                        <span className="block text-xs font-semibold text-white">{n.title}</span>
                        <span className="mt-0.5 block text-[10px] text-fg-muted">
                          Edition #{n.editionNumber} • {n.templateSlug}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                onClick={() => {
                  setStatusMessage(null);
                  setWizardStep(2);
                }}
                disabled={!campaignName.trim() || !selectedNewsletterId}
                className="w-full rounded-xl bg-brand-strong py-2.5 text-xs font-semibold text-white hover:bg-brand disabled:opacity-50"
              >
                Next: Schedule Settings
              </button>
            </div>
          )}

          {/* Step 2: Schedule & Provider */}
          {wizardStep === 2 && (
            <div className="mt-4 space-y-4">
              {/* Sender: read-only, sourced from the default verified provider in Settings */}
              <div className="rounded-xl border border-line bg-app/60 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-fg-body">Sender</span>
                  <Link
                    to={EMAIL_SETTINGS_PATH}
                    className="text-[11px] font-semibold text-brand-text hover:underline"
                  >
                    Edit in Settings
                  </Link>
                </div>

                {senderProvider ? (
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[11px]">
                    <dt className="text-fg-muted">Driver</dt>
                    <dd className="text-white">{senderDriverLabel}</dd>
                    <dt className="text-fg-muted">From</dt>
                    <dd className="font-mono text-white break-all">
                      {senderProvider.fromName
                        ? `${senderProvider.fromName} <${senderProvider.fromEmail ?? ''}>`
                        : senderProvider.fromEmail}
                    </dd>
                    <dt className="text-fg-muted">Reply-To</dt>
                    <dd className="font-mono text-white break-all">{senderProvider.replyTo || '—'}</dd>
                  </dl>
                ) : hasProviderKeys ? (
                  <div className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-[11px] text-warning-200 leading-relaxed">
                    <AlertCircle className="size-3.5 shrink-0 text-warning-400 mt-0.5" />
                    <span>
                      No verified email provider. Verify a Resend or Mailchimp key in{' '}
                      <Link to={EMAIL_SETTINGS_PATH} className="font-semibold underline">
                        Settings → Email delivery
                      </Link>{' '}
                      before scheduling. Keys are un-verified whenever their From Email address changes.
                    </span>
                  </div>
                ) : (
                  <div className="text-[11px] text-fg-body leading-relaxed">
                    <span className="font-semibold text-white">Built-in platform sender.</span>{' '}
                    <span className="text-fg-muted">
                      No provider is connected, so this campaign uses the platform address (charged email delivery credits). To send from your own domain, connect and verify a key in{' '}
                      <Link to={EMAIL_SETTINGS_PATH} className="font-semibold underline">
                        Settings → Email delivery
                      </Link>.
                    </span>
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-line bg-app/60 p-3.5 space-y-3">
                <div className="text-xs font-semibold text-fg-body">
                  Subject Line
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-fg-muted mb-1">
                    Subject Line *
                  </label>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Weekly Nostr Digest #42"
                    className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-white placeholder-fg-faint focus:border-brand focus:outline-none"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-fg-body mb-1.5">
                  Dispatch Mode
                </label>
                <div className="space-y-2">
                  <label
                    className={`block cursor-pointer rounded-xl border p-3 transition-all has-focus-visible:ring-2 has-focus-visible:ring-brand-text has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-app ${
                      dispatchMode === 'timezone_window'
                        ? 'border-brand bg-brand/10'
                        : 'border-line bg-app hover:border-line-strong'
                    }`}
                  >
                    <input
                      type="radio"
                      name="dispatchMode"
                      value="timezone_window"
                      checked={dispatchMode === 'timezone_window'}
                      onChange={() => setDispatchMode('timezone_window')}
                      className="sr-only"
                    />
                    <span className="flex items-center gap-2">
                      <Globe className="size-4 text-success-400" />
                      <span className="text-xs font-bold text-white">Timezone Windowed</span>
                    </span>
                    <span className="mt-1 block text-[11px] text-fg-muted">
                      Hourly edge queues send at 08:00 AM in each subscriber&apos;s local timezone.
                    </span>
                  </label>

                  <label
                    className={`block cursor-pointer rounded-xl border p-3 transition-all has-focus-visible:ring-2 has-focus-visible:ring-brand-text has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-app ${
                      dispatchMode === 'immediate'
                        ? 'border-brand bg-brand/10'
                        : 'border-line bg-app hover:border-line-strong'
                    }`}
                  >
                    <input
                      type="radio"
                      name="dispatchMode"
                      value="immediate"
                      checked={dispatchMode === 'immediate'}
                      onChange={() => setDispatchMode('immediate')}
                      className="sr-only"
                    />
                    <span className="flex items-center gap-2">
                      <Send className="size-4 text-info-400" />
                      <span className="text-xs font-bold text-white">Immediate Dispatch</span>
                    </span>
                    <span className="mt-1 block text-[11px] text-fg-muted">
                      Dispatch to all subscribers concurrently right now.
                    </span>
                  </label>
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setStatusMessage(null);
                    setWizardStep(1);
                  }}
                  className="flex-1 rounded-xl border border-line bg-app py-2.5 text-xs font-semibold text-fg-body hover:bg-raised"
                >
                  Back
                </button>
                <button
                  onClick={handleEstimate}
                  disabled={isEstimating || senderBlocked}
                  className="flex-1 rounded-xl bg-brand-strong py-2.5 text-xs font-semibold text-white hover:bg-brand disabled:opacity-50"
                >
                  {isEstimating ? 'Estimating...' : 'Review Cost'}
                </button>
              </div>
            </div>
          )}

          {/* Step 3: Review & Schedule */}
          {wizardStep === 3 && estimation && (
            <div className="mt-4 space-y-4">
              <div className="rounded-xl border border-line bg-app p-4 space-y-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-fg-muted">From / Sender:</span>
                  <span className="font-semibold text-white font-mono">
                    {senderProvider?.fromName
                      ? `${senderProvider.fromName} <${senderFromEmail}>`
                      : senderFromEmail}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-fg-muted">Subject:</span>
                  <span className="font-semibold text-white truncate max-w-[200px]">
                    {subject || campaignName}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-fg-muted">Audience:</span>
                  <span className="font-bold text-white">
                    {estimation.totalEligibleSubscribers} subscribers
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-fg-muted">Credit Cost:</span>
                  <span className="font-bold text-warning-400">
                    {estimation.estimatedCreditCost} Credits
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-fg-muted">Available Balance:</span>
                  <span className="font-bold text-white">
                    {balanceCredits.toLocaleString()} Credits
                  </span>
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setStatusMessage(null);
                    setWizardStep(2);
                  }}
                  className="flex-1 rounded-xl border border-line bg-app py-2.5 text-xs font-semibold text-fg-body hover:bg-raised"
                >
                  Back
                </button>
                <button
                  onClick={handleScheduleCampaign}
                  disabled={isSubmitting || !estimation.hasSufficientCredits}
                  className="flex-1 rounded-xl bg-gradient-to-r from-brand-strong to-info-600 py-2.5 text-xs font-bold text-white hover:opacity-95 disabled:opacity-40"
                >
                  {isSubmitting ? 'Scheduling...' : 'Confirm & Dispatch'}
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
