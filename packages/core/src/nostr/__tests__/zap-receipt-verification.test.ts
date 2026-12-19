import { describe, expect, it } from 'vitest';
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from 'nostr-tools';
import { buildZapInvoice } from './helpers/zap-invoice';
import { verifySubscriptionZap } from '../../billing/subscriptions';
import { processNostrAuthorEvents } from '../ingestion';
import { resolveAuthorZapReceiptSigner, verifyZapReceipt } from '../parsers/zaps';

const CREATED_AT = 1_760_000_000;
const INVOICE_AMOUNT_PREFIX = '10u';
const INVOICE_AMOUNT_SATS = 1_000;
const ATTACKER_AMOUNT_TAG_MSATS = '999999999000';

const authorKey = generateSecretKey();
const authorPubkey = getPublicKey(authorKey);
const senderKey = generateSecretKey();
const senderPubkey = getPublicKey(senderKey);
const lnurlSignerKey = generateSecretKey();
const lnurlSignerPubkey = getPublicKey(lnurlSignerKey);
const attackerKey = generateSecretKey();

interface ReceiptOptions {
  signerKey?: Uint8Array;
  recipient?: string;
  zapRequest?: NostrEvent;
  /** Description the invoice commits to; defaults to the zap request JSON actually embedded. */
  invoiceDescriptionJson?: string;
  amountPrefix?: string;
}

function buildZapReceipt(options: ReceiptOptions = {}): NostrEvent {
  const zapRequest =
    options.zapRequest ??
    finalizeEvent(
      {
        kind: 9734,
        created_at: CREATED_AT,
        content: 'Great work',
        tags: [
          ['p', authorPubkey],
          ['amount', ATTACKER_AMOUNT_TAG_MSATS],
        ],
      },
      senderKey
    );
  const descriptionJson = JSON.stringify(zapRequest);
  const invoice = buildZapInvoice(
    options.amountPrefix ?? INVOICE_AMOUNT_PREFIX,
    options.invoiceDescriptionJson ?? descriptionJson
  );
  return finalizeEvent(
    {
      kind: 9735,
      created_at: CREATED_AT,
      content: '',
      tags: [
        ['p', options.recipient ?? authorPubkey],
        ['bolt11', invoice],
        ['description', descriptionJson],
      ],
    },
    options.signerKey ?? lnurlSignerKey
  );
}

const expectation = { authorPubkey, receiptSignerPubkey: lnurlSignerPubkey };

describe('Security: paid tier proof', () => {
  const term = 86_400;
  const proof = {
    ...expectation,
    subscriberPubkey: senderPubkey,
    tier: { priceSats: INVOICE_AMOUNT_SATS, durationDays: 1 },
    now: CREATED_AT,
  };

  it('grants one term from verified settlement at the exact tier price', () => {
    const receipt = buildZapReceipt();
    expect(verifySubscriptionZap(receipt, proof)).toEqual({
      ok: true, receiptId: receipt.id, paymentHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      paidAt: CREATED_AT, amountSats: INVOICE_AMOUNT_SATS, expiresAt: CREATED_AT + term,
    });
  });

  it.each([
    ['another subscriber', { subscriberPubkey: authorPubkey }],
    ['under the tier price', { tier: { priceSats: INVOICE_AMOUNT_SATS + 1, durationDays: 1 } }],
    ['already expired', { now: CREATED_AT + term }],
    ['dated in the future', { now: CREATED_AT - 1 }],
  ])('rejects a valid zap when it is %s', (_label, overrides) => {
    expect(verifySubscriptionZap(buildZapReceipt(), { ...proof, ...overrides })).toMatchObject({ ok: false });
  });

  it('rejects malformed nested tag data without throwing', () => {
    const malformed = { ...buildZapReceipt(), tags: [null] };
    expect(verifySubscriptionZap(malformed, proof)).toMatchObject({ ok: false });
  });
});

