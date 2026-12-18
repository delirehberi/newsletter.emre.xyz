import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { lookupInvoiceViaNwc, payInvoiceViaNwc, NwcNoReplyError } from '@nostr-newsletter/core';
import worker from '../src/index';
import { encryptWithAppSecret } from '../src/middleware/encryption';
import { NWC_BUDGET_WINDOW_SECONDS } from '../src/billing/nwc-budget';
import { encodeTestBolt11, createPreimagePair } from '../../../packages/core/test/helpers/bolt11';
import { TEST_APP_SECRET, signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import { insertRow, balanceOf, rows } from './helpers/sqlite-d1';

vi.mock('@nostr-newsletter/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@nostr-newsletter/core')>();
  return { ...actual, payInvoiceViaNwc: vi.fn(), lookupInvoiceViaNwc: vi.fn() };
});

const mockedPayInvoice = vi.mocked(payInvoiceViaNwc);
const mockedLookupInvoice = vi.mocked(lookupInvoiceViaNwc);

/** 100 credits cost 10,000 sats (the smallest package). */
const TOPUP_SATS = 10_000;

type Harness = ReturnType<typeof createRouteHarness>;

async function seedNwcConfig(h: Harness, overrides: Record<string, unknown> = {}) {
  const encrypted = await encryptWithAppSecret('11'.repeat(32), TEST_APP_SECRET);
  insertRow(h.d1, 'nwc_configs', {
    id: 'nwc_1',
    user_id: h.userId,
    wallet_pubkey: '22'.repeat(32),
    relay_url: 'wss://relay.example.com',
    encrypted_secret: encrypted.encryptedPayload,
    iv: encrypted.iv,
    auth_tag: encrypted.authTag,
    max_budget_sats: 1_000_000,
    status: 'active',
    created_at: 1700000000,
    updated_at: 1700000000,
    ...overrides,
  });
}

function topup(h: Harness, body: unknown = { amountCredits: 100 }) {
  return worker.fetch(signedJsonRequest('/api/billing/nwc/topup', 'POST', h.secretKey, body), h.env, {} as any);
}

function budget(h: Harness) {
  return rows<{ budget_spent_sats: number; budget_window_start: number }>(
    h.d1,
    'SELECT budget_spent_sats, budget_window_start FROM nwc_configs'
  )[0]!;
}

