/**
 * Kind 9735 (NIP-57 Zap Receipt) Parser & Leaderboard Aggregator
 * Extracts zap amounts in satoshis, zap sender, message, and aggregates top weekly supporters.
 */

import { verifyEvent, type NostrEvent } from 'nostr-tools';
import { sha256 } from '@noble/hashes/sha2.js';
import { hex, utf8 } from '@scure/base';
import { decodeBolt11, fetchLnurlPayParams, type DecodedBolt11Invoice } from '../../billing/lightning';
import { pubkeyToNpub } from '../nip19';
import { parseProfileEvent } from './profile';

const PROFILE_KIND = 0;
const ZAP_REQUEST_KIND = 9734;
const ZAP_RECEIPT_KIND = 9735;
const LNURL_LOOKUP_TIMEOUT_MS = 5_000;
const HEX_PUBKEY_PATTERN = /^[0-9a-f]{64}$/;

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

/**
 * Structural parse of a kind 9735 receipt without any trust checks. Only use it where the receipt is
 * not counted as a supporter (e.g. prefetching zapper profiles). Use `verifyZapReceipt` before
 * attributing an amount, a sender or a comment to an author.
 */
export function parseZapEvent(event: NostrEvent): ParsedZap {
  if (event.kind !== ZAP_RECEIPT_KIND) {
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

  if (descriptionJson) {
    try {
      const zapRequest = JSON.parse(descriptionJson) as NostrEvent;
      if (zapRequest && zapRequest.pubkey) {
        senderPubkey = zapRequest.pubkey;
      }
      if (zapRequest && zapRequest.content) {
        comment = zapRequest.content.trim();
      }
    } catch {
      // Ignore JSON parse error on malformed description tag
    }
  }

  // The amount comes from the invoice only: the zap request's `amount` tag is written by the sender.
  const amountSats = bolt11 ? extractSatsFromBolt11(bolt11) : 0;
  const amountMillisats = amountSats * 1000;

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
 * Checks the id and Schnorr signature of a fresh copy of the event. nostr-tools marks objects it has
 * already verified with a symbol, and a spread copy carries that mark over, so the check runs on a
 * field-by-field rebuild to make sure the signature is really checked.
 */
function hasValidSignature(event: NostrEvent): boolean {
  return verifyEvent({
    id: event.id,
    pubkey: event.pubkey,
    sig: event.sig,
    kind: event.kind,
    created_at: event.created_at,
    content: event.content,
    tags: event.tags.map((tag) => [...tag]),
  });
}

function parseZapRequest(descriptionJson: string): NostrEvent | undefined {
  let candidate: unknown;
  try {
    candidate = JSON.parse(descriptionJson);
  } catch {
    return undefined;
  }
  if (!candidate || typeof candidate !== 'object') return undefined;
  const { id, pubkey, sig, kind, created_at, content, tags } = candidate as Record<string, unknown>;
  const isShaped =
    typeof id === 'string' &&
    typeof pubkey === 'string' &&
    typeof sig === 'string' &&
    typeof kind === 'number' &&
    typeof created_at === 'number' &&
    typeof content === 'string' &&
    Array.isArray(tags);
  return isShaped ? (candidate as NostrEvent) : undefined;
}

function decodeInvoiceOrUndefined(bolt11: string): DecodedBolt11Invoice | undefined {
  try {
    return decodeBolt11(bolt11);
  } catch {
    return undefined;
  }
}

/**
 * Keeps a kind 9735 receipt only when it proves a payment to `authorPubkey` from the sender it names.
 * Returns undefined when any check fails:
 * - the receipt is signed by `receiptSignerPubkey` (the LNURL `nostrPubkey` of the author's Lightning
 *   address) and its signature is valid;
 * - it tags the author and carries exactly one description and a bolt11 invoice;
 * - the description is a validly signed kind 9734 zap request that tags the author;
 * - the invoice's description hash is the SHA-256 of that exact description, which binds the zap
 *   request to the invoice;
 * - the invoice encodes an amount above zero, and that amount is the one reported.
 * The invoice's node signature is not checked: the receipt signer is the trust anchor for the payment.
 */
export function verifyZapReceipt(
  event: NostrEvent,
  expected: { authorPubkey: string; receiptSignerPubkey: string | undefined }
): ParsedZap | undefined {
  if (event.kind !== ZAP_RECEIPT_KIND) return undefined;
  if (!expected.receiptSignerPubkey || event.pubkey !== expected.receiptSignerPubkey) return undefined;
  if (!hasValidSignature(event)) return undefined;

  const parsed = parseZapEvent(event);
  if (parsed.recipientPubkey !== expected.authorPubkey || !parsed.bolt11) return undefined;

  const descriptionTags = event.tags.filter((tag) => tag[0] === 'description');
  const descriptionJson = descriptionTags.length === 1 ? descriptionTags[0]?.[1] : undefined;
  if (!descriptionJson) return undefined;

  const zapRequest = parseZapRequest(descriptionJson);
  if (!zapRequest || zapRequest.kind !== ZAP_REQUEST_KIND || !hasValidSignature(zapRequest)) return undefined;
  const zapRequestRecipient = zapRequest.tags.find((tag) => tag[0] === 'p')?.[1];
  if (zapRequestRecipient !== expected.authorPubkey) return undefined;

  const invoice = decodeInvoiceOrUndefined(parsed.bolt11);
  if (!invoice || invoice.amountSats <= 0) return undefined;
  if (invoice.descriptionHash !== hex.encode(sha256(utf8.decode(descriptionJson)))) return undefined;

  return { ...parsed, amountSats: invoice.amountSats, amountMillisats: invoice.amountMillisats };
}

/**
 * Resolves the NIP-57 receipt signer for `authorPubkey`: the `nostrPubkey` advertised by the LNURL
 * server of the author's Lightning address (kind 0 `lud16`). Returns undefined when the author has no
 * Lightning address, the LNURL server is unreachable or it advertises no valid key. The caller then
 * counts no zaps, so an unreachable LNURL server never lets unverified receipts through.
 */
export async function resolveAuthorZapReceiptSigner(
  authorPubkey: string,
  events: NostrEvent[],
  fetchFn: typeof fetch = fetch
): Promise<string | undefined> {
  const latestProfile = events
    .filter((event) => event.kind === PROFILE_KIND && event.pubkey === authorPubkey)
    .reduce<NostrEvent | undefined>(
      (latest, event) => (!latest || event.created_at > latest.created_at ? event : latest),
      undefined
    );
  const lightningAddress = latestProfile ? parseProfileEvent(latestProfile).lud16 : undefined;
  if (!lightningAddress) return undefined;

  const boundedFetch = (input: RequestInfo | URL, init?: RequestInit) =>
    fetchFn(input, { ...init, signal: AbortSignal.timeout(LNURL_LOOKUP_TIMEOUT_MS) });

  try {
    const params = await fetchLnurlPayParams(lightningAddress, boundedFetch);
    const signer = params.nostrPubkey?.toLowerCase();
    return signer && HEX_PUBKEY_PATTERN.test(signer) ? signer : undefined;
  } catch {
    return undefined;
  }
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
