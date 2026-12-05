import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { creditLedger, creditTransactions, lightningInvoices } from '@nostr-newsletter/db';
import { payInvoiceViaNwc } from '@nostr-newsletter/core';
import worker from '../src/index';
import { encryptWithAppSecret } from '../src/middleware/encryption';
import { encodeTestBolt11, createPreimagePair } from '../../../packages/core/test/helpers/bolt11';
import {
  TEST_APP_SECRET,
  createMockDb,
  createTestEnv,
  createTestIdentity,
  signedJsonRequest,
} from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import { insertRow, balanceOf, rows } from './helpers/sqlite-d1';

vi.mock('@nostr-newsletter/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@nostr-newsletter/core')>();
  return { ...actual, payInvoiceViaNwc: vi.fn() };
});

const mockedPayInvoice = vi.mocked(payInvoiceViaNwc);

function pendingInvoice(paymentHash: string, overrides: Record<string, unknown> = {}) {
  return {
    id: 'inv_1',
    userId: 'user_owner',
    paymentRequest: 'lnbc...',
    paymentHash,
    amountSats: 160_000,
    creditsAwarded: 2000,
    status: 'pending',
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    paidAt: null,
    nwcPreimage: null,
    verifyUrl: null,
    createdAt: Math.floor(Date.now() / 1000),
    ...overrides,
  };
}

function ledgerWrites(writes: ReturnType<typeof createMockDb>['writes']) {
  return {
    ledgerUpdates: writes.updates.filter((w) => w.table === creditLedger),
    ledgerInserts: writes.inserts.filter((w) => w.table === creditLedger),
    transactions: writes.inserts.filter((w) => w.table === creditTransactions),
    invoicePaid: writes.updates.filter((w) => w.table === lightningInvoices && (w.set as any)?.status === 'paid'),
  };
}

function seedInvoice(h: ReturnType<typeof createRouteHarness>, paymentHash: string, overrides: Record<string, unknown> = {}) {
  insertRow(h.d1, 'lightning_invoices', {
    id: 'inv_1',
    user_id: h.userId,
    payment_request: 'lnbc...',
    payment_hash: paymentHash,
    amount_sats: 160_000,
    credits_awarded: 2000,
    status: 'pending',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    created_at: Math.floor(Date.now() / 1000),
    ...overrides,
  });
}

