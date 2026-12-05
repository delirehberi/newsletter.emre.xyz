import { bech32, hex, utf8 } from '@scure/base';

function numberToWords(value: number, length: number): number[] {
  const words: number[] = new Array(length).fill(0);
  let remaining = value;
  for (let i = length - 1; i >= 0; i--) {
    words[i] = remaining % 32;
    remaining = Math.floor(remaining / 32);
  }
  return words;
}

function minimalNumberWords(value: number): number[] {
  const words: number[] = [];
  let remaining = value;
  do {
    words.unshift(remaining % 32);
    remaining = Math.floor(remaining / 32);
  } while (remaining > 0);
  return words;
}

function taggedField(type: number, data: number[]): number[] {
  return [type, Math.floor(data.length / 32), data.length % 32, ...data];
}

/**
 * Encodes a structurally valid BOLT-11 invoice for tests (zeroed node signature).
 */
export function encodeTestBolt11(options: {
  amount?: string; // human-readable amount, e.g. "100u"
  paymentHash: string;
  timestamp?: number;
  expirySeconds?: number;
  description?: string;
}): string {
  const words: number[] = [...numberToWords(options.timestamp ?? Math.floor(Date.now() / 1000), 7)];
  words.push(...taggedField(1, bech32.toWords(hex.decode(options.paymentHash))));
  if (options.description !== undefined) {
    words.push(...taggedField(13, bech32.toWords(utf8.decode(options.description))));
  }
  if (options.expirySeconds !== undefined) {
    words.push(...taggedField(6, minimalNumberWords(options.expirySeconds)));
  }
  words.push(...new Array(104).fill(0));
  return bech32.encode(`lnbc${options.amount ?? ''}`, words, false);
}

/**
 * Returns a random 32-byte preimage and its sha256 payment hash (both lowercase hex).
 */
export async function createPreimagePair(): Promise<{ preimage: string; paymentHash: string }> {
  const preimageBytes = crypto.getRandomValues(new Uint8Array(32));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', preimageBytes));
  return { preimage: hex.encode(preimageBytes), paymentHash: hex.encode(digest) };
}