describe('Security: NWC top-up charges the wallet before crediting', () => {
  /** Preimage for every invoice the stubbed LNURL server issued, keyed by BOLT-11 string. */
  let issued: Map<string, { preimage: string; paymentHash: string }>;

  beforeEach(() => {
    issued = new Map();
    mockedPayInvoice.mockReset();
    mockedLookupInvoice.mockReset();
    mockedPayInvoice.mockImplementation(async (_wallet, invoice) => ({ preimage: issued.get(invoice)!.preimage }));

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = input.toString();
        if (url.includes('/.well-known/lnurlp/')) {
          return new Response(
            JSON.stringify({
              callback: 'https://emre.xyz/lnurlp/callback',
              minSendable: 1000,
              maxSendable: 100_000_000_000,
              metadata: '[]',
              tag: 'payRequest',
            }),
            { status: 200 }
          );
        }
        const amountMsat = Number(new URL(url).searchParams.get('amount'));
        const pair = await createPreimagePair();
        const pr = encodeTestBolt11({ amount: `${amountMsat / 100}n`, paymentHash: pair.paymentHash, expirySeconds: 600 });
        issued.set(pr, pair);
        return new Response(JSON.stringify({ pr, status: 'OK' }), { status: 200 });
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('credits the account once the wallet returns the matching preimage', async () => {
    const h = createRouteHarness({ balanceCredits: 50 });
    await seedNwcConfig(h);

    const res = await topup(h);
    expect(res.status).toBe(200);

    const invoiceArg = mockedPayInvoice.mock.calls[0]![1];
    expect(invoiceArg.startsWith('lnbc')).toBe(true);
    const walletConfig = mockedPayInvoice.mock.calls[0]![0];
    expect(walletConfig.secret).toBe('11'.repeat(32));

    expect(balanceOf(h.d1, h.userId)).toBe(150);
    expect(rows(h.d1, 'SELECT status FROM lightning_invoices')).toEqual([{ status: 'paid' }]);
    expect(rows(h.d1, 'SELECT type, amount, balance_after FROM credit_transactions')).toEqual([
      { type: 'purchase', amount: 100, balance_after: 150 },
    ]);
    expect(budget(h).budget_spent_sats).toBe(TOPUP_SATS);
  });

  it('Security: a wallet error leaves the balance unchanged and returns the reserved budget', async () => {
    mockedPayInvoice.mockRejectedValue(new Error('NWC Wallet Error [INSUFFICIENT_BALANCE]: not enough funds'));
    const h = createRouteHarness({ balanceCredits: 50 });
    await seedNwcConfig(h);

    const res = await topup(h);

    expect(res.status).toBe(402);
    expect(mockedLookupInvoice).not.toHaveBeenCalled();
    expect(balanceOf(h.d1, h.userId)).toBe(50);
    expect(rows(h.d1, 'SELECT id FROM credit_transactions')).toHaveLength(0);
    expect(budget(h).budget_spent_sats).toBe(0);
  });

  it('Security: a preimage that does not match the invoice leaves the balance unchanged', async () => {
    mockedPayInvoice.mockResolvedValue({ preimage: '33'.repeat(32) });
    const h = createRouteHarness({ balanceCredits: 50 });
    await seedNwcConfig(h);

    const res = await topup(h);

    expect(res.status).toBe(402);
    expect(balanceOf(h.d1, h.userId)).toBe(50);
    expect(rows(h.d1, 'SELECT status FROM lightning_invoices')).toEqual([{ status: 'pending' }]);
  });

  it('Security: rejects non-integer, out-of-range and over-budget amounts before paying', async () => {
    const h = createRouteHarness({ balanceCredits: 50 });
    await seedNwcConfig(h, { max_budget_sats: 1000 });

    for (const amountCredits of [1_000_000, 2.5, -10, '100', 100]) {
      const res = await topup(h, { amountCredits });
      expect(res.status).toBe(400);
    }
    expect(mockedPayInvoice).not.toHaveBeenCalled();
    expect(rows(h.d1, 'SELECT id FROM lightning_invoices')).toHaveLength(0);
    expect(budget(h).budget_spent_sats).toBe(0);
  });

  it('Security: a payment whose reply timed out is credited when lookup_invoice proves settlement', async () => {
    mockedPayInvoice.mockRejectedValue(new NwcNoReplyError('NWC wallet did not respond within 30000ms'));
    mockedLookupInvoice.mockImplementation(async (_wallet, paymentHash) => {
      const pair = [...issued.values()].find((p) => p.paymentHash === paymentHash)!;
      return { settled: true, preimage: pair.preimage };
    });
    const h = createRouteHarness({ balanceCredits: 50 });
    await seedNwcConfig(h);

    const res = await topup(h);

    expect(res.status).toBe(200);
    expect(((await res.json()) as any).data).toMatchObject({ creditsAwarded: 100, newBalance: 150 });
    const [invoice] = rows<{ payment_hash: string; status: string }>(h.d1, 'SELECT payment_hash, status FROM lightning_invoices');
    expect(mockedLookupInvoice.mock.calls[0]![1]).toBe(invoice!.payment_hash);
    expect(invoice!.status).toBe('paid');
    expect(balanceOf(h.d1, h.userId)).toBe(150);
  });

  it('Security: without settlement proof a timed-out payment stays pending, uncredited and counted against the budget', async () => {
    mockedPayInvoice.mockRejectedValue(new NwcNoReplyError('NWC relay connection closed before the wallet responded'));
    const lookups = [
      () => mockedLookupInvoice.mockResolvedValue({ settled: false }),
      () => mockedLookupInvoice.mockResolvedValue({ settled: true, preimage: '44'.repeat(32) }),
      () => mockedLookupInvoice.mockRejectedValue(new Error('NWC Wallet Error [NOT_FOUND]: unknown invoice')),
    ];

    for (const stubLookup of lookups) {
      stubLookup();
      const h = createRouteHarness({ balanceCredits: 50 });
      await seedNwcConfig(h);

      const res = await topup(h);

      expect(res.status).toBe(202);
      expect(((await res.json()) as any).data).toMatchObject({ status: 'pending' });
      expect(rows(h.d1, 'SELECT status FROM lightning_invoices')).toEqual([{ status: 'pending' }]);
      expect(balanceOf(h.d1, h.userId)).toBe(50);
      expect(budget(h).budget_spent_sats).toBe(TOPUP_SATS);
    }
  });

  it('Security: caps cumulative spending per window across parallel and repeated top-ups', async () => {
    const h = createRouteHarness({ balanceCredits: 0 });
    await seedNwcConfig(h, { max_budget_sats: 2 * TOPUP_SATS + 5_000 });

    const parallel = await Promise.all([topup(h), topup(h), topup(h)]);
    const repeat = await topup(h);

    expect(parallel.map((r) => r.status).sort()).toEqual([200, 200, 400]);
    expect(repeat.status).toBe(400);
    expect(mockedPayInvoice).toHaveBeenCalledTimes(2);
    expect(balanceOf(h.d1, h.userId)).toBe(200);
    expect(budget(h).budget_spent_sats).toBe(2 * TOPUP_SATS);
  });

  it('opens a new budget window once the previous one has expired', async () => {
    const now = Math.floor(Date.now() / 1000);
    const h = createRouteHarness({ balanceCredits: 0 });
    await seedNwcConfig(h, {
      max_budget_sats: TOPUP_SATS,
      budget_spent_sats: TOPUP_SATS,
      budget_window_start: now - NWC_BUDGET_WINDOW_SECONDS - 1,
    });

    const res = await topup(h);

    expect(res.status).toBe(200);
    expect(budget(h).budget_spent_sats).toBe(TOPUP_SATS);
    expect(budget(h).budget_window_start).toBeGreaterThanOrEqual(now);
  });

  it('SSRF Security: /api/billing/nwc/connect rejects private, loopback, and non-wss relay URLs', async () => {
    const h = createRouteHarness();
    const walletPubkey = '22'.repeat(32);
    const secret = '11'.repeat(32);

    for (const badRelay of [
      'ws://relay.example.com',
      'wss://127.0.0.1:7777',
      'wss://localhost:4848',
      'wss://169.254.169.254',
      'wss://10.0.0.1',
      'wss://192.168.0.10',
      'wss://[::1]:7777',
      'wss://relay.internal',
    ]) {
      const connectionUri = `nostr+walletconnect://${walletPubkey}?relay=${encodeURIComponent(badRelay)}&secret=${secret}`;
      const res = await worker.fetch(
        signedJsonRequest('/api/billing/nwc/connect', 'POST', h.secretKey, { connectionUri }),
        h.env,
        {} as any
      );
      expect(res.status).toBe(400);
    }

    expect(rows(h.d1, 'SELECT id FROM nwc_configs')).toHaveLength(0);
  });

  it('SSRF Security: /api/billing/nwc/topup refuses stored private or non-wss relay URLs before connecting', async () => {
    const h = createRouteHarness({ balanceCredits: 50 });
    await seedNwcConfig(h, { id: 'nwc_ssrf', relay_url: 'wss://127.0.0.1:7777' });

    const res = await topup(h);

    expect(res.status).toBe(400);
    expect(mockedPayInvoice).not.toHaveBeenCalled();
    expect(rows(h.d1, 'SELECT id FROM lightning_invoices')).toHaveLength(0);
    expect(balanceOf(h.d1, h.userId)).toBe(50);
  });
});
