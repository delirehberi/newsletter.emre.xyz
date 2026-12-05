import { useState, useEffect, useRef } from 'react';
import {
  X,
  Zap,
  CheckCircle2,
  Copy,
  Check,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import { CREDIT_PACKAGES } from '@nostr-newsletter/core';
import { useAuth } from '../../context/AuthContext';

interface TopUpModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface WebLnProvider {
  enable: () => Promise<void>;
  sendPayment: (paymentRequest: string) => Promise<unknown>;
}

export interface TopUpPackageOption {
  id: string;
  name: string;
  credits: number;
  sats: number;
  discountPercentage: number;
  popular: boolean;
  desc: string;
}

export const TOP_UP_PACKAGES: TopUpPackageOption[] = CREDIT_PACKAGES.map((pkg) => ({
  id: pkg.id,
  name: pkg.name,
  credits: pkg.credits,
  sats: pkg.priceSats,
  discountPercentage: pkg.discountPercentage,
  popular: pkg.popular,
  desc:
    pkg.discountPercentage > 0
      ? `${pkg.credits.toLocaleString()} credits · Save ${pkg.discountPercentage}%`
      : `${pkg.credits.toLocaleString()} credits · Standard rate`,
}));

export const DEFAULT_TOP_UP_PACKAGE_ID: string =
  TOP_UP_PACKAGES.find((pkg) => pkg.popular)?.id ?? TOP_UP_PACKAGES[0]!.id;

const POLL_INTERVAL_MS = 2000;

export function TopUpModal({ isOpen, onClose }: TopUpModalProps) {
  const { client, refreshBalance } = useAuth();

  const [selectedPkg, setSelectedPkg] = useState<string>(DEFAULT_TOP_UP_PACKAGE_ID);
  const [customCredits, setCustomCredits] = useState<number | ''>('');
  const [invoice, setInvoice] = useState<{
    invoiceId: string;
    pr: string;
    amountSats: number;
    credits: number;
  } | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isPaid, setIsPaid] = useState<boolean>(false);
  const [copiedPr, setCopiedPr] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setInvoice(null);
      setIsPaid(false);
      setError(null);
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    }
  }, [isOpen]);

  useEffect(() => {
    if (invoice && !isPaid) {
      pollIntervalRef.current = setInterval(async () => {
        try {
          const res = await client.pollInvoice(invoice.invoiceId);
          if (res.success && res.data && res.data.status === 'settled') {
            setIsPaid(true);
            await refreshBalance();
            if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
          }
        } catch (e) {
          console.warn('Polling error:', e);
        }
      }, POLL_INTERVAL_MS);
    }

    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
  }, [invoice, isPaid, client, refreshBalance]);

  if (!isOpen) return null;

  const handleCreateInvoice = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const body: { packageId?: string; credits?: number } = {};
      if (customCredits && typeof customCredits === 'number' && customCredits > 0) {
        body.credits = customCredits;
      } else {
        body.packageId = selectedPkg;
      }

      const res = await client.createInvoice(body);
      if (res.success && res.data) {
        setInvoice(res.data);

        // Auto trigger WebLN if available
        if (typeof window !== 'undefined') {
          const win = window as Window & { webln?: WebLnProvider };
          if (win.webln) {
            try {
              await win.webln.enable();
              await win.webln.sendPayment(res.data.pr);
            } catch (weblnErr) {
              console.log('WebLN prompt dismissed or not handled:', weblnErr);
            }
          }
        }
      } else {
        throw new Error(res.error || 'Failed to generate Lightning invoice');
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setIsLoading(false);
    }
  };

  const copyPr = () => {
    if (invoice?.pr) {
      navigator.clipboard.writeText(invoice.pr);
      setCopiedPr(true);
      setTimeout(() => setCopiedPr(false), 2000);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div className="relative w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl sm:p-8">
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400">
              <Zap className="size-5 fill-amber-400" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">Top Up Credits with Lightning</h2>
              <p className="text-xs text-slate-400">Instant BOLT-11 / WebLN settlement</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="size-5" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
            {error}
          </div>
        )}

        {isPaid ? (
          <div className="mt-6 space-y-4 text-center py-6">
            <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-500/20 border border-emerald-500/30 text-emerald-400">
              <CheckCircle2 className="size-8" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-white">Payment Confirmed!</h3>
              <p className="mt-1 text-sm text-emerald-300">
                +{invoice?.credits.toLocaleString()} credits have been added to your balance.
              </p>
            </div>
            <button
              onClick={onClose}
              className="mt-4 inline-flex items-center justify-center rounded-xl bg-slate-800 px-6 py-2.5 text-sm font-semibold text-white hover:bg-slate-700"
            >
              Done
            </button>
          </div>
        ) : !invoice ? (
          <div className="mt-6 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              {TOP_UP_PACKAGES.map((pkg) => (
                <div
                  key={pkg.id}
                  onClick={() => {
                    setSelectedPkg(pkg.id);
                    setCustomCredits('');
                  }}
                  className={`cursor-pointer rounded-xl border p-3.5 transition-all ${
                    selectedPkg === pkg.id && customCredits === ''
                      ? 'border-amber-500 bg-amber-500/10'
                      : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">{pkg.name}</span>
                    {pkg.popular && (
                      <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                        Popular
                      </span>
                    )}
                  </div>
                  <div className="mt-2 text-lg font-bold text-amber-400">
                    {pkg.credits.toLocaleString()} <span className="text-xs text-slate-400">Credits</span>
                  </div>
                  <div className="text-xs font-medium text-slate-300 mt-0.5">
                    {pkg.sats.toLocaleString()} Sats
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500 leading-tight">{pkg.desc}</p>
                </div>
              ))}
            </div>

            <button
              onClick={handleCreateInvoice}
              disabled={isLoading}
              className="mt-4 w-full flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition-all hover:opacity-95 disabled:opacity-50"
            >
              {isLoading ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Zap className="size-4 fill-slate-950" />
              )}
              <span>{isLoading ? 'Generating Invoice...' : 'Generate Lightning Invoice'}</span>
            </button>
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 text-center">
              <div className="text-xs font-medium text-slate-400">Amount to Pay</div>
              <div className="text-2xl font-bold text-amber-400 mt-0.5">
                {invoice.amountSats.toLocaleString()} <span className="text-sm text-slate-300">Sats</span>
              </div>
              <div className="text-xs text-emerald-400 mt-0.5">
                +{invoice.credits.toLocaleString()} Credits
              </div>

              {/* BOLT-11 Invoice Input */}
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 p-2.5 text-left">
                <span className="flex-1 truncate font-mono text-xs text-slate-300">
                  {invoice.pr}
                </span>
                <button
                  onClick={copyPr}
                  className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 flex items-center gap-1"
                >
                  {copiedPr ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
                  <span>{copiedPr ? 'Copied' : 'Copy'}</span>
                </button>
              </div>

              <div className="mt-4 flex items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="size-3.5 animate-spin text-amber-400" />
                <span>Listening for payment on Bitcoin Lightning Network...</span>
              </div>
            </div>

            <div className="flex gap-2">
              <a
                href={`lightning:${invoice.pr}`}
                className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400"
              >
                <span>Open in Lightning Wallet</span>
                <ExternalLink className="size-3" />
              </a>
              <button
                onClick={() => setInvoice(null)}
                className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-2.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Change Package
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
