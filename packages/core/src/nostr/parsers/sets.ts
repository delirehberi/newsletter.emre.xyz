/**
 * Kind 30004 (Reading Sets), 30005 (Watch Lists), 30007 (Audio Sets), 10003 / 30001 / 30003 (Bookmarks)
 * NIP-51 Curated Sets & Bookmark Collections Parser
 */

import type { NostrEvent } from 'nostr-tools';
import { pubkeyToNpub, addressToNaddr } from '../nip19';

export type CuratedSetType = 'reading' | 'watching' | 'audio' | 'bookmarks' | 'generic';

export interface ParsedCuratedSetItem {
  type: 'event' | 'address' | 'url';
  value: string;
  relay?: string;
  label?: string;
}

export interface ParsedCuratedSet {
  id: string;
  naddr?: string;
  pubkey: string;
  npub: string;
  kind: number;
  setType: CuratedSetType;
  identifier: string;
  title: string;
  summary?: string;
  image?: string;
  items: ParsedCuratedSetItem[];
  itemCount: number;
  hashtags: string[];
  createdAt: number;
}

export function parseCuratedSetEvent(event: NostrEvent): ParsedCuratedSet {
  let setType: CuratedSetType = 'generic';
  switch (event.kind) {
    case 30004:
      setType = 'reading';
      break;
    case 30005:
      setType = 'watching';
      break;
    case 30007:
      setType = 'audio';
      break;
    case 10003:
    case 30001:
    case 30003:
      setType = 'bookmarks';
      break;
  }

  const npub = pubkeyToNpub(event.pubkey);
  let identifier = '';
  let title =
    setType === 'reading'
      ? 'Curated Reading List'
      : setType === 'watching'
      ? 'Curated Watch List'
      : setType === 'audio'
      ? 'Curated Audio Collection'
      : setType === 'bookmarks'
      ? 'Public Bookmarks'
      : 'Curated Collection';
  let summary: string | undefined;
  let image: string | undefined;
  const items: ParsedCuratedSetItem[] = [];
  const hashtags: string[] = [];

  for (const tag of event.tags) {
    const [name, val, extra, label] = tag;
    if (!val) continue;

    if (name === 'd') {
      identifier = val;
    } else if (name === 'title' || name === 'name') {
      title = val.trim();
    } else if (name === 'description' || name === 'summary') {
      summary = val.trim();
    } else if (name === 'image' || name === 'thumb') {
      image = val.trim();
    } else if (name === 'a') {
      items.push({
        type: 'address',
        value: val,
        relay: extra,
        label,
      });
    } else if (name === 'e') {
      items.push({
        type: 'event',
        value: val,
        relay: extra,
        label,
      });
    } else if (name === 'r') {
      items.push({
        type: 'url',
        value: val,
        label: extra,
      });
    } else if (name === 't') {
      hashtags.push(val.toLowerCase().trim());
    }
  }

  const naddr =
    event.kind >= 30000 && event.kind < 40000
      ? addressToNaddr(event.kind, event.pubkey, identifier)
      : undefined;

  return {
    id: event.id,
    naddr,
    pubkey: event.pubkey,
    npub,
    kind: event.kind,
    setType,
    identifier,
    title,
    summary: summary || (event.content ? event.content.trim() : undefined),
    image,
    items,
    itemCount: items.length,
    hashtags,
    createdAt: event.created_at,
  };
}
