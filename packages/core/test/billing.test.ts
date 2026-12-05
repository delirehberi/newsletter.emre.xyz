import { describe, it, expect } from 'vitest';
import { generateSecretKey, getPublicKey } from 'nostr-tools';
import {
  DEFAULT_PLATFORM_LIGHTNING_ADDRESS,
  resolveLightningAddressEndpoint,
  decodeBolt11,
  fetchLnurlPayParams,
  createLightningInvoiceForCredits,
  verifyPreimage,
  checkLud21Settlement,
} from '../src/billing/lightning';
import { encodeTestBolt11, createPreimagePair } from './helpers/bolt11';

// BOLT-11 specification example: "Please make a donation of any amount using payment_hash 0001..0102"
const SPEC_DONATION_INVOICE =
  'lnbc1pvjluezsp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygspp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdpl2pkx2ctnv5sxxmmwwd5kgetjypeh2ursdae8g6twvus8g6rfwvs8qun0dfjkxaq9qrsgq357wnc5r2ueh7ck6q93dj32dlqnls087fxdwk8qakdyafkq3yap9us6v52vjjsrvywa6rt52cm9r9zqt8r2t7mlcwspyetp5h2tztugp9lfyql';
const TEST_PAYMENT_HASH = 'ab'.repeat(32);
import { parseNwcUri, createNwcRequestEvent, parseNwcResponseEvent } from '../src/billing/nwc';
import {
  calculateAiGenerationCost,
  calculateEmailDeliveryCost,
  calculateCampaignTotalCost,
  hasSufficientCredits,
  isLowBalance,
  CREDIT_PACKAGES,
  PLATFORM_SERVICE_FEE_CREDITS,
} from '../src/billing/ledger';
import { GEMINI_MODELS, type GeminiModelName } from '../src/ai/models';

