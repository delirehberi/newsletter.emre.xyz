import { useEffect, useState } from 'react';
import { AlertCircle, Check, Loader2, Send } from 'lucide-react';
import type { DmProtocol } from '@nostr-newsletter/core';
import { useAuth } from '../context/AuthContext';
import type { DmBroadcastStatus, NewsletterItem, TagItem } from '../lib/api';
import { broadcastNewsletterDm } from '../lib/nostr-dm';

const STATUS_POLL_INTERVAL_MS = 5_000;

type Status = { type: 'success' | 'error'; text: string } | null;

export function DmBroadcastPanel({ newsletter }: { newsletter: NewsletterItem }) {
  const { client, pubkey } = useAuth();
  const [tags, setTags] = useState<TagItem[]>([]);
  const [tagId, setTagId] = useState('');
  const [protocol, setProtocol] = useState<DmProtocol>('nip17');
  const [audienceSize, setAudienceSize] = useState<number | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const [broadcastId, setBroadcastId] = useState<string | null>(null);
  const [progress, setProgress] = useState<DmBroadcastStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    client.listTags().then((res) => {
      if (!cancelled && res.success && res.data) setTags(res.data);
    }).catch((error: unknown) => console.warn('[DmBroadcastPanel] Failed to load tags:', error));
    return () => { cancelled = true; };
  }, [client]);

  useEffect(() => {
    let cancelled = false;
    setAudienceSize(null);
    client.getDmAudience(tagId || undefined).then((res) => {
      if (!cancelled && res.success && res.data) setAudienceSize(res.data.length);
    }).catch((error: unknown) => console.warn('[DmBroadcastPanel] Failed to load audience:', error));
    return () => { cancelled = true; };
  }, [client, tagId, broadcastId]);

  useEffect(() => {
    if (!broadcastId) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await client.getDmBroadcast(broadcastId);
        if (cancelled || !res.success || !res.data) return;
        setProgress(res.data);
        if (res.data.pending > 0) timer = setTimeout(poll, STATUS_POLL_INTERVAL_MS);
      } catch (error) {
        console.warn('[DmBroadcastPanel] Failed to poll broadcast status:', error);
      }
    };
    let timer: ReturnType<typeof setTimeout> = setTimeout(poll, 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [client, broadcastId]);

  const canSend = Boolean(pubkey && newsletter.structuredContent && audienceSize && !isSending);

  const handleSend = async () => {
    if (!pubkey) return;
    setIsSending(true);
    setStatus(null);
    setProgress(null);
    try {
      const result = await broadcastNewsletterDm(client, newsletter, pubkey, { protocol, tagId: tagId || undefined });
      setBroadcastId(result.broadcastId);
      setStatus({ type: 'success', text: `Queued DMs for ${result.total} subscribers. Delivery is paced per relay.` });
    } catch (error) {
      setStatus({ type: 'error', text: error instanceof Error ? error.message : 'Failed to send Nostr DMs' });
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-2.5">
      <div className="space-y-0.5">
        <h3 className="text-xs font-semibold text-white">Send as Nostr DM</h3>
        <p className="text-[11px] text-slate-400">
          Sends this issue as Markdown to subscribers who opted in to Nostr DMs. Messages are encrypted in your browser.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={tagId}
          onChange={(event) => setTagId(event.target.value)}
          aria-label="Audience segment"
          className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white"
        >
          <option value="">All opted-in subscribers</option>
          {tags.map((tag) => <option key={tag.id} value={tag.id}>Tag: {tag.name}</option>)}
        </select>
        <select
          value={protocol}
          onChange={(event) => setProtocol(event.target.value as DmProtocol)}
          aria-label="DM protocol"
          className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white"
        >
          <option value="nip17">Private DM (NIP-17)</option>
          <option value="nip04">Legacy DM (NIP-04)</option>
        </select>
        <button
          type="button"
          onClick={handleSend}
          disabled={!canSend}
          className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50"
        >
          {isSending ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
          <span>Send to {audienceSize ?? '…'} subscribers</span>
        </button>
      </div>
      {protocol === 'nip04' && (
        <p className="text-[11px] text-amber-400">NIP-04 exposes who messaged whom and when. Prefer NIP-17 unless a recipient needs it.</p>
      )}
      {status && (
        <div className={`flex items-center gap-1.5 text-[11px] ${status.type === 'success' ? 'text-emerald-400' : 'text-rose-400'}`}>
          {status.type === 'success' ? <Check className="size-3.5" /> : <AlertCircle className="size-3.5" />}
          <span>{status.text}</span>
        </div>
      )}
      {progress && (
        <p className="text-[11px] text-slate-400">
          Delivered {progress.sent} of {progress.total} · {progress.pending} pending · {progress.failed} failed
        </p>
      )}
    </div>
  );
}
