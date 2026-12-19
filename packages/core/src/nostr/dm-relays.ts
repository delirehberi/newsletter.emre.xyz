/**
 * Resolves where a recipient wants to receive DMs.
 * NIP-17 recipients publish a kind 10050 list of DM inbox relays; otherwise their NIP-65 read relays
 * (kind 10002) are used, then the bootstrap relays.
 */

import { DEFAULT_BOOTSTRAP_RELAYS, extractAuthorRelays, normalizeRelayUrl } from './nip65';

export const DM_INBOX_RELAY_LIST_KIND = 10050;
/** Inbox relays used per recipient; NIP-17 recommends keeping the list short. */
export const MAX_INBOX_RELAYS_PER_RECIPIENT = 3;

export interface InboxRelayEvents {
  /** Latest kind 10050 event tags, if any. */
  dmRelayTags?: string[][];
  /** Latest kind 10002 event tags, if any. */
  nip65Tags?: string[][];
}

export interface DmRelayTarget {
  relays: string[];
  /** Where the relays came from; `nip65` and `bootstrap` mean the recipient has no NIP-17 inbox list. */
  source: 'dm-inbox' | 'nip65' | 'bootstrap';
}

/** Parses kind 10050 `relay` tags into normalized, deduplicated URLs. Malformed URLs are skipped. */
export function parseDmInboxRelays(tags: string[][]): string[] {
  const relays: string[] = [];
  for (const tag of tags) {
    if (tag[0] !== 'relay' || !tag[1]) continue;
    let url: string;
    try {
      url = normalizeRelayUrl(tag[1]);
    } catch {
      continue;
    }
    if (!relays.includes(url)) relays.push(url);
  }
  return relays;
}

export function resolveDmRelays(pubkey: string, events: InboxRelayEvents): DmRelayTarget {
  const inbox = parseDmInboxRelays(events.dmRelayTags ?? []);
  if (inbox.length > 0) return { relays: inbox.slice(0, MAX_INBOX_RELAYS_PER_RECIPIENT), source: 'dm-inbox' };

  if (events.nip65Tags) {
    const read = extractAuthorRelays(pubkey, events.nip65Tags).readRelays;
    const usesBootstrap = read.every((relay) => DEFAULT_BOOTSTRAP_RELAYS.includes(relay));
    if (!usesBootstrap) return { relays: read.slice(0, MAX_INBOX_RELAYS_PER_RECIPIENT), source: 'nip65' };
  }
  return { relays: DEFAULT_BOOTSTRAP_RELAYS.slice(0, MAX_INBOX_RELAYS_PER_RECIPIENT), source: 'bootstrap' };
}
