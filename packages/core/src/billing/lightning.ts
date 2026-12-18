/**
 * Bitcoin Lightning & LNURL-Pay Engine
 * Default platform payment destination: delirehberi@emre.xyz
 */

import { bech32, hex, utf8 } from '@scure/base';

export const DEFAULT_PLATFORM_LIGHTNING_ADDRESS = 'delirehberi@emre.xyz';

export interface DecodedBolt11Invoice {
  paymentRequest: string;
  /** Whole satoshis (millisatoshi amounts are floored). 0 for "any amount" invoices. */
  amountSats: number;
  amountMillisats: number;
  description?: string;
  /** 32-byte SHA-256 of the description as lowercase hex (BOLT-11 `h` field, used by NIP-57 zap invoices). */
  descriptionHash?: string;
  /** 32-byte payment hash as lowercase hex. */
  paymentHash: string;
  /** Seconds after `timestamp` at which the invoice expires (BOLT-11 default 3600). */
  expirySeconds: number;
  /** Unix creation timestamp encoded in the invoice. */
  timestamp: number;
}

export interface Lud21SettlementStatus {
  settled: boolean;
  preimage?: string;
}

export interface LnurlPayParams {
  callback: string;
  minSendableSats: number;
  maxSendableSats: number;
  metadata: string;
  commentAllowed?: number;
  tag: string;
  /** Server key that signs NIP-57 zap receipts for this address (present when `allowsNostr` is set). */
  nostrPubkey?: string;
}

export interface GeneratedInvoiceResult {
  paymentRequest: string; // BOLT-11 invoice string
  paymentHash: string;
  amountSats: number;
  recipientAddress: string;
  expiresAt: number;
  /** LUD-21 verify URL returned by the LNURL callback, when supported. */
  verifyUrl?: string;
}

/**
 * Resolves a Lightning Address (e.g. delirehberi@emre.xyz) into an LNURLp endpoint URL.
 */
export function resolveLightningAddressEndpoint(lightningAddress: string): string {
  const clean = lightningAddress.trim().toLowerCase();
  if (!clean.includes('@')) {
    throw new Error(`Invalid Lightning Address format: ${lightningAddress}`);
  }

  const [username, domain] = clean.split('@');
  if (!username || !domain) {
    throw new Error(`Invalid Lightning Address parts: ${lightningAddress}`);
  }

  return `https://${domain}/.well-known/lnurlp/${username}`;
}

/**
 * Fetches LNURL-Pay parameters for a given Lightning Address.
 */
