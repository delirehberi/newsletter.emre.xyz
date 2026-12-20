import { afterEach, describe, expect, it, vi } from 'vitest';
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from 'nostr-tools';
import { buildZapInvoice } from '../../../packages/core/src/nostr/__tests__/helpers/zap-invoice';
import worker from '../src/index';
import { createRouteHarness } from './helpers/route-harness';
import { signedJsonRequest } from './helpers/mock-env';
import { insertRow, rows, seedContact, seedUser } from './helpers/sqlite-d1';

const TIERS_PATH = '/api/subscriptions/tiers';
const PRICE_SATS = 1_000;
const DURATION_DAYS = 30;
const LIGHTNING_ADDRESS = 'creator@example.com';
const PAYMENT_ROWS = 'select receipt_id, contact_id, amount_sats from subscription_payments';

async function setup() {
  const harness = createRouteHarness();
  const { d1, env, pubkey, userId, secretKey } = harness;
  const now = Math.floor(Date.now() / 1_000);
  const payerKey = generateSecretKey();
  const lnurlKey = generateSecretKey();
  const contact = seedContact(d1, userId);
  d1.sqlite.prepare('UPDATE contacts SET nostr_pubkey = ? WHERE id = ?').run(getPublicKey(payerKey), contact.id);
  insertRow(d1, 'nostr_profiles', { id: 'profile', user_id: userId, pubkey, lud16: LIGHTNING_ADDRESS, synced_at: now });

  const lnurlFetch = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({
    nostrPubkey: getPublicKey(lnurlKey), allowsNostr: true,
  }));
  vi.stubGlobal('fetch', lnurlFetch);
  const call = (path: string, body: unknown) => worker.fetch(signedJsonRequest(path, 'POST', secretKey, body), env);
  const tierResponse = await call(TIERS_PATH, { name: 'Premium', priceSats: PRICE_SATS, durationDays: DURATION_DAYS });
  expect(tierResponse.status).toBe(201);
  const { data: tier } = await tierResponse.json<{ data: { id: string } }>();

  function receipt(options: { signer?: Uint8Array; amount?: string; description?: string; memo?: string } = {}): NostrEvent {
    const description = JSON.stringify(finalizeEvent({
      kind: 9734,
      created_at: now,
      content: '',
      tags: [['p', pubkey], ['amount', String(PRICE_SATS * 1_000)]],
    }, payerKey));
    return finalizeEvent({
      kind: 9735,
      created_at: now,
      content: options.memo ?? '',
      tags: [['p', pubkey], ['description', description], ['bolt11', buildZapInvoice(options.amount ?? '10u', options.description ?? description)]],
    }, options.signer ?? lnurlKey);
  }

  const submit = (event: unknown, contactId = contact.id, tierId = tier.id) =>
    call(`${TIERS_PATH}/${tierId}/receipts`, { receipt: event, contactId });
  return { ...harness, tier, now, contact, lnurlFetch, call, receipt, submit };
}

afterEach(() => vi.unstubAllGlobals());

describe('Security: Lightning subscriber receipt redemption', () => {
  it('persists access once even when requests race or a second event refers to the same invoice', async () => {
    const { d1, contact, lnurlFetch, receipt, submit } = await setup();
    const event = receipt();
    const responses = await Promise.all([submit(event), submit(event)]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect((await submit(receipt({ memo: 'Duplicate invoice' }))).status).toBe(409);
    expect(lnurlFetch).toHaveBeenCalledWith('https://example.com/.well-known/lnurlp/creator', expect.objectContaining({ redirect: 'error' }));
    expect(rows(d1, PAYMENT_ROWS)).toEqual([{ receipt_id: event.id, contact_id: contact.id, amount_sats: PRICE_SATS }]);
  });

  it('stores no entitlement for forgery, a different provider, a mismatched description, or an underpayment', async () => {
    const { d1, receipt, submit } = await setup();
    for (const event of [
      { ...receipt(), content: 'tampered' },
      receipt({ signer: generateSecretKey() }),
      receipt({ description: 'unrelated request' }),
      receipt({ amount: '1u' }),
    ]) {
      expect((await submit(event)).status).toBe(422);
    }
    expect(rows(d1, PAYMENT_ROWS)).toEqual([]);
  });

  it('rejects foreign tiers and contacts before attempting an LNURL lookup', async () => {
    const { d1, contact, now, lnurlFetch, receipt, submit } = await setup();
    const other = seedUser(d1, { id: 'other_creator' });
    const foreignContact = seedContact(d1, other.id);
    insertRow(d1, 'subscription_tiers', {
      id: 'foreign_tier', user_id: other.id, name: 'Other', price_sats: PRICE_SATS, duration_days: DURATION_DAYS, created_at: now,
    });
    expect((await submit(receipt(), foreignContact.id)).status).toBe(404);
    expect((await submit(receipt(), contact.id, 'foreign_tier')).status).toBe(404);
    expect(lnurlFetch).not.toHaveBeenCalled();
    expect(rows(d1, PAYMENT_ROWS)).toEqual([]);
  });

  it('refuses private Lightning hosts before fetching', async () => {
    const { d1, lnurlFetch, receipt, submit } = await setup();
    d1.sqlite.prepare('UPDATE nostr_profiles SET lud16 = ?').run('creator@127.0.0.1');
    expect((await submit(receipt())).status).toBe(502);
    expect(lnurlFetch).not.toHaveBeenCalled();
    expect(rows(d1, PAYMENT_ROWS)).toEqual([]);
  });
});
