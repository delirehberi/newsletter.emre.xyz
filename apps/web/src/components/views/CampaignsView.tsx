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
  isSendableProviderKey,
  isUserEmailProvider,
  type CampaignItem,
  type NewsletterItem,
  type ProviderItem,
} from '../../lib/api';
import { formatCampaignProviderOptionLabel, selectInitialCampaignProviderKey } from '../../lib/campaign-provider';
import { CampaignPaidAudience } from '../CampaignPaidAudience';
import { Alert } from '../ui/Alert';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Modal } from '../ui/Modal';
import { PageHeader } from '../ui/PageHeader';
import { StatusBadge, type StatusTone } from '../ui/StatusBadge';

export { formatCampaignProviderOptionLabel, selectInitialCampaignProviderKey } from '../../lib/campaign-provider';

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
  const [paidTierIds, setPaidTierIds] = useState<string[] | undefined>(undefined);
  const [subject, setSubject] = useState<string>('');
  const [fromName, setFromName] = useState<string>('');
  const [fromEmail, setFromEmail] = useState<string>('');
  const [replyTo, setReplyTo] = useState<string>('');
  const [providerKeyId, setProviderKeyId] = useState<string>('');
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

  const selectedProviderKey = providers.find((p) => p.id === providerKeyId) || null;
  const selectedProvider =
    selectedProviderKey && isUserEmailProvider(selectedProviderKey.provider)
      ? selectedProviderKey.provider
      : undefined;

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
      const initialProv = selectInitialCampaignProviderKey(provRes.data);
      if (initialProv) {
        setProviderKeyId(initialProv.id);
        setFromName(initialProv.fromName || '');
        setFromEmail(initialProv.fromEmail || '');
        setReplyTo(initialProv.replyTo || '');
      } else {
        setProviderKeyId('');
        setFromEmail('');
      }
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleEstimate = async () => {
    if (!selectedNewsletterId) return;
    if (providers.length > 0 && !fromEmail.trim()) {
      setStatusMessage({ type: 'error', text: 'Please enter a valid From Email address.' });
      return;
    }
    setIsEstimating(true);
    setStatusMessage(null);
    try {
      const res = await client.estimateCampaign({
        newsletterId: selectedNewsletterId,
        paidTierIds,
        providerKeyId: providerKeyId || undefined,
        provider: selectedProvider,
        fromEmail: providerKeyId ? fromEmail.trim() || undefined : undefined,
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
        paidTierIds,
        providerKeyId: providerKeyId || undefined,
        provider: selectedProvider,
        fromName: fromName.trim() || undefined,
        fromEmail: providerKeyId ? fromEmail.trim() || undefined : undefined,
        replyTo: replyTo.trim() || undefined,
        subject: subject.trim() || campaignName.trim(),
        dispatchMode,
        targetLocalHour: dispatchMode === 'timezone_window' ? targetLocalHour : undefined,
      });

      if (res.success) {
        setIsWizardOpen(false);
        setWizardStep(1);
        setCampaignName('');
        setSelectedNewsletterId('');
        setPaidTierIds(undefined);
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

  const resolvedReviewFrom =
    fromEmail.trim() || estimation?.effectiveFromEmail || 'Built-in platform sender';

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
          className="inline-flex items-center gap-1.5 rounded-xl bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500 shadow-md shadow-purple-600/30"
        >
          <Plus className="size-3.5" />
          <span>New Campaign</span>
        </button>
      </div>

      {statusMessage && !isWizardOpen && <Alert tone={statusMessage.type}>{statusMessage.text}</Alert>}

      {/* Campaigns List */}
      <div className="space-y-4">
        {isLoading ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-12 text-center text-slate-500">
            <Loader2 className="mx-auto size-6 animate-spin text-purple-400 mb-2" />
            <span>Loading campaigns...</span>
          </div>
        ) : loadError ? (
          <div
            role="alert"
            className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-12 text-center text-rose-300"
          >
            <AlertCircle className="mx-auto size-6 mb-2" />
            <p>Campaigns could not be loaded: {loadError}</p>
            <button
              type="button"
              onClick={() => refreshCampaigns()}
              className="mt-3 rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-500/20"
            >
              Retry
            </button>
          </div>
        ) : campaigns.length === 0 ? (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-12 text-center text-slate-500">
            <Send className="mx-auto size-8 text-slate-700 mb-2" />
            <div className="font-semibold text-white">No campaigns scheduled</div>
            <p className="mt-1 text-xs">
              Click &quot;New Campaign&quot; to launch an edition to your subscriber list.
            </p>
          </div>
        ) : (
          campaigns.map((camp) => (
            <div
              key={camp.id}
              className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4"
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="font-bold text-white text-base">{camp.name}</h3>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {camp.newsletter?.title || 'Edition'} • Mode: <span className="text-purple-300">{camp.dispatchMode}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <StatusBadge tone={CAMPAIGN_STATUS_TONES[camp.status] ?? 'neutral'}>{camp.status}</StatusBadge>

                  {(camp.status === 'scheduled' || camp.status === 'dispatching') && (
                    <button
                      onClick={() => setCampaignIdPendingCancel(camp.id)}
                      className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-medium text-rose-400 hover:bg-rose-950/40"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>

              {/* Progress & Stats Bar */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs">
                <div>
                  <span className="text-slate-500">Recipients</span>
                  <div className="font-bold text-white mt-0.5">{camp.recipientCount}</div>
                </div>
                <div>
                  <span className="text-slate-500">Dispatched</span>
                  <div className="font-bold text-indigo-400 mt-0.5">{camp.sentCount}</div>
                </div>
                <div>
                  <span className="text-slate-500">Delivered</span>
                  <div className="font-bold text-emerald-400 mt-0.5">{camp.deliveredCount}</div>
                </div>
                <div>
                  <span className="text-slate-500">Credits</span>
                  <div className="font-bold text-amber-400 mt-0.5">{camp.creditCost}</div>
                </div>
              </div>
            </div>
          ))
        )}
        {campaignTotalPages > 1 && (
          <div className="flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900/60 px-4 py-3 text-xs text-slate-400">
            <div>
              Showing page <strong className="text-white">{campaignPage}</strong> of{' '}
              <strong className="text-white">{campaignTotalPages}</strong> ({campaignTotal} campaigns)
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCampaignPage((current) => Math.max(1, current - 1))}
                disabled={campaignPage === 1}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-slate-300 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-slate-950"
              >
                <ChevronLeft className="size-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                onClick={() => setCampaignPage((current) => Math.min(campaignTotalPages, current + 1))}
                disabled={campaignPage === campaignTotalPages}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1 text-slate-300 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-slate-950"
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
            <span className="flex size-6 items-center justify-center rounded-full bg-purple-600 text-xs font-bold text-white">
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
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Campaign Name *
                </label>
                <input
                  type="text"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  placeholder="Weekly Nostr Digest #42"
                  className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Select Newsletter Draft / Edition *
                </label>
                {newsletters.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs text-slate-400 text-center">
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
                        className={`block w-full cursor-pointer rounded-xl border p-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 ${
                          selectedNewsletterId === n.id
                            ? 'border-purple-500 bg-purple-500/10'
                            : 'border-slate-800 bg-slate-950 hover:border-slate-700'
                        }`}
                      >
                        <span className="block text-xs font-semibold text-white">{n.title}</span>
                        <span className="mt-0.5 block text-[10px] text-slate-400">
                          Edition #{n.editionNumber} • {n.templateSlug}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <CampaignPaidAudience value={paidTierIds} onChange={setPaidTierIds} />
              <button
                onClick={() => {
                  setStatusMessage(null);
                  setWizardStep(2);
                }}
                disabled={!campaignName.trim() || !selectedNewsletterId}
                className="w-full rounded-xl bg-purple-600 py-2.5 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50"
              >
                Next: Schedule Settings
              </button>
            </div>
          )}

          {/* Step 2: Schedule & Provider */}
          {wizardStep === 2 && (
            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Delivery Driver & Configuration
                </label>
                {providers.length > 0 ? (
                  <div className="space-y-2">
                    <select
                      value={providerKeyId}
                      onChange={(e) => {
                        setStatusMessage(null);
                        const val = e.target.value;
                        const matched = providers.find((p) => p.id === val);
                        if (matched) {
                          setProviderKeyId(matched.id);
                          setFromName(matched.fromName || '');
                          setFromEmail(matched.fromEmail || '');
                          setReplyTo(matched.replyTo || '');
                        }
                      }}
                      className="w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white focus:border-purple-500 focus:outline-none"
                    >
                      {providers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {formatCampaignProviderOptionLabel(p)}
                        </option>
                      ))}
                    </select>

                    {selectedProviderKey && !isSendableProviderKey(selectedProviderKey) ? (
                      <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-[11px] text-amber-200 leading-relaxed">
                        <AlertCircle className="size-3.5 shrink-0 text-amber-400 mt-0.5" />
                        <span>
                          {!isUserEmailProvider(selectedProviderKey.provider)
                            ? 'This legacy provider key is no longer supported. Connect and verify a Resend or Mailchimp key in Settings before sending.'
                            : 'This provider key is not verified. Verify it in Settings (keys are also un-verified whenever their From Email address changes) before campaigns, test sends, or subscribe confirmations can use it.'}
                        </span>
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-400">
                        Only verified Resend or Mailchimp keys can send. Changing a key&apos;s From Email address in Settings resets verification until you verify it again.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-[11px] text-slate-300 leading-relaxed">
                    <div className="font-semibold text-white">Built-in Platform Delivery</div>
                    <p className="mt-1 text-slate-400">
                      No Resend or Mailchimp provider key is connected, so this campaign will use your built-in platform sender address (charged email delivery credits). To send from your own domain, connect and <strong>verify</strong> a Resend or Mailchimp key in <strong>Settings</strong>.
                    </p>
                  </div>
                )}
              </div>

              {/* Sender Identity Section */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-3">
                <div className="text-xs font-semibold text-slate-300">
                  Sender Identity & Subject Line
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Subject Line *
                  </label>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Weekly Nostr Digest #42"
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none"
                    required
                  />
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      From / Sender Name
                    </label>
                    <input
                      type="text"
                      value={fromName}
                      onChange={(e) => setFromName(e.target.value)}
                      placeholder="Nostr Digest"
                      className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      {providers.length > 0 ? 'From Email Address *' : 'From Email Address'}
                    </label>
                    <input
                      type="email"
                      value={fromEmail}
                      onChange={(e) => setFromEmail(e.target.value)}
                      placeholder={
                        providers.length > 0
                          ? 'newsletter@yourdomain.com'
                          : 'Managed by built-in platform sender'
                      }
                      disabled={providers.length === 0}
                      className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none disabled:opacity-60"
                      required={providers.length > 0}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Reply-To Email (Optional)
                  </label>
                  <input
                    type="email"
                    value={replyTo}
                    onChange={(e) => setReplyTo(e.target.value)}
                    placeholder="contact@yourdomain.com"
                    className="w-full rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder-slate-600 focus:border-purple-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Dispatch Mode
                </label>
                <div className="space-y-2">
                  <label
                    className={`block cursor-pointer rounded-xl border p-3 transition-all has-focus-visible:ring-2 has-focus-visible:ring-purple-400 has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-slate-950 ${
                      dispatchMode === 'timezone_window'
                        ? 'border-purple-500 bg-purple-500/10'
                        : 'border-slate-800 bg-slate-950 hover:border-slate-700'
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
                      <Globe className="size-4 text-emerald-400" />
                      <span className="text-xs font-bold text-white">Timezone Windowed</span>
                    </span>
                    <span className="mt-1 block text-[11px] text-slate-400">
                      Hourly edge queues send at 08:00 AM in each subscriber&apos;s local timezone.
                    </span>
                  </label>

                  <label
                    className={`block cursor-pointer rounded-xl border p-3 transition-all has-focus-visible:ring-2 has-focus-visible:ring-purple-400 has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-slate-950 ${
                      dispatchMode === 'immediate'
                        ? 'border-purple-500 bg-purple-500/10'
                        : 'border-slate-800 bg-slate-950 hover:border-slate-700'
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
                      <Send className="size-4 text-indigo-400" />
                      <span className="text-xs font-bold text-white">Immediate Dispatch</span>
                    </span>
                    <span className="mt-1 block text-[11px] text-slate-400">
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
                  className="flex-1 rounded-xl border border-slate-800 bg-slate-950 py-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                >
                  Back
                </button>
                <button
                  onClick={handleEstimate}
                  disabled={isEstimating}
                  className="flex-1 rounded-xl bg-purple-600 py-2.5 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50"
                >
                  {isEstimating ? 'Estimating...' : 'Review Cost'}
                </button>
              </div>
            </div>
          )}

          {/* Step 3: Review & Schedule */}
          {wizardStep === 3 && estimation && (
            <div className="mt-4 space-y-4">
              <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-400">From / Sender:</span>
                  <span className="font-semibold text-white font-mono">
                    {fromName ? `${fromName} <${resolvedReviewFrom}>` : resolvedReviewFrom}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Subject:</span>
                  <span className="font-semibold text-white truncate max-w-[200px]">
                    {subject || campaignName}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Audience:</span>
                  <span className="font-bold text-white">
                    {estimation.totalEligibleSubscribers} {paidTierIds ? 'paid subscribers' : 'subscribers'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Credit Cost:</span>
                  <span className="font-bold text-amber-400">
                    {estimation.estimatedCreditCost} Credits
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">Available Balance:</span>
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
                  className="flex-1 rounded-xl border border-slate-800 bg-slate-950 py-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                >
                  Back
                </button>
                <button
                  onClick={handleScheduleCampaign}
                  disabled={isSubmitting || !estimation.hasSufficientCredits}
                  className="flex-1 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 py-2.5 text-xs font-bold text-white hover:opacity-95 disabled:opacity-40"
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