export async function fetchLnurlPayParams(
  lightningAddress: string = DEFAULT_PLATFORM_LIGHTNING_ADDRESS,
  fetchFn: typeof fetch = fetch
): Promise<LnurlPayParams> {
  const endpoint = resolveLightningAddressEndpoint(lightningAddress);

  const response = await fetchFn(endpoint, {
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch LNURL params from ${endpoint} (HTTP ${response.status})`);
  }

  const data = (await response.json()) as {
    callback: string;
    minSendable: number;
    maxSendable: number;
    metadata: string;
    commentAllowed?: number;
    tag: string;
    nostrPubkey?: string;
    status?: string;
    reason?: string;
  };

  if (data.status === 'ERROR') {
    throw new Error(`LNURL error from ${lightningAddress}: ${data.reason || 'Unknown error'}`);
  }

  return {
    callback: data.callback,
    minSendableSats: Math.ceil((data.minSendable || 1000) / 1000),
    maxSendableSats: Math.floor((data.maxSendable || 100_000_000_000) / 1000),
    metadata: data.metadata || '',
    commentAllowed: data.commentAllowed,
    tag: data.tag || 'payRequest',
    nostrPubkey: typeof data.nostrPubkey === 'string' ? data.nostrPubkey : undefined,
  };
}

/**
 * Requests a BOLT-11 invoice from a Lightning Address for credit top-up.
 */
export async function createLightningInvoiceForCredits(
  amountSats: number,
  memo: string = 'Nostr Newsletter SaaS Credit Purchase',
  recipientAddress: string = DEFAULT_PLATFORM_LIGHTNING_ADDRESS,
  fetchFn: typeof fetch = fetch
): Promise<GeneratedInvoiceResult> {
  if (amountSats <= 0) {
    throw new Error('Invoice amount must be greater than 0 satoshis');
  }

  const params = await fetchLnurlPayParams(recipientAddress, fetchFn);
  const amountMillisats = amountSats * 1000;

  if (amountSats < params.minSendableSats) {
    throw new Error(`Amount ${amountSats} sats is below minimum ${params.minSendableSats} sats`);
  }
  if (amountSats > params.maxSendableSats) {
    throw new Error(`Amount ${amountSats} sats is above maximum ${params.maxSendableSats} sats`);
  }

  const callbackUrl = new URL(params.callback);
  callbackUrl.searchParams.set('amount', amountMillisats.toString());
  if (params.commentAllowed && params.commentAllowed > 0 && memo) {
    callbackUrl.searchParams.set('comment', memo.slice(0, params.commentAllowed));
  }

  const invoiceResponse = await fetchFn(callbackUrl.toString(), {
    headers: { Accept: 'application/json' },
  });

  if (!invoiceResponse.ok) {
    throw new Error(`Failed to request invoice from ${callbackUrl.toString()} (HTTP ${invoiceResponse.status})`);
  }

  const invoiceData = (await invoiceResponse.json()) as {
    pr: string;
    verify?: string;
    status?: string;
    reason?: string;
  };

  if (invoiceData.status === 'ERROR' || !invoiceData.pr) {
    throw new Error(`LNURL invoice generation failed: ${invoiceData.reason || 'No payment request returned'}`);
  }

  const bolt11 = invoiceData.pr;
  const decoded = decodeBolt11(bolt11);

  if (decoded.amountMillisats !== amountMillisats) {
    throw new Error(
      `LNURL invoice amount mismatch: requested ${amountMillisats} msat, invoice encodes ${decoded.amountMillisats} msat`
    );
  }

  return {
    paymentRequest: decoded.paymentRequest,
    paymentHash: decoded.paymentHash,
    amountSats,
    recipientAddress,
    expiresAt: decoded.timestamp + decoded.expirySeconds,
    verifyUrl: normalizeVerifyUrl(invoiceData.verify),
  };
}

const BOLT11_SIGNATURE_WORDS = 104; // 65-byte recoverable signature
const BOLT11_TIMESTAMP_WORDS = 7; // 35-bit timestamp
const BOLT11_DEFAULT_EXPIRY_SECONDS = 3600;
const BOLT11_TAG_PAYMENT_HASH = 1;
const BOLT11_TAG_EXPIRY = 6;
const BOLT11_TAG_DESCRIPTION = 13;
const BOLT11_TAG_DESCRIPTION_HASH = 23;

const MSATS_PER_BTC = 100_000_000_000n;

function wordsToNumber(words: number[]): number {
  return words.reduce((acc, word) => acc * 32 + word, 0);
}

/**
 * Converts the human-readable amount (e.g. "2500u") into millisatoshis.
 */
function parseBolt11AmountMillisats(amount: string, multiplier: string): bigint {
  if (!amount) {
    return 0n;
  }
  const value = BigInt(amount);
  switch (multiplier) {
    case 'm':
      return (value * MSATS_PER_BTC) / 1_000n;
    case 'u':
      return (value * MSATS_PER_BTC) / 1_000_000n;
    case 'n':
      return (value * MSATS_PER_BTC) / 1_000_000_000n;
    case 'p':
      if (value % 10n !== 0n) {
        throw new Error('Invalid BOLT-11 amount: pico-bitcoin amount is not a whole millisatoshi');
      }
      return value / 10n;
    default:
      return value * MSATS_PER_BTC;
  }
}

/**
 * Decodes a BOLT-11 payment request: amount, timestamp, payment hash, expiry and description.
 * The node signature is not verified; the invoice is trusted only as far as its LNURL source.
 */
export function decodeBolt11(bolt11: string): DecodedBolt11Invoice {
  const clean = bolt11.trim().toLowerCase().replace(/^lightning:/, '');

  let prefix: string;
  let words: number[];
  try {
    const decoded = bech32.decode(clean as `${string}1${string}`, false);
    prefix = decoded.prefix;
    words = Array.from(decoded.words);
  } catch (err) {
    throw new Error(`Invalid BOLT-11 invoice encoding: ${(err as Error).message}`);
  }

  const hrp = prefix.match(/^ln(bcrt|bc|tbs|tb|sb)(\d*)([munp]?)$/);
  if (!hrp) {
    throw new Error(`Invalid BOLT-11 human-readable part: ${prefix}`);
  }
  if (!hrp[2] && hrp[3]) {
    throw new Error('Invalid BOLT-11 amount: multiplier without amount');
  }
  const amountMillisats = parseBolt11AmountMillisats(hrp[2] || '', hrp[3] || '');

  if (words.length < BOLT11_TIMESTAMP_WORDS + BOLT11_SIGNATURE_WORDS) {
    throw new Error('Invalid BOLT-11 invoice: data section too short');
  }

  const timestamp = wordsToNumber(words.slice(0, BOLT11_TIMESTAMP_WORDS));
  const tagged = words.slice(BOLT11_TIMESTAMP_WORDS, words.length - BOLT11_SIGNATURE_WORDS);

  let paymentHash: string | undefined;
  let expirySeconds = BOLT11_DEFAULT_EXPIRY_SECONDS;
  let description: string | undefined;
  let descriptionHash: string | undefined;

  let i = 0;
  while (i < tagged.length) {
    if (i + 3 > tagged.length) {
      throw new Error('Invalid BOLT-11 invoice: truncated tagged field header');
    }
    const type = tagged[i]!;
    const length = tagged[i + 1]! * 32 + tagged[i + 2]!;
    const data = tagged.slice(i + 3, i + 3 + length);
    if (data.length !== length) {
      throw new Error('Invalid BOLT-11 invoice: truncated tagged field');
    }
    i += 3 + length;

    if (type === BOLT11_TAG_PAYMENT_HASH && length === 52 && paymentHash === undefined) {
      paymentHash = hex.encode(bech32.fromWords(data));
    } else if (type === BOLT11_TAG_EXPIRY) {
      expirySeconds = wordsToNumber(data);
    } else if (type === BOLT11_TAG_DESCRIPTION) {
      description = utf8.encode(bech32.fromWordsUnsafe(data) ?? new Uint8Array());
    } else if (type === BOLT11_TAG_DESCRIPTION_HASH && length === 52 && descriptionHash === undefined) {
      descriptionHash = hex.encode(bech32.fromWords(data));
    }
  }

  if (!paymentHash) {
    throw new Error('Invalid BOLT-11 invoice: missing payment hash');
  }

  return {
    paymentRequest: clean,
    amountSats: Number(amountMillisats / 1000n),
    amountMillisats: Number(amountMillisats),
    description,
    descriptionHash,
    paymentHash,
    expirySeconds,
    timestamp,
  };
}

/**
 * Returns true when sha256(preimage) equals the invoice payment hash (constant-time compare).
 */
export async function verifyPreimage(
  preimageHex: string | null | undefined,
  paymentHash: string | null | undefined
): Promise<boolean> {
  if (!preimageHex || !paymentHash) {
    return false;
  }
  const preimage = preimageHex.trim().toLowerCase();
  const expected = paymentHash.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(preimage) || !/^[0-9a-f]{64}$/.test(expected)) {
    return false;
  }

  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(hex.decode(preimage))));
  const actual = hex.encode(digest);
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}

function normalizeVerifyUrl(verify: string | undefined): string | undefined {
  if (!verify) {
    return undefined;
  }
  try {
    const url = new URL(verify);
    return url.protocol === 'https:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Queries a LUD-21 verify endpoint. The invoice counts as settled only when the endpoint
 * reports `settled: true` together with a preimage that hashes to the payment hash.
 */
export async function checkLud21Settlement(
  verifyUrl: string,
  paymentHash: string,
  fetchFn: typeof fetch = fetch
): Promise<Lud21SettlementStatus> {
  const url = normalizeVerifyUrl(verifyUrl);
  if (!url) {
    throw new Error('LUD-21 verify URL must be an https URL');
  }

  const response = await fetchFn(url, {
    headers: { Accept: 'application/json' },
    redirect: 'manual',
  });
  if (!response.ok) {
    throw new Error(`LUD-21 verify request failed (HTTP ${response.status})`);
  }

  const data = (await response.json()) as {
    status?: string;
    settled?: boolean;
    preimage?: string | null;
    reason?: string;
  };
  if (data.status === 'ERROR') {
    throw new Error(`LUD-21 verify error: ${data.reason || 'Unknown error'}`);
  }

  if (data.settled === true && data.preimage && (await verifyPreimage(data.preimage, paymentHash))) {
    return { settled: true, preimage: data.preimage.toLowerCase() };
  }
  return { settled: false };
}