describe('Security: zap receipt verification', () => {
  it('accepts a receipt signed by the LNURL signer and takes the amount from the invoice', () => {
    const zap = verifyZapReceipt(buildZapReceipt(), expectation);

    expect(zap).toMatchObject({
      recipientPubkey: authorPubkey,
      senderPubkey,
      comment: 'Great work',
      amountSats: INVOICE_AMOUNT_SATS,
      amountMillisats: INVOICE_AMOUNT_SATS * 1000,
    });
  });

  it('rejects a receipt signed by a key other than the LNURL nostrPubkey', () => {
    const forged = buildZapReceipt({ signerKey: attackerKey });

    expect(verifyZapReceipt(forged, expectation)).toBeUndefined();
  });

  it('rejects every receipt when the author has no resolvable LNURL signer', () => {
    expect(verifyZapReceipt(buildZapReceipt(), { authorPubkey, receiptSignerPubkey: undefined })).toBeUndefined();
  });

  it('rejects a receipt whose content was altered after signing', () => {
    const tampered = { ...buildZapReceipt(), content: 'tampered' };

    expect(verifyZapReceipt(tampered, expectation)).toBeUndefined();
  });

  it('rejects a receipt addressed to a different recipient', () => {
    const otherRecipient = getPublicKey(generateSecretKey());
    const misaddressed = buildZapReceipt({ recipient: otherRecipient });

    expect(verifyZapReceipt(misaddressed, expectation)).toBeUndefined();
  });

  it('rejects a zap request whose signature does not match its content', () => {
    const genuine = finalizeEvent(
      { kind: 9734, created_at: CREATED_AT, content: 'hi', tags: [['p', authorPubkey]] },
      senderKey
    );
    const forgedRequest = { ...genuine, content: 'You are the best' };
    const receipt = buildZapReceipt({ zapRequest: forgedRequest as NostrEvent });

    expect(verifyZapReceipt(receipt, expectation)).toBeUndefined();
  });

  it('rejects a zap request that tags another author', () => {
    const otherAuthor = getPublicKey(generateSecretKey());
    const request = finalizeEvent(
      { kind: 9734, created_at: CREATED_AT, content: 'hi', tags: [['p', otherAuthor]] },
      senderKey
    );

    expect(verifyZapReceipt(buildZapReceipt({ zapRequest: request }), expectation)).toBeUndefined();
  });

  it('rejects an event that is not a zap request', () => {
    const noteAsRequest = finalizeEvent(
      { kind: 1, created_at: CREATED_AT, content: 'hi', tags: [['p', authorPubkey]] },
      senderKey
    );

    expect(verifyZapReceipt(buildZapReceipt({ zapRequest: noteAsRequest }), expectation)).toBeUndefined();
  });

  it('rejects an invoice whose description hash does not commit to the embedded zap request', () => {
    const otherDescription = JSON.stringify({ kind: 9734, content: 'swapped' });
    const mismatched = buildZapReceipt({ invoiceDescriptionJson: otherDescription });

    expect(verifyZapReceipt(mismatched, expectation)).toBeUndefined();
  });

  it('rejects a zero-amount invoice so an unpaid receipt cannot inflate totals', () => {
    expect(verifyZapReceipt(buildZapReceipt({ amountPrefix: '' }), expectation)).toBeUndefined();
  });

  it('ignores the amount tag claimed inside the zap request', () => {
    const zap = verifyZapReceipt(buildZapReceipt(), expectation);

    expect(zap?.amountSats).not.toBe(Number(ATTACKER_AMOUNT_TAG_MSATS) / 1000);
    expect(zap?.amountSats).toBe(INVOICE_AMOUNT_SATS);
  });

  it('excludes forged receipts from the author supporters during ingestion', () => {
    const genuine = buildZapReceipt();
    const forged = buildZapReceipt({ signerKey: attackerKey, zapRequest: undefined });

    const activity = processNostrAuthorEvents(authorPubkey, [genuine, forged], {
      zapReceiptSignerPubkey: lnurlSignerPubkey,
    });

    expect(activity.topSupporters).toEqual([
      expect.objectContaining({ pubkey: senderPubkey, totalSats: INVOICE_AMOUNT_SATS, zapCount: 1 }),
    ]);
    expect(activity.stats.totalZapsReceived).toBe(1);
  });

  it('counts no zaps during ingestion when the LNURL signer is unknown', () => {
    const activity = processNostrAuthorEvents(authorPubkey, [buildZapReceipt()]);

    expect(activity.topSupporters).toEqual([]);
    expect(activity.stats.totalZapsReceived).toBe(0);
  });
});

function lnurlFetch(body: unknown): typeof fetch {
  return (async () =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })) as unknown as typeof fetch;
}

function authorProfile(lightningAddress: string): NostrEvent {
  return finalizeEvent(
    { kind: 0, created_at: CREATED_AT, content: JSON.stringify({ lud16: lightningAddress }), tags: [] },
    authorKey
  );
}

const LNURL_PAY_RESPONSE = {
  callback: 'https://example.com/lnurlp/callback',
  minSendable: 1000,
  maxSendable: 100_000_000_000,
  metadata: '[]',
  tag: 'payRequest',
  allowsNostr: true,
};

describe('Security: zap receipt signer resolution', () => {
  it('resolves the LNURL nostrPubkey of the author lightning address', async () => {
    const signer = await resolveAuthorZapReceiptSigner(
      authorPubkey,
      [authorProfile('author@example.com')],
      lnurlFetch({ ...LNURL_PAY_RESPONSE, nostrPubkey: lnurlSignerPubkey.toUpperCase() })
    );

    expect(signer).toBe(lnurlSignerPubkey);
  });

  it('returns no signer when the LNURL server advertises a malformed key', async () => {
    const signer = await resolveAuthorZapReceiptSigner(
      authorPubkey,
      [authorProfile('author@example.com')],
      lnurlFetch({ ...LNURL_PAY_RESPONSE, nostrPubkey: 'not-a-pubkey' })
    );

    expect(signer).toBeUndefined();
  });

  it('returns no signer when the LNURL server is unreachable', async () => {
    const unreachable = (async () => {
      throw new TypeError('network down');
    }) as unknown as typeof fetch;

    const signer = await resolveAuthorZapReceiptSigner(
      authorPubkey,
      [authorProfile('author@example.com')],
      unreachable
    );

    expect(signer).toBeUndefined();
  });

  it('returns no signer when the author has no lightning address', async () => {
    const signer = await resolveAuthorZapReceiptSigner(authorPubkey, [], lnurlFetch(LNURL_PAY_RESPONSE));

    expect(signer).toBeUndefined();
  });
});
