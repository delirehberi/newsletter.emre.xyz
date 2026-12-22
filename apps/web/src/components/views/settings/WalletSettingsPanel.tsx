import { useEffect, useState } from 'react';
import { Radio } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import type { CreditLedgerData } from '../../../lib/api';
import { Alert } from '../../ui/Alert';
import { ConfirmDialog } from '../../ui/ConfirmDialog';

/** The wallet status rides on the ledger response; one transaction keeps that payload small. */
const WALLET_STATUS_PAGE_SIZE = 1;

type StatusMessage = { type: 'success' | 'error'; text: string };

/**
 * Settings tab for pairing a Nostr Wallet Connect (NIP-47) Lightning wallet used
 * for automatic credit top-ups.
 */
export function WalletSettingsPanel() {
  const { client } = useAuth();

  const [ledger, setLedger] = useState<CreditLedgerData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState<number>(0);

  const [nwcUri, setNwcUri] = useState<string>('');
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [isDisconnectPending, setIsDisconnectPending] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<StatusMessage | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    client
      .getLedger({ page: 1, limit: WALLET_STATUS_PAGE_SIZE, signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        if (!res.success || !res.data) {
          throw new Error(res.error || 'Failed to load wallet status');
        }
        setLoadError(null);
        setLedger(res.data);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError((err as Error).message);
      });
    return () => controller.abort();
  }, [client, reloadKey]);

  const refreshWallet = () => setReloadKey((key) => key + 1);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nwcUri.trim()) return;
    setIsConnecting(true);
    setStatusMessage(null);
    try {
      const res = await client.connectNwc(nwcUri.trim());
      if (!res.success) {
        throw new Error(res.error || 'Failed to connect NWC wallet');
      }
      setNwcUri('');
      setStatusMessage({ type: 'success', text: 'NWC Wallet paired successfully!' });
      refreshWallet();
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    setIsDisconnectPending(false);
    try {
      const res = await client.disconnectNwc();
      if (!res.success) {
        throw new Error(res.error || 'Failed to disconnect NWC wallet');
      }
      setStatusMessage({ type: 'success', text: 'NWC wallet disconnected.' });
      refreshWallet();
    } catch (err) {
      setStatusMessage({ type: 'error', text: (err as Error).message });
    }
  };

  return (
    <div className="space-y-4">
      {statusMessage && <Alert tone={statusMessage.type}>{statusMessage.text}</Alert>}
      {loadError && <Alert tone="error">{`Wallet status unavailable: ${loadError}`}</Alert>}

      {isDisconnectPending && (
        <ConfirmDialog
          title="Disconnect NWC wallet"
          message="Disconnect NWC wallet?"
          confirmLabel="Disconnect"
          onConfirm={handleDisconnect}
          onCancel={() => setIsDisconnectPending(false)}
        />
      )}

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
            <span className="rounded-full bg-success/10 border border-success/20 px-2.5 py-0.5 text-xs font-semibold text-success-400">
              Connected
            </span>
          )}
        </div>

        {ledger === null && loadError === null && <p className="text-xs text-fg-muted">Loading wallet status...</p>}

        {ledger?.nwcConnected ? (
          <div className="flex items-center justify-between rounded-xl border border-line bg-app p-4">
            <div className="text-xs">
              <span className="text-fg-muted">Wallet Pubkey: </span>
              <code className="font-mono text-brand-soft">
                {ledger.nwcWalletPubkey ? `${ledger.nwcWalletPubkey.slice(0, 16)}...` : 'Connected'}
              </code>
            </div>
            <button
              onClick={() => setIsDisconnectPending(true)}
              className="rounded-lg border border-line-strong bg-surface px-3 py-1.5 text-xs font-medium text-error-400 hover:bg-error-950/30"
            >
              Disconnect Wallet
            </button>
          </div>
        ) : (
          ledger !== null && (
            <form onSubmit={handleConnect} className="flex gap-2">
              <input
                type="text"
                value={nwcUri}
                onChange={(e) => setNwcUri(e.target.value)}
                placeholder="nostr+walletconnect://... or nostrconnect://..."
                className="flex-1 rounded-xl border border-line bg-app px-3.5 py-2 text-xs font-mono text-white placeholder-fg-faint focus:border-brand focus:outline-none"
              />
              <button
                type="submit"
                disabled={isConnecting || !nwcUri.trim()}
                className="rounded-xl bg-brand-strong px-4 py-2 text-xs font-semibold text-white hover:bg-brand disabled:opacity-50"
              >
                {isConnecting ? 'Connecting...' : 'Connect NWC'}
              </button>
            </form>
          )
        )}
      </div>
    </div>
  );
}