describe('Security: Lightning invoice verification requires proof of payment', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function verify(invoice: Record<string, unknown>, body: unknown) {
    const { secretKey, user } = createTestIdentity();
    const mock = createMockDb({
      users: { findFirst: vi.fn().mockResolvedValue(user) },
      lightningInvoices: { findFirst: vi.fn().mockResolvedValue(invoice) },
      creditLedger: { findFirst: vi.fn().mockResolvedValue({ userId: user.id, balanceCredits: 50 }) },
    });
    const res = await worker.fetch(
      signedJsonRequest('/api/billing/invoices/inv_1/verify', 'POST', secretKey, body),
      createTestEnv(mock.db),
      {} as any
    );
    return { res, ...mock };
  }

  it('Security: verify without a preimage or settled status returns 402 and leaves balance unchanged', async () => {
    const { paymentHash } = await createPreimagePair();
    const { res, writes } = await verify(pendingInvoice(paymentHash), {});

    expect(res.status).toBe(402);
    const w = ledgerWrites(writes);
    expect(w.invoicePaid).toHaveLength(0);
    expect(w.ledgerUpdates).toHaveLength(0);
    expect(w.ledgerInserts).toHaveLength(0);
    expect(w.transactions).toHaveLength(0);
  });

  it('Security: verify with a wrong preimage returns 400 and leaves balance unchanged', async () => {
    const { paymentHash } = await createPreimagePair();
    const { res, writes } = await verify(pendingInvoice(paymentHash), { preimage: '00'.repeat(32) });

    expect(res.status).toBe(400);
    const w = ledgerWrites(writes);
    expect(w.invoicePaid).toHaveLength(0);
    expect(w.ledgerUpdates).toHaveLength(0);
    expect(w.transactions).toHaveLength(0);
  });

  it('Security: verify returns 402 when the LUD-21 endpoint reports the invoice unsettled', async () => {
    const { paymentHash } = await createPreimagePair();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: 'OK', settled: false, preimage: null }), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);

    const { res, writes } = await verify(
      pendingInvoice(paymentHash, { verifyUrl: 'https://emre.xyz/lnurlp/verify/inv_1' }),
      {}
    );

    expect(fetchMock).toHaveBeenCalled();
    expect(res.status).toBe(402);
    expect(ledgerWrites(writes).transactions).toHaveLength(0);
  });

  it('settles once when the LUD-21 endpoint reports settled with a valid preimage', async () => {
    const { preimage, paymentHash } = await createPreimagePair();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'OK', settled: true, preimage }), { status: 200 }))
    );

    const h = createRouteHarness({ balanceCredits: 50 });
    seedInvoice(h, paymentHash, { verify_url: 'https://emre.xyz/lnurlp/verify/inv_1' });

    for (let i = 0; i < 2; i++) {
      const res = await worker.fetch(signedJsonRequest('/api/billing/invoices/inv_1/poll', 'GET', h.secretKey), h.env, {} as any);
      expect(res.status).toBe(200);
      expect(((await res.json()) as any).data).toEqual({ status: 'settled', balanceCredits: 2050 });
    }
    expect(balanceOf(h.d1, h.userId)).toBe(2050);
    expect(rows(h.d1, "SELECT id FROM credit_transactions WHERE type = 'purchase'")).toHaveLength(1);
  });

  it('credits a valid preimage exactly once (repeat verify does not double-credit)', async () => {
    const { preimage, paymentHash } = await createPreimagePair();
    const h = createRouteHarness({ balanceCredits: 50 });
    seedInvoice(h, paymentHash);

    const verifyOnce = () =>
      worker.fetch(
        signedJsonRequest('/api/billing/invoices/inv_1/verify', 'POST', h.secretKey, { preimage }),
        h.env,
        {} as any
      );

    // Concurrent and repeated verifications: the conditional status update lets only one credit.
    const results = await Promise.all([verifyOnce(), verifyOnce()]);
    const repeat = await verifyOnce();
    const bodies = await Promise.all([...results, repeat].map(async (r) => ((await r.json()) as any).data));

    expect(bodies.map((b) => b.creditsAwarded ?? 0).sort()).toEqual([0, 0, 2000]);
    expect(balanceOf(h.d1, h.userId)).toBe(2050);
    expect(rows(h.d1, "SELECT id FROM credit_transactions WHERE type = 'purchase'")).toHaveLength(1);
    expect(rows(h.d1, 'SELECT status FROM lightning_invoices')).toEqual([{ status: 'paid' }]);
  });
});

