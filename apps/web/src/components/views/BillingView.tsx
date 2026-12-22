import { useState, useEffect } from 'react';
import {
  Zap,
  History,
  Radio,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Gift,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { CUSTOM_CREDIT_PRICE_SATS } from '@nostr-newsletter/core';
import { useAuth } from '../../context/AuthContext';
import { useRouter } from '../../context/RouterContext';
import { TopUpModal } from '../billing/TopUpModal';
import { Alert } from '../ui/Alert';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { PageHeader } from '../ui/PageHeader';
import { formatDate } from '../ui/formatDate';
import type { CreditLedgerData } from '../../lib/api';

const LEDGER_PAGE_SIZE = 20;

export function BillingView() {
  const { client, balanceCredits, profile, refreshBalance } = useAuth();
  const { query } = useRouter();

  const [ledger, setLedger] = useState<CreditLedgerData | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const [ledgerPage, setLedgerPage] = useState<number>(1);
  const [ledgerReloadKey, setLedgerReloadKey] = useState(0);
  const ledgerTotalPages = Math.max(1, Math.ceil((ledger?.transactionTotal ?? 0) / LEDGER_PAGE_SIZE));
  const [isTopUpOpen, setIsTopUpOpen] = useState<boolean>(query.topup === 'true');

  // NWC state
  const [nwcUri, setNwcUri] = useState<string>('');
  const [isConnectingNwc, setIsConnectingNwc] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isNwcDisconnectPending, setIsNwcDisconnectPending] = useState<boolean>(false);

  // Starter credits (one-time, requires a verified NIP-05)
  const [starter, setStarter] = useState<{ claimed: boolean; credits: number } | null>(null);
  const [starterNip05, setStarterNip05] = useState<string>('');
  const [isClaimingStarter, setIsClaimingStarter] = useState<boolean>(false);

  useEffect(() => {
    let isMounted = true;
    client
      .getStarterCredits()
      .then((res) => {
        if (!res.success || !res.data) {
          throw new Error(res.error || 'Starter credit status could not be loaded');
        }
        if (isMounted) setStarter(res.data);
      })
      .catch((err: unknown) => {
        // Unmounted views have no banner to show the error in.
        if (!isMounted) return;
        setStatusMessage({ type: 'error', text: `Starter credits unavailable: ${(err as Error).message}` });
      });
    return () => {
      isMounted = false;
    };
  }, [client]);

  useEffect(() => {
    if (profile?.nip05 && !starterNip05) setStarterNip05(profile.nip05);
  }, [profile?.nip05]);

  const handleClaimStarter = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsClaimingStarter(true);
    setStatusMessage(null);
    try {
      const res = await client.claimStarterCredits(starterNip05.trim() || undefined);
      if (!res.success || !res.data) {
        throw new Error(res.error || 'Starter credits could not be claimed');
      }
      setStarter({ claimed: true, credits: res.data.creditsAwarded });
      setStatusMessage({
        type: 'success',
        text: `${res.data.creditsAwarded} starter credits added for ${res.data.nip05}.`,
      });
      await refreshBalance();
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setIsClaimingStarter(false);
    }
  };

  const loadLedger = async (signal?: AbortSignal) => {
    setIsLoading(true);
    try {
      const res = await client.getLedger({ page: ledgerPage, limit: LEDGER_PAGE_SIZE, signal });
      if (signal?.aborted) return;
      if (!res.success || !res.data) {
        throw new Error(res.error || 'Failed to load ledger');
      }
      setLedgerError(null);
      setLedger(res.data);
    } catch (err) {
      if (signal?.aborted) return;
      setLedgerError((err as Error).message);
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    loadLedger(controller.signal);
    return () => controller.abort();
  }, [client, balanceCredits, ledgerPage, ledgerReloadKey]);

  const refreshLedger = () => setLedgerReloadKey((key) => key + 1);

  const handleConnectNwc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nwcUri.trim()) return;
    setIsConnectingNwc(true);
    setStatusMessage(null);
    try {
      const res = await client.connectNwc(nwcUri.trim());
      if (res.success) {
        setNwcUri('');
        setStatusMessage({ type: 'success', text: 'NWC Wallet paired successfully!' });
        refreshLedger();
      } else {
        throw new Error(res.error || 'Failed to connect NWC wallet');
      }
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setIsConnectingNwc(false);
    }
  };

  const handleDisconnectNwc = async () => {
    setIsNwcDisconnectPending(false);
    try {
      const res = await client.disconnectNwc();
      if (!res.success) {
        throw new Error(res.error || 'Failed to disconnect NWC wallet');
      }
      setStatusMessage({ type: 'success', text: 'NWC wallet disconnected.' });
      refreshLedger();
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <PageHeader
          title="Lightning & Billing"
          description="Prepaid credit balance, Lightning invoices, and automated top-ups via Nostr Wallet Connect."
        />

        <button
          onClick={() => setIsTopUpOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-2 text-xs font-bold text-fg-inverse shadow-md shadow-amber-500/20 hover:opacity-95"
        >
          <Zap className="size-3.5 fill-app" />
          <span>Top Up Credits</span>
        </button>
      </div>

      {statusMessage && <Alert tone={statusMessage.type}>{statusMessage.text}</Alert>}

      {isNwcDisconnectPending && (
        <ConfirmDialog
          title="Disconnect NWC wallet"
          message="Disconnect NWC wallet?"
          confirmLabel="Disconnect"
          onConfirm={handleDisconnectNwc}
          onCancel={() => setIsNwcDisconnectPending(false)}
        />
      )}

      {starter && !starter.claimed && (
        <form
          onSubmit={handleClaimStarter}
          className="flex flex-col gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-5 sm:flex-row sm:items-end"
        >
          <div className="flex-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
              <Gift className="size-4" />
              Claim {starter.credits} free starter credits
            </div>
            <p className="mt-1 text-xs text-fg-muted">
              Verify a NIP-05 identifier that points to your pubkey. Each account and each identifier can claim once.
            </p>
            <input
              type="text"
              value={starterNip05}
              onChange={(e) => setStarterNip05(e.target.value)}
              placeholder="name@yourdomain.com"
              aria-label="NIP-05 identifier"
              className="mt-3 w-full rounded-lg border border-line bg-app px-3 py-2 font-mono text-xs text-fg-soft focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={isClaimingStarter || !starterNip05.trim()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            {isClaimingStarter ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
            <span>Verify & Claim</span>
          </button>
        </form>
      )}

      {/* Balance Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-b from-amber-500/10 to-surface/60 p-5">
          <span className="text-xs font-semibold text-amber-400">Available Credits</span>
          <div className="mt-2 text-3xl font-bold text-white">
            {balanceCredits.toLocaleString()}
          </div>
          <p className="mt-1 text-xs text-fg-muted">
            ≈ {Math.round(balanceCredits * CUSTOM_CREDIT_PRICE_SATS).toLocaleString()} Satoshis
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-surface/60 p-5">
          <span className="text-xs font-semibold text-fg-muted">Total Credits Purchased</span>
          <div className="mt-2 text-2xl font-bold text-white">
            {ledger?.totalPurchased?.toLocaleString() || 0}
          </div>
          <p className="mt-1 text-xs text-fg-subtle">Lifetime purchases</p>
        </div>

        <div className="rounded-2xl border border-line bg-surface/60 p-5">
          <span className="text-xs font-semibold text-fg-muted">Total Credits Consumed</span>
          <div className="mt-2 text-2xl font-bold text-white">
            {ledger?.totalConsumed?.toLocaleString() || 0}
          </div>
          <p className="mt-1 text-xs text-fg-subtle">AI generation & email dispatches</p>
        </div>
      </div>

      {/* NIP-47 (NWC) Card */}
      <div className="rounded-2xl border border-line bg-surface/60 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-brand/10 text-brand-text border border-brand/20">
              <Radio className="size-4.5" />
            </div>
            <div>
              <h3 className="font-bold text-white text-sm">Nostr Wallet Connect</h3>
              <p className="text-xs text-fg-muted">
                Connect your Lightning wallet (Alby Hub, Umbrel, Mutiny) for 1-click automatic refills.
              </p>
            </div>
          </div>

          {ledger?.nwcConnected && (
            <span className="rounded-full bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-0.5 text-xs font-semibold text-emerald-400">
              Connected
            </span>
          )}
        </div>

        {ledger?.nwcConnected ? (
          <div className="flex items-center justify-between rounded-xl border border-line bg-app p-4">
            <div className="text-xs">
              <span className="text-fg-muted">Wallet Pubkey: </span>
              <code className="font-mono text-brand-soft">
                {ledger.nwcWalletPubkey ? `${ledger.nwcWalletPubkey.slice(0, 16)}...` : 'Connected'}
              </code>
            </div>
            <button
              onClick={() => setIsNwcDisconnectPending(true)}
              className="rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-rose-400 hover:bg-rose-950/30"
            >
              Disconnect Wallet
            </button>
          </div>
        ) : (
          <form onSubmit={handleConnectNwc} className="flex gap-2">
            <input
              type="text"
              value={nwcUri}
              onChange={(e) => setNwcUri(e.target.value)}
              placeholder="nostr+walletconnect://... or nostrconnect://..."
              className="flex-1 rounded-xl border border-line bg-app px-3.5 py-2 text-xs font-mono text-white placeholder-fg-faint focus:border-brand focus:outline-none"
            />
            <button
              type="submit"
              disabled={isConnectingNwc || !nwcUri.trim()}
              className="rounded-xl bg-brand-strong px-4 py-2 text-xs font-semibold text-white hover:bg-brand disabled:opacity-50"
            >
              {isConnectingNwc ? 'Connecting...' : 'Connect NWC'}
            </button>
          </form>
        )}
      </div>

      {/* Credit Ledger History */}
      <div className="rounded-2xl border border-line bg-surface/60 p-6 space-y-4">
        <div className="flex items-center gap-2">
          <History className="size-4.5 text-brand-text" />
          <h3 className="font-bold text-white text-base">Transaction Ledger</h3>
        </div>

        <div className="overflow-hidden rounded-xl border border-line bg-app/60">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line bg-app text-fg-muted font-semibold">
              <tr>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3">Credits</th>
                <th className="px-4 py-3">Balance After</th>
                <th className="px-4 py-3 text-right">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-fg-subtle">
                    <Loader2 className="mx-auto size-5 animate-spin text-brand-text mb-1" />
                    <span>Loading transactions...</span>
                  </td>
                </tr>
              ) : ledgerError ? (
                <tr>
                  <td colSpan={5} role="alert" className="py-8 text-center text-rose-300">
                    <AlertCircle className="mx-auto size-5 mb-1" />
                    <p>Transactions could not be loaded: {ledgerError}</p>
                    <button
                      type="button"
                      onClick={refreshLedger}
                      className="mt-3 rounded-lg border border-rose-500/40 px-3 py-1.5 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-500/20"
                    >
                      Retry
                    </button>
                  </td>
                </tr>
              ) : !ledger?.transactions || ledger.transactions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-fg-subtle">
                    No transactions recorded yet.
                  </td>
                </tr>
              ) : (
                ledger.transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-raised/30">
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          tx.amountCredits > 0
                            ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                            : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                        }`}
                      >
                        {tx.type}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-fg-body">{tx.description}</td>
                    <td className="px-4 py-3 font-bold">
                      <span
                        className={
                          tx.amountCredits > 0 ? 'text-emerald-400' : 'text-fg-body'
                        }
                      >
                        {tx.amountCredits > 0 ? `+${tx.amountCredits}` : tx.amountCredits}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-fg-muted">{tx.balanceAfter}</td>
                    <td className="px-4 py-3 text-right text-fg-subtle">
                      {formatDate(tx.createdAt)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {ledgerTotalPages > 1 && (
          <div className="flex items-center justify-between border-t border-line px-4 py-3 text-xs text-fg-muted">
            <div>
              Showing page <strong className="text-white">{ledgerPage}</strong> of{' '}
              <strong className="text-white">{ledgerTotalPages}</strong> ({ledger?.transactionTotal ?? 0} transactions)
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setLedgerPage((current) => Math.max(1, current - 1))}
                disabled={ledgerPage === 1}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-app px-2.5 py-1 text-fg-body hover:bg-raised disabled:opacity-40 disabled:hover:bg-app"
              >
                <ChevronLeft className="size-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                onClick={() => setLedgerPage((current) => Math.min(ledgerTotalPages, current + 1))}
                disabled={ledgerPage === ledgerTotalPages}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-app px-2.5 py-1 text-fg-body hover:bg-raised disabled:opacity-40 disabled:hover:bg-app"
              >
                <span>Next</span>
                <ChevronRight className="size-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Top Up Modal */}
      <TopUpModal isOpen={isTopUpOpen} onClose={() => setIsTopUpOpen(false)} />
    </div>
  );
}
