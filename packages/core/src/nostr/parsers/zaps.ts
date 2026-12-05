/**
 * Kind 9735 (NIP-57 Zap Receipt) Parser & Leaderboard Aggregator
 * Extracts zap amounts in satoshis, zap sender, message, and aggregates top weekly supporters.
 */

import type { NostrEvent } from 'nostr-tools';
import { pubkeyToNpub } from '../nip19';

export interface ParsedZap {
  id: string;
  recipientPubkey: string;
  senderPubkey?: string;
  senderNpub?: string;
  targetEventId?: string;
  amountMillisats: number;
  amountSats: number;
  comment?: string;
  bolt11?: string;
  createdAt: number;
}

export interface ZapLeaderboardEntry {
  pubkey: string;
  npub: string;
  name?: string;
  nip05?: string;
  totalSats: number;
  zapCount: number;
  latestComment?: string;
}

export interface SupporterProfileInfo {
  name?: string;
  displayName?: string;
  nip05?: string;
}

/**
 * Extracts satoshi amount from BOLT-11 invoice string (e.g. lnbc100u, lnbc10n, lnbc1m, lnbc50000n, etc.)
 */
export function extractSatsFromBolt11(bolt11: string): number {
  if (!bolt11 || !bolt11.toLowerCase().startsWith('lnbc')) {
    return 0;
  }

  const match = bolt11.toLowerCase().match(/^lnbc(\d+)([munp]?)/);
  if (!match) return 0;

  const num = parseInt(match[1] || '0', 10);
  const multiplier = match[2];

  let btc = 0;
  switch (multiplier) {
    case 'm': // milli-btc
      btc = num * 0.001;
      break;
    case 'u': // micro-btc
      btc = num * 0.000001;
      break;
    case 'n': // nano-btc
      btc = num * 0.000000001;
      break;
    case 'p': // pico-btc
      btc = num * 0.000000000001;
      break;
    default:
      btc = num;
  }

  return Math.round(btc * 100_000_000);
}

export function parseZapEvent(event: NostrEvent): ParsedZap {
  if (event.kind !== 9735) {
    throw new Error(`Expected Kind 9735 event, got Kind ${event.kind}`);
  }

  let recipientPubkey = '';
  let targetEventId: string | undefined;
  let bolt11: string | undefined;
  let descriptionJson: string | undefined;

  for (const tag of event.tags) {
    const [name, val] = tag;
    if (!val) continue;

    if (name === 'p') {
      recipientPubkey = val;
    } else if (name === 'e') {
      targetEventId = val;
    } else if (name === 'bolt11') {
      bolt11 = val;
    } else if (name === 'description') {
      descriptionJson = val;
    }
  }

  let senderPubkey: string | undefined;
  let comment: string | undefined;
  let amountMillisats = 0;

  if (descriptionJson) {
    try {
      const zapRequest = JSON.parse(descriptionJson) as NostrEvent;
      if (zapRequest && zapRequest.pubkey) {
        senderPubkey = zapRequest.pubkey;
      }
      if (zapRequest && zapRequest.content) {
        comment = zapRequest.content.trim();
      }

      // Check for amount tag in zap request (in millisats)
      const amountTag = zapRequest?.tags?.find((t) => t[0] === 'amount')?.[1];
      if (amountTag) {
        const parsedMsats = parseInt(amountTag, 10);
        if (!isNaN(parsedMsats)) {
          amountMillisats = parsedMsats;
        }
      }
    } catch {
      // Ignore JSON parse error on malformed description tag
    }
  }

  let amountSats = Math.floor(amountMillisats / 1000);
  if (amountSats === 0 && bolt11) {
    amountSats = extractSatsFromBolt11(bolt11);
    amountMillisats = amountSats * 1000;
  }

  const senderNpub = senderPubkey ? pubkeyToNpub(senderPubkey) : undefined;

  return {
    id: event.id,
    recipientPubkey,
    senderPubkey,
    senderNpub,
    targetEventId,
    amountMillisats,
    amountSats,
    comment,
    bolt11,
    createdAt: event.created_at,
  };
}

/**
 * Aggregates a list of parsed zaps into a sorted leaderboard of top weekly supporters.
 */
export function aggregateZapLeaderboard(
  zaps: ParsedZap[],
  limit: number = 10,
  profilesMap?: Map<string, SupporterProfileInfo> | Record<string, SupporterProfileInfo>
): ZapLeaderboardEntry[] {
  const map = new Map<string, { totalSats: number; count: number; latestComment?: string }>();

  for (const zap of zaps) {
    if (!zap.senderPubkey || zap.amountSats <= 0) continue;

    const existing = map.get(zap.senderPubkey) || { totalSats: 0, count: 0, latestComment: undefined };
    existing.totalSats += zap.amountSats;
    existing.count += 1;
    if (zap.comment && (!existing.latestComment || zap.comment.length > existing.latestComment.length)) {
      existing.latestComment = zap.comment;
    }
    map.set(zap.senderPubkey, existing);
  }

  const entries: ZapLeaderboardEntry[] = [];
  for (const [pubkey, data] of map.entries()) {
    const profile = profilesMap instanceof Map ? profilesMap.get(pubkey) : profilesMap?.[pubkey];
    const resolvedName = profile?.displayName?.trim() || profile?.name?.trim() || undefined;
    const resolvedNip05 = profile?.nip05?.trim() || undefined;

    entries.push({
      pubkey,
      npub: pubkeyToNpub(pubkey),
      name: resolvedName || (resolvedNip05 ? resolvedNip05 : undefined),
      nip05: resolvedNip05,
      totalSats: data.totalSats,
      zapCount: data.count,
      latestComment: data.latestComment,
    });
  }

  // Sort descending by totalSats
  entries.sort((a, b) => b.totalSats - a.totalSats);

  return entries.slice(0, limit);
}
