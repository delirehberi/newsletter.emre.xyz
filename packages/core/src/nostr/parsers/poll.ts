/**
 * Kind 1068 (NIP-69 Polls) Parser
 * Extracts interactive community poll questions, options, and expiration timestamps.
 */

import type { NostrEvent } from 'nostr-tools';
import { pubkeyToNpub, noteIdToNote } from '../nip19';

export interface PollOption {
  index: number;
  label: string;
}

export interface ParsedPoll {
  id: string;
  noteId: string;
  pubkey: string;
  npub: string;
  question: string;
  options: PollOption[];
  endsAt?: number;
  isClosed: boolean;
  createdAt: number;
}

export function parsePollEvent(event: NostrEvent): ParsedPoll {
  if (event.kind !== 1068) {
    throw new Error(`Expected Kind 1068 poll event, got Kind ${event.kind}`);
  }

  const npub = pubkeyToNpub(event.pubkey);
  const noteId = noteIdToNote(event.id);
  const options: PollOption[] = [];
  let endsAt: number | undefined;

  for (const tag of event.tags) {
    const [name, val, label] = tag;
    if (!val) continue;

    if (name === 'poll_option') {
      const idx = parseInt(val, 10);
      options.push({
        index: isNaN(idx) ? options.length : idx,
        label: (label || val).trim(),
      });
    } else if (name === 'endsAt' || name === 'closed_at') {
      const ts = parseInt(val, 10);
      if (!isNaN(ts)) endsAt = ts;
    }
  }

  const now = Math.floor(Date.now() / 1000);
  const isClosed = endsAt !== undefined && endsAt <= now;

  return {
    id: event.id,
    noteId,
    pubkey: event.pubkey,
    npub,
    question: (event.content || '').trim(),
    options,
    endsAt,
    isClosed,
    createdAt: event.created_at,
  };
}
