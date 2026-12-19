import { sha256 } from '@noble/hashes/sha2.js';
import { bech32, utf8 } from '@scure/base';

const BOLT11_TIMESTAMP_WORDS = 7;
const BOLT11_SIGNATURE_WORDS = 104;
const BOLT11_PAYMENT_HASH_TAG = 1;
const BOLT11_DESCRIPTION_HASH_TAG = 23;

function taggedField(tag: number, data: Uint8Array): number[] {
  const words = Array.from(bech32.toWords(data));
  return [tag, Math.floor(words.length / 32), words.length % 32, ...words];
}

/** Builds a fixture invoice. The receipt signer attests to settlement in these tests. */
export function buildZapInvoice(amountPrefix: string, description: string): string {
  const paymentHash = sha256(utf8.decode('payment-preimage-for-tests'));
  const descriptionHash = sha256(utf8.decode(description));
  return bech32.encode(`lnbc${amountPrefix}`, [
    ...new Array<number>(BOLT11_TIMESTAMP_WORDS).fill(0),
    ...taggedField(BOLT11_PAYMENT_HASH_TAG, paymentHash),
    ...taggedField(BOLT11_DESCRIPTION_HASH_TAG, descriptionHash),
    ...new Array<number>(BOLT11_SIGNATURE_WORDS).fill(0),
  ], false);
}
