/**
 * Kind 30004 / 30005 (Curated Bookmark & Article Sets) & Kind 6 (Repost) Parsers
 */

import type { NostrEvent } from 'nostr-tools';
import { addressToNaddr, pubkeyToNpub } from '../nip19';

export interface ParsedCuratedList {
  id: string;
  naddr: string;
  pubkey: string;
  npub: string;
  identifier: string;
  title: string;
  summary?: string;
  itemEventIds: string[];
  itemPubkeys: string[];
  itemAddresses: string[];
  createdAt: number;
}

export interface ParsedRepost {
  id: string;
  pubkey: string;
  npub: string;
  repostedEventId?: string;
  repostedPubkey?: string;
  createdAt: number;
}

export function parseCuratedListEvent(event: NostrEvent): ParsedCuratedList {
  if (event.kind !== 30004 && event.kind !== 30005 && event.kind !== 30001 && event.kind !== 30000) {
    throw new Error(`Expected curated list event, got Kind ${event.kind}`);
  }

  const npub = /^[0-9a-fA-F]{64}$/.test(event.pubkey) ? pubkeyToNpub(event.pubkey) : event.pubkey;
  let identifier = '';
  let title = 'Curated Collection';
  let summary: string | undefined;
  const itemEventIds: string[] = [];
  const itemPubkeys: string[] = [];
  const itemAddresses: string[] = [];

  for (const tag of event.tags) {
    const [name, val] = tag;
    if (!val) continue;

    if (name === 'd') {
      identifier = val;
    } else if (name === 'title' || name === 'name') {
      title = val.trim();
    } else if (name === 'summary' || name === 'description') {
      summary = val.trim();
    } else if (name === 'e') {
      itemEventIds.push(val);
    } else if (name === 'p') {
      itemPubkeys.push(val);
    } else if (name === 'a') {
      itemAddresses.push(val);
    }
  }

  const naddr = addressToNaddr(event.kind, event.pubkey, identifier);

  return {
    id: event.id,
    naddr,
    pubkey: event.pubkey,
    npub,
    identifier,
    title,
    summary,
    itemEventIds,
    itemPubkeys,
    itemAddresses,
    createdAt: event.created_at,
  };
}

export function parseRepostEvent(event: NostrEvent): ParsedRepost {
  if (event.kind !== 6 && event.kind !== 16) {
    throw new Error(`Expected Kind 6 or 16 repost event, got Kind ${event.kind}`);
  }

  const npub = pubkeyToNpub(event.pubkey);
  let repostedEventId: string | undefined;
  let repostedPubkey: string | undefined;

  for (const tag of event.tags) {
    if (tag[0] === 'e' && tag[1] && !repostedEventId) {
      repostedEventId = tag[1];
    }
    if (tag[0] === 'p' && tag[1] && !repostedPubkey) {
      repostedPubkey = tag[1];
    }
  }

  return {
    id: event.id,
    pubkey: event.pubkey,
    npub,
    repostedEventId,
    repostedPubkey,
    createdAt: event.created_at,
  };
}
