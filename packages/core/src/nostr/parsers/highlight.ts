/**
 * Kind 9802 (NIP-84 Highlights) Parser
 * Extracts highlighted text quotes, source articles/events, context, and commentary.
 */

import type { NostrEvent } from 'nostr-tools';
import { pubkeyToNpub, noteIdToNote } from '../nip19';

export interface ParsedHighlight {
  id: string;
  pubkey: string;
  npub: string;
  content: string; // The highlighted text selection
  sourceUrl?: string; // Direct web or external URL (r tag)
  sourceEventId?: string; // Nostr event ID of source (e tag)
  sourceEventNote?: string; // note1... representation
  sourceAddress?: string; // Address pointer for parameterized replaceable events (a tag)
  sourceAuthorPubkey?: string; // Original creator of highlighted text (p tag)
  context?: string; // Surrounding contextual paragraph (context tag)
  comment?: string; // Curator's own thoughts or comment on this quote (comment tag)
  createdAt: number;
}

export function parseHighlightEvent(event: NostrEvent): ParsedHighlight {
  if (event.kind !== 9802) {
    throw new Error(`Expected Kind 9802 highlight event, got Kind ${event.kind}`);
  }

  const npub = pubkeyToNpub(event.pubkey);
  let sourceUrl: string | undefined;
  let sourceEventId: string | undefined;
  let sourceAddress: string | undefined;
  let sourceAuthorPubkey: string | undefined;
  let context: string | undefined;
  let comment: string | undefined;

  for (const tag of event.tags) {
    const [name, val] = tag;
    if (!val) continue;

    if (name === 'r' && !sourceUrl) {
      sourceUrl = val;
    } else if (name === 'e' && !sourceEventId) {
      sourceEventId = val;
    } else if (name === 'a' && !sourceAddress) {
      sourceAddress = val;
    } else if (name === 'p' && !sourceAuthorPubkey) {
      sourceAuthorPubkey = val;
    } else if (name === 'context') {
      context = val.trim();
    } else if (name === 'comment') {
      comment = val.trim();
    }
  }

  return {
    id: event.id,
    pubkey: event.pubkey,
    npub,
    content: (event.content || '').trim(),
    sourceUrl,
    sourceEventId,
    sourceEventNote: sourceEventId ? noteIdToNote(sourceEventId) : undefined,
    sourceAddress,
    sourceAuthorPubkey,
    context,
    comment,
    createdAt: event.created_at,
  };
}
