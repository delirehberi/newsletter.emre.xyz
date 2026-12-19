import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Loader2, Radio } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { NewsletterItem } from '../lib/api';
import { crossPublishNewsletter } from '../lib/nostr-publish';

interface CrossPublishPanelProps {
  newsletter: NewsletterItem;
  /** Called with the fields recorded on the newsletter after a successful publish. */
  onPublished: (update: Pick<NewsletterItem, 'nostrEventId' | 'nostrNaddr' | 'nostrPublishedAt' | 'nostrRelays'>) => void;
}

type Status = { type: 'success' | 'error'; text: string } | null;

export function CrossPublishPanel({ newsletter, onPublished }: CrossPublishPanelProps) {
  const { client, pubkey } = useAuth();
  const [isPublishing, setIsPublishing] = useState(false);
  const [status, setStatus] = useState<Status>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const canPublish = Boolean(pubkey && newsletter.structuredContent && newsletter.status !== 'synthesizing');

  const handlePublish = async () => {
    if (!pubkey) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setIsPublishing(true);
    setStatus(null);
    try {
      const result = await crossPublishNewsletter(client, newsletter, pubkey, controller.signal);
      const accepted = result.relays.filter((relay) => relay.accepted).length;
      onPublished({
        nostrEventId: result.eventId,
        nostrNaddr: result.naddr,
        nostrPublishedAt: result.publishedAt,
        nostrRelays: JSON.stringify(result.relays.filter((relay) => relay.accepted).map((relay) => relay.relay)),
      });
      setStatus({ type: 'success', text: `Published to ${accepted} of ${result.relays.length} relays.` });
    } catch (error) {
      if (controller.signal.aborted) return;
      setStatus({ type: 'error', text: error instanceof Error ? error.message : 'Failed to publish to Nostr' });
    } finally {
      if (abortRef.current === controller) setIsPublishing(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h3 className="text-xs font-semibold text-white">Cross-publish to Nostr</h3>
          <p className="text-[11px] text-slate-400">
            Signs this issue as a long-form article (NIP-23) and sends it to your write relays. Publishing again updates it.
          </p>
        </div>
        <button
          type="button"
          onClick={handlePublish}
          disabled={!canPublish || isPublishing}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500 disabled:opacity-50"
        >
          {isPublishing ? <Loader2 className="size-3.5 animate-spin" /> : <Radio className="size-3.5" />}
          <span>{newsletter.nostrNaddr ? 'Update on Nostr' : 'Publish to Nostr'}</span>
        </button>
      </div>

      {newsletter.nostrNaddr && (
        <p className="break-all font-mono text-[11px] text-slate-300">{newsletter.nostrNaddr}</p>
      )}

      {status && (
        <div
          role="alert"
          className={`flex items-center gap-2 rounded-xl p-2.5 text-xs ${
            status.type === 'success'
              ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          {status.type === 'success' ? <Check className="size-3.5 shrink-0" /> : <AlertCircle className="size-3.5 shrink-0" />}
          <span>{status.text}</span>
        </div>
      )}
    </div>
  );
}
