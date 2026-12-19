/**
 * Synthesis Input Guard
 * Bounds and authenticates client-supplied Nostr events before they reach the AI prompt.
 */

import { matchFilters, verifyEvent, type Filter, type NostrEvent } from 'nostr-tools';
import { MAX_SYNTHESIS_EVENTS, SignedNostrEventSchema, type SignedNostrEvent } from './schemas';
import { NOSTR_CONTENT_KINDS, type NostrContentType, type resolveFilterFlags } from '../nostr/ingestion';

/** Maximum combined characters of event content and tag values forwarded to synthesis. */
export const MAX_SYNTHESIS_CONTENT_CHARS = 500_000;

const PROFILE_KIND = 0;
const ZAP_RECEIPT_KIND = 9735;
const RELAY_LIST_KIND = 10002;
type FetchFlags = ReturnType<typeof resolveFilterFlags>;
const CONTENT_FLAGS: [keyof FetchFlags, NostrContentType][] = [
  ['includeNotes', 'notes'], ['includeArticles', 'articles'], ['includeVideos', 'videos'],
  ['includeHighlights', 'highlights'], ['includeReading', 'reading'], ['includeWatching', 'watching'],
  ['includeBookmarks', 'bookmarks'], ['includeEvents', 'events'], ['includeLiveStreams', 'livestreams'],
  ['includeAudio', 'audio'], ['includePolls', 'polls'], ['includeGit', 'git'],
];

/** The same bounded query contract is enforced on relay responses by both fetch paths. */
export function createSynthesisFetchFilters(options: {
  pubkeys: string[];
  flags: FetchFlags;
  since?: number;
  until?: number;
}): Filter[] {
  const { pubkeys, flags, since, until } = options;
  const kinds = CONTENT_FLAGS.flatMap(([flag, type]) => flags[flag] ? NOSTR_CONTENT_KINDS[type] : []);
  const window = {
    ...(since !== undefined && since > 0 ? { since } : {}),
    ...(until !== undefined ? { until } : {}),
  };
  const filters: Filter[] = [];
  if (kinds.length > 0) {
    filters.push({ authors: pubkeys, kinds: [...new Set(kinds)], ...window, limit: MAX_SYNTHESIS_EVENTS });
  }
  filters.push({ authors: pubkeys, kinds: [PROFILE_KIND, RELAY_LIST_KIND], limit: MAX_SYNTHESIS_EVENTS });
  if (flags.includeZaps) {
    filters.push({ kinds: [ZAP_RECEIPT_KIND], '#p': pubkeys, ...window, limit: MAX_SYNTHESIS_EVENTS });
  }
  return filters;
}

export type SynthesisEventsResult =
  | { ok: true; events: NostrEvent[]; droppedCount: number }
  | { ok: false; error: string };

function eventSize(event: SignedNostrEvent): number {
  let size = event.content.length;
  for (const tag of event.tags) {
    for (const value of tag) size += value.length;
  }
  return size;
}

/**
 * Selects relay results for synthesis without trusting relay filters or cached verification flags.
 * Oversized, malformed, forged and unrelated events are dropped before they can poison a request.
 */
export function selectFetchedEvents(events: readonly unknown[], filters: Filter[]): NostrEvent[] {
  const candidates: NostrEvent[] = [];
  for (const event of events) {
    // Parsing strips both unknown fields and nostr-tools' cached verification symbol.
    const parsed = SignedNostrEventSchema.safeParse(event);
    if (!parsed.success || eventSize(parsed.data) > MAX_SYNTHESIS_CONTENT_CHARS) continue;
    if (matchFilters(filters, parsed.data)) candidates.push(parsed.data);
  }
  candidates.sort((a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id));
  const accepted = new Map<string, NostrEvent>();
  let totalChars = 0;
  for (const candidate of candidates) {
    if (accepted.size >= MAX_SYNTHESIS_EVENTS) break;
    const size = eventSize(candidate);
    if (accepted.has(candidate.id) || totalChars + size > MAX_SYNTHESIS_CONTENT_CHARS) continue;
    if (!verifyEvent(candidate)) continue;
    accepted.set(candidate.id, candidate);
    totalChars += size;
  }
  return [...accepted.values()];
}

/**
 * True when the event can contribute to `authorPubkey`'s newsletter: their own events, zap receipts
 * addressed to them (signed by the LNURL server, so the author is not the signer), and kind 0
 * profiles used to name zappers.
 */
function isRelevantToAuthor(event: SignedNostrEvent, authorPubkey: string): boolean {
  if (event.pubkey === authorPubkey) return true;
  if (event.kind === PROFILE_KIND) return true;
  if (event.kind === ZAP_RECEIPT_KIND) {
    return event.tags.some((tag) => tag[0] === 'p' && tag[1] === authorPubkey);
  }
  return false;
}

/**
 * Validates client-supplied events for synthesis:
 * - at most MAX_SYNTHESIS_EVENTS events and MAX_SYNTHESIS_CONTENT_CHARS characters in total;
 * - every event must carry a valid Schnorr signature over its canonical id (a forged or edited
 *   event rejects the whole request rather than being silently dropped);
 * - events unrelated to the authenticated author are dropped.
 */
export function prepareSynthesisEvents(authorPubkey: string, events: SignedNostrEvent[]): SynthesisEventsResult {
  if (events.length > MAX_SYNTHESIS_EVENTS) {
    return { ok: false, error: `Too many events: at most ${MAX_SYNTHESIS_EVENTS} are accepted` };
  }

  let totalChars = 0;
  for (const event of events) {
    totalChars += eventSize(event);
    if (totalChars > MAX_SYNTHESIS_CONTENT_CHARS) {
      return {
        ok: false,
        error: `Event content is too large: at most ${MAX_SYNTHESIS_CONTENT_CHARS} characters are accepted`,
      };
    }
  }

  const accepted: NostrEvent[] = [];
  for (const event of events) {
    // verifyEvent recomputes the id from the event fields and checks the signature against it. The
    // event is rebuilt field by field: nostr-tools caches a "verified" symbol on event objects, and a
    // spread copy would carry that flag over and skip the check.
    const candidate: NostrEvent = {
      id: event.id,
      pubkey: event.pubkey,
      sig: event.sig,
      kind: event.kind,
      created_at: event.created_at,
      content: event.content,
      tags: event.tags.map((tag) => [...tag]),
    };
    if (!verifyEvent(candidate)) {
      return { ok: false, error: `Event ${event.id} has an invalid id or signature` };
    }
    if (isRelevantToAuthor(event, authorPubkey)) {
      accepted.push(candidate);
    }
  }

  return { ok: true, events: accepted, droppedCount: events.length - accepted.length };
}