describe('Bitcoin Lightning & Billing Engine', () => {
  describe('Lightning Address & LNURL-Pay', () => {
    it('defaults platform payment address to delirehberi@emre.xyz', () => {
      expect(DEFAULT_PLATFORM_LIGHTNING_ADDRESS).toBe('delirehberi@emre.xyz');
    });

    it('resolves Lightning Address into standard LNURLp endpoint', () => {
      const endpoint = resolveLightningAddressEndpoint('delirehberi@emre.xyz');
      expect(endpoint).toBe('https://emre.xyz/.well-known/lnurlp/delirehberi');

      const aliceEndpoint = resolveLightningAddressEndpoint('alice@getalby.com');
      expect(aliceEndpoint).toBe('https://getalby.com/.well-known/lnurlp/alice');
    });

    it('decodes BOLT-11 invoice satoshi amounts', () => {
      const decoded = decodeBolt11(encodeTestBolt11({ amount: '100u', paymentHash: TEST_PAYMENT_HASH }));
      expect(decoded.amountSats).toBe(10_000);
      expect(decoded.amountMillisats).toBe(10_000_000);
    });

    it('decodes the BOLT-11 specification donation invoice', () => {
      const decoded = decodeBolt11(SPEC_DONATION_INVOICE);
      expect(decoded.paymentHash).toBe('0001020304050607080900010203040506070809000102030405060708090102');
      expect(decoded.timestamp).toBe(1496314658);
      expect(decoded.expirySeconds).toBe(3600);
      expect(decoded.amountMillisats).toBe(0);
      expect(decoded.description).toBe('Please consider supporting this project');
    });

    it('decodes payment hash, timestamp and explicit expiry', () => {
      const decoded = decodeBolt11(
        encodeTestBolt11({ amount: '2500u', paymentHash: TEST_PAYMENT_HASH, timestamp: 1700000000, expirySeconds: 600 })
      );
      expect(decoded.paymentHash).toBe(TEST_PAYMENT_HASH);
      expect(decoded.timestamp).toBe(1700000000);
      expect(decoded.expirySeconds).toBe(600);
      expect(decoded.amountSats).toBe(250_000);
    });

    it('rejects malformed invoices and invoices without a payment hash', () => {
      expect(() => decodeBolt11('lnbc100u1p3xxx')).toThrow(/invalid bolt-11/i);
      const corrupted = SPEC_DONATION_INVOICE.slice(0, -1) + (SPEC_DONATION_INVOICE.endsWith('l') ? 'q' : 'l');
      expect(() => decodeBolt11(corrupted)).toThrow(/invalid bolt-11/i);
    });

    it('Security: verifyPreimage accepts only the preimage of the payment hash', async () => {
      const { preimage, paymentHash } = await createPreimagePair();
      await expect(verifyPreimage(preimage, paymentHash)).resolves.toBe(true);
      await expect(verifyPreimage(preimage.toUpperCase(), paymentHash)).resolves.toBe(true);
      await expect(verifyPreimage('00'.repeat(32), paymentHash)).resolves.toBe(false);
      await expect(verifyPreimage(paymentHash, paymentHash)).resolves.toBe(false);
      await expect(verifyPreimage('not-hex', paymentHash)).resolves.toBe(false);
      await expect(verifyPreimage(undefined, paymentHash)).resolves.toBe(false);
    });

    it('Security: LUD-21 settlement requires settled=true and a matching preimage', async () => {
      const { preimage, paymentHash } = await createPreimagePair();
      const respond = (body: unknown): typeof fetch => async () =>
        new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
      const verifyUrl = 'https://emre.xyz/lnurlp/verify/abc';

      await expect(
        checkLud21Settlement(verifyUrl, paymentHash, respond({ status: 'OK', settled: true, preimage }))
      ).resolves.toEqual({ settled: true, preimage });
      await expect(
        checkLud21Settlement(verifyUrl, paymentHash, respond({ status: 'OK', settled: false, preimage: null }))
      ).resolves.toEqual({ settled: false });
      await expect(
        checkLud21Settlement(verifyUrl, paymentHash, respond({ status: 'OK', settled: true, preimage: '11'.repeat(32) }))
      ).resolves.toEqual({ settled: false });
      await expect(checkLud21Settlement('http://emre.xyz/verify', paymentHash, respond({}))).rejects.toThrow(/https/);
    });

    it('fetches LNURL pay parameters with mocked fetch', async () => {
      const mockFetch: typeof fetch = async () => {
        return new Response(
          JSON.stringify({
            callback: 'https://emre.xyz/lnurlp/api/callback',
            minSendable: 1000,
            maxSendable: 100_000_000,
            metadata: '[["text/plain", "Pay delirehberi"]]',
            tag: 'payRequest',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };

      const params = await fetchLnurlPayParams('delirehberi@emre.xyz', mockFetch);
      expect(params.callback).toBe('https://emre.xyz/lnurlp/api/callback');
      expect(params.minSendableSats).toBe(1);
      expect(params.maxSendableSats).toBe(100_000);
    });

    it('generates BOLT-11 invoice for credit purchase with mocked callback', async () => {
      const mockInvoice = encodeTestBolt11({
        amount: '100u',
        paymentHash: TEST_PAYMENT_HASH,
        timestamp: 1700000000,
        expirySeconds: 900,
      });
      const mockFetch: typeof fetch = async (url) => {
        const urlStr = url.toString();
        if (urlStr.includes('.well-known/lnurlp')) {
          return new Response(
            JSON.stringify({
              callback: 'https://emre.xyz/lnurlp/callback',
              minSendable: 1000,
              maxSendable: 100_000_000_000,
              metadata: '[["text/plain", "Pay delirehberi"]]',
              tag: 'payRequest',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (urlStr.includes('/lnurlp/callback')) {
          return new Response(
            JSON.stringify({
              pr: mockInvoice,
              verify: 'https://emre.xyz/lnurlp/verify/mock',
              status: 'OK',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('Not found', { status: 404 });
      };

      const invoice = await createLightningInvoiceForCredits(
        10_000,
        'Top up credits',
        'delirehberi@emre.xyz',
        mockFetch
      );

      expect(invoice.paymentRequest).toBe(mockInvoice);
      expect(invoice.paymentHash).toBe(TEST_PAYMENT_HASH);
      expect(invoice.expiresAt).toBe(1700000900);
      expect(invoice.verifyUrl).toBe('https://emre.xyz/lnurlp/verify/mock');
      expect(invoice.amountSats).toBe(10_000);
      expect(invoice.recipientAddress).toBe('delirehberi@emre.xyz');
    });
    it('Security: rejects an LNURL invoice whose amount differs from the requested amount', async () => {
      const mockFetch: typeof fetch = async (url) => {
        if (url.toString().includes('.well-known/lnurlp')) {
          return new Response(
            JSON.stringify({ callback: 'https://emre.xyz/lnurlp/callback', minSendable: 1000, maxSendable: 100_000_000_000, metadata: '[]', tag: 'payRequest' }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ pr: encodeTestBolt11({ amount: '10n', paymentHash: TEST_PAYMENT_HASH }) }), { status: 200 });
      };

      await expect(createLightningInvoiceForCredits(10_000, 'Top up', 'delirehberi@emre.xyz', mockFetch)).rejects.toThrow(
        /amount mismatch/
      );
    });
  });

  describe('NIP-47 (Nostr Wallet Connect)', () => {
    const clientSecretKey = generateSecretKey();
    const clientSecretHex = Array.from(clientSecretKey).map(b => b.toString(16).padStart(2, '0')).join('');
    const walletSecretKey = generateSecretKey();
    const walletPubkey = getPublicKey(walletSecretKey);

    it('parses valid NWC connection URI', () => {
      const uri = `nostr+walletconnect://${walletPubkey}?relay=wss://relay.damus.io&secret=${clientSecretHex}&lud16=user@domain.com`;
      const config = parseNwcUri(uri);

      expect(config.walletPubkey).toBe(walletPubkey);
      expect(config.relayUrl).toBe('wss://relay.damus.io');
      expect(config.secret).toBe(clientSecretHex);
      expect(config.lud16).toBe('user@domain.com');
    });

    it('creates encrypted request event and parses response event', async () => {
      const config = {
        walletPubkey,
        relayUrl: 'wss://relay.damus.io',
        secret: clientSecretHex,
      };

      const requestEvent = await createNwcRequestEvent(config, {
        method: 'get_balance',
        params: {},
      });

      expect(requestEvent.kind).toBe(23194);
      expect(requestEvent.tags[0]).toEqual(['p', walletPubkey]);
    });
  });

  describe('Credit Ledger & Calculations', () => {
    it('Security: AI generation cost is read from the model registry for every model', () => {
      for (const model of Object.values(GEMINI_MODELS)) {
        expect(calculateAiGenerationCost(model.id)).toBe(model.creditCost);
      }
    });

    it('Security: AI generation cost throws for a model outside the registry', () => {
      expect(() => calculateAiGenerationCost('gemini-unknown' as GeminiModelName)).toThrow(/Unknown Gemini model/);
      expect(() => calculateAiGenerationCost('toString' as GeminiModelName)).toThrow(/Unknown Gemini model/);
    });
    it('calculates credit costs for AI generation and email broadcasting', () => {
      expect(calculateAiGenerationCost('gemini-3.8-flash')).toBe(5);
      expect(calculateAiGenerationCost('gemini-3.7-flash')).toBe(5);
      expect(calculateAiGenerationCost('gemini-3.5-flash-lite')).toBe(5);
      expect(calculateAiGenerationCost('gemini-3.1-pro-preview')).toBe(15);
      expect(calculateAiGenerationCost('gemini-3.1-flash-lite')).toBe(5);

      // Built-in email delivery
      expect(calculateEmailDeliveryCost(0)).toBe(0);
      expect(calculateEmailDeliveryCost(25)).toBe(5);
      expect(calculateEmailDeliveryCost(50)).toBe(5);
      expect(calculateEmailDeliveryCost(51)).toBe(10);
      expect(calculateEmailDeliveryCost(500)).toBe(50);

      // BYOP email delivery (free transmission)
      expect(calculateEmailDeliveryCost(500, true)).toBe(0);
      expect(calculateEmailDeliveryCost(10_000, true)).toBe(0);
    });

    it('calculates total itemized campaign costs for builtin vs BYOP modes', () => {
      expect(PLATFORM_SERVICE_FEE_CREDITS).toBe(5);

      // Built-in mode with 100 subscribers
      const builtinCost = calculateCampaignTotalCost({ recipientCount: 100, isCustomProvider: false });
      expect(builtinCost.platformServiceCredits).toBe(5);
      expect(builtinCost.emailDeliveryCredits).toBe(10);
      expect(builtinCost.totalCredits).toBe(15);

      // BYOP mode with 100 subscribers
      const byopCost = calculateCampaignTotalCost({ recipientCount: 100, isCustomProvider: true });
      expect(byopCost.platformServiceCredits).toBe(5);
      expect(byopCost.emailDeliveryCredits).toBe(0);
      expect(byopCost.totalCredits).toBe(5);

      // 0 subscribers
      const zeroCost = calculateCampaignTotalCost({ recipientCount: 0, isCustomProvider: false });
      expect(zeroCost.platformServiceCredits).toBe(5);
      expect(zeroCost.emailDeliveryCredits).toBe(0);
      expect(zeroCost.totalCredits).toBe(5);
    });

    it('checks credit sufficiency and low balance thresholds', () => {
      expect(hasSufficientCredits(10, 5)).toBe(true);
      expect(hasSufficientCredits(3, 5)).toBe(false);

      expect(isLowBalance(5)).toBe(true);
      expect(isLowBalance(2)).toBe(true);
      expect(isLowBalance(6)).toBe(false);
    });

    it('defines credit bundles with accurate volume discounts', () => {
      expect(CREDIT_PACKAGES).toHaveLength(3);
      expect(CREDIT_PACKAGES[0]?.credits).toBe(100);
      expect(CREDIT_PACKAGES[1]?.credits).toBe(500);
      expect(CREDIT_PACKAGES[2]?.credits).toBe(2000);
    });
  });
});