describe('Security: NWC top-up charges the wallet before crediting', () => {
  let paymentHash: string;
  let preimage: string;

  beforeEach(async () => {
    ({ preimage, paymentHash } = await createPreimagePair());
    mockedPayInvoice.mockReset();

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
        return new Response(
          JSON.stringify({
            pr: encodeTestBolt11({ amount: `${amountMsat / 100}n`, paymentHash, expirySeconds: 600 }),
            status: 'OK',
          }),
          { status: 200 }
        );
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function topup(body: unknown, maxBudgetSats = 1_000_000) {
    const { secretKey, user } = createTestIdentity();
    const encrypted = await encryptWithAppSecret('11'.repeat(32), TEST_APP_SECRET);
    const mock = createMockDb({
      users: { findFirst: vi.fn().mockResolvedValue(user) },
      nwcConfigs: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'nwc_1',
          userId: user.id,
          walletPubkey: '22'.repeat(32),
          relayUrl: 'wss://relay.example.com',
          encryptedSecret: encrypted.encryptedPayload,
          maxBudgetSats,
          status: 'active',
        }),
      },
      creditLedger: { findFirst: vi.fn().mockResolvedValue({ userId: user.id, balanceCredits: 50 }) },
    });
    const res = await worker.fetch(
      signedJsonRequest('/api/billing/nwc/topup', 'POST', secretKey, body),
      createTestEnv(mock.db),
      {} as any
    );
    return { res, ...mock };
  }

  it('Security: NWC top-up with no wallet response leaves balance unchanged', async () => {
    mockedPayInvoice.mockRejectedValue(new Error('NWC wallet did not respond within 30000ms'));
    const { res, writes } = await topup({ amountCredits: 100 });

    expect(res.status).toBe(402);
    expect(mockedPayInvoice).toHaveBeenCalledTimes(1);
    const w = ledgerWrites(writes);
    expect(w.ledgerUpdates).toHaveLength(0);
    expect(w.ledgerInserts).toHaveLength(0);
    expect(w.transactions).toHaveLength(0);
    expect(w.invoicePaid).toHaveLength(0);
  });

  it('Security: NWC top-up with a wallet error leaves balance unchanged', async () => {
    mockedPayInvoice.mockRejectedValue(new Error('NWC Wallet Error [INSUFFICIENT_BALANCE]: not enough funds'));
    const { res, writes } = await topup({ amountCredits: 100 });

    expect(res.status).toBe(402);
    expect(ledgerWrites(writes).transactions).toHaveLength(0);
  });

  it('Security: NWC top-up with a preimage that does not match the invoice leaves balance unchanged', async () => {
    mockedPayInvoice.mockResolvedValue({ preimage: '33'.repeat(32) });
    const { res, writes } = await topup({ amountCredits: 100 });

    expect(res.status).toBe(402);
    expect(ledgerWrites(writes).ledgerUpdates).toHaveLength(0);
  });

  it('Security: NWC top-up rejects non-integer, out-of-range and over-budget amounts', async () => {
    for (const amountCredits of [1_000_000, 2.5, -10, '100']) {
      const { res, writes } = await topup({ amountCredits });
      expect(res.status).toBe(400);
      expect(writes.inserts).toHaveLength(0);
    }
    const { res } = await topup({ amountCredits: 2000 }, 1000);
    expect(res.status).toBe(400);
    expect(mockedPayInvoice).not.toHaveBeenCalled();
  });

  it('credits the account once the wallet returns the matching preimage', async () => {
    mockedPayInvoice.mockResolvedValue({ preimage });
    const h = createRouteHarness({ balanceCredits: 50 });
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
    });

    const res = await worker.fetch(
      signedJsonRequest('/api/billing/nwc/topup', 'POST', h.secretKey, { amountCredits: 100 }),
      h.env,
      {} as any
    );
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
    const encrypted = await encryptWithAppSecret('11'.repeat(32), TEST_APP_SECRET);
    insertRow(h.d1, 'nwc_configs', {
      id: 'nwc_ssrf',
      user_id: h.userId,
      wallet_pubkey: '22'.repeat(32),
      relay_url: 'wss://127.0.0.1:7777',
      encrypted_secret: encrypted.encryptedPayload,
      iv: encrypted.iv,
      auth_tag: encrypted.authTag,
      max_budget_sats: 1_000_000,
      status: 'active',
      created_at: 1700000000,
      updated_at: 1700000000,
    });

    const res = await worker.fetch(
      signedJsonRequest('/api/billing/nwc/topup', 'POST', h.secretKey, { amountCredits: 100 }),
      h.env,
      {} as any
    );

    expect(res.status).toBe(400);
    expect(mockedPayInvoice).not.toHaveBeenCalled();
    expect(rows(h.d1, 'SELECT id FROM lightning_invoices')).toHaveLength(0);
    expect(balanceOf(h.d1, h.userId)).toBe(50);
  });
});
