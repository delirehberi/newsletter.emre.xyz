import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generateSecretKey, getPublicKey } from 'nostr-tools';
import { buildGiftWrappedDm, createSecretKeyDmSigner } from '@nostr-newsletter/core';
import worker from '../src/index';
import { processDmQueueBatch } from '../src/queue/dm-consumer';
import { createRouteHarness } from './helpers/route-harness';
import { signedJsonRequest } from './helpers/mock-env';
import { fakeQueueBatch, rows, seedContact } from './helpers/sqlite-d1';
import type { DmJobMessage } from '../src/types';

const publishMock = vi.hoisted(() => vi.fn());
vi.mock('@nostr-newsletter/core', async (importActual) => ({
  ...(await importActual<typeof import('@nostr-newsletter/core')>()),
  publishEventToRelays: publishMock,
}));

const RELAY = 'wss://inbox.example.com';

async function setup() {
  const h = createRouteHarness();
  const recipientKey = generateSecretKey();
  const recipient = getPublicKey(recipientKey);
  const { id: contactId } = seedContact(h.d1, h.userId);
  const optIn = await worker.fetch(
    signedJsonRequest(`/api/dm/subscribers/${contactId}`, 'PUT', h.secretKey, { nostrPubkey: recipient, dmOptIn: true }),
    h.env,
    {} as any
  );
  expect(optIn.status).toBe(200);
  const wrap = await buildGiftWrappedDm(createSecretKeyDmSigner(h.secretKey), recipient, '# Hello');
  return { h, contactId, recipient, wrap };
}

function broadcast(h: ReturnType<typeof createRouteHarness>, body: unknown) {
  return worker.fetch(signedJsonRequest('/api/dm/broadcasts', 'POST', h.secretKey, body), h.env, {} as any);
}

beforeEach(() => publishMock.mockReset());

describe('NIP-17 DM broadcast routes', () => {
  it('Security: rejects unauthenticated access', async () => {
    const res = await worker.fetch(new Request('http://localhost/api/dm/audience'), {} as any, {} as any);
    expect(res.status).toBe(401);
  });

  it('lists only opted-in subscribers in the audience', async () => {
    const { h, contactId } = await setup();
    seedContact(h.d1, h.userId); // no Nostr identity, never in the audience
    const res = await worker.fetch(signedJsonRequest('/api/dm/audience', 'GET', h.secretKey), h.env, {} as any);
    const json = (await res.json()) as any;
    expect(json.data.map((c: any) => c.id)).toEqual([contactId]);
  });

  it('queues one rate-limited message per relay with increasing delays', async () => {
    const { h, contactId, wrap } = await setup();
    const second = seedContact(h.d1, h.userId).id;
    const otherRecipient = getPublicKey(generateSecretKey());
    await worker.fetch(
      signedJsonRequest(`/api/dm/subscribers/${second}`, 'PUT', h.secretKey, { nostrPubkey: otherRecipient, dmOptIn: true }),
      h.env,
      {} as any
    );
    const secondWrap = await buildGiftWrappedDm(createSecretKeyDmSigner(h.secretKey), otherRecipient, '# Hello');

    const res = await broadcast(h, {
      protocol: 'nip17',
      deliveries: [
        { contactId, relays: [RELAY], event: wrap },
        { contactId: second, relays: [RELAY], event: secondWrap },
      ],
    });
    expect(res.status).toBe(201);
    const sent = h.env.DM_QUEUE.sendBatch.mock.calls[0][0] as Array<{ body: DmJobMessage; delaySeconds: number }>;
    expect(sent.map((m) => m.body.relay)).toEqual([RELAY, RELAY]);
    expect(sent[1].delaySeconds).toBeGreaterThan(sent[0].delaySeconds);
    expect(rows(h.d1, 'select status, relays_pending as pending from dm_deliveries')).toEqual([
      { status: 'pending', pending: 1 },
      { status: 'pending', pending: 1 },
    ]);
  });

  it('Security: rejects subscribers who have not opted in', async () => {
    const { h, wrap } = await setup();
    const stranger = seedContact(h.d1, h.userId).id;
    const res = await broadcast(h, { protocol: 'nip17', deliveries: [{ contactId: stranger, relays: [RELAY], event: wrap }] });
    expect(res.status).toBe(400);
  });

  it('Security: rejects tampered, misaddressed or wrong-kind events', async () => {
    const { h, contactId, wrap } = await setup();
    const tampered = { ...wrap, content: `${wrap.content}x` };
    const other = await buildGiftWrappedDm(createSecretKeyDmSigner(h.secretKey), getPublicKey(generateSecretKey()), 'x');
    for (const [event, protocol] of [[tampered, 'nip17'], [other, 'nip17'], [wrap, 'nip04']] as const) {
      const res = await broadcast(h, { protocol, deliveries: [{ contactId, relays: [RELAY], event }] });
      expect(res.status).toBe(400);
    }
    expect(h.env.DM_QUEUE.sendBatch).not.toHaveBeenCalled();
  });

  it('SSRF: rejects private or insecure relay URLs', async () => {
    const { h, contactId, wrap } = await setup();
    for (const relay of ['wss://127.0.0.1', 'wss://localhost', 'ws://inbox.example.com', 'wss://169.254.169.254']) {
      const res = await broadcast(h, { protocol: 'nip17', deliveries: [{ contactId, relays: [relay], event: wrap }] });
      expect(res.status).toBe(400);
    }
  });

  it('Security: rejects opting in without a valid pubkey and other creators contacts', async () => {
    const h = createRouteHarness();
    const { id } = seedContact(h.d1, h.userId);
    const noKey = await worker.fetch(signedJsonRequest(`/api/dm/subscribers/${id}`, 'PUT', h.secretKey, { dmOptIn: true }), h.env, {} as any);
    expect(noKey.status).toBe(400);
    const badKey = await worker.fetch(
      signedJsonRequest(`/api/dm/subscribers/${id}`, 'PUT', h.secretKey, { nostrPubkey: 'nope', dmOptIn: true }),
      h.env,
      {} as any
    );
    expect(badKey.status).toBe(400);
    const missing = await worker.fetch(signedJsonRequest('/api/dm/subscribers/other', 'PUT', h.secretKey, { dmOptIn: false }), h.env, {} as any);
    expect(missing.status).toBe(404);
  });

  it('withdrawing consent removes the subscriber from the audience', async () => {
    const { h, contactId } = await setup();
    await worker.fetch(signedJsonRequest(`/api/dm/subscribers/${contactId}`, 'PUT', h.secretKey, { dmOptIn: false }), h.env, {} as any);
    const res = await worker.fetch(signedJsonRequest('/api/dm/audience', 'GET', h.secretKey), h.env, {} as any);
    expect(((await res.json()) as any).data).toEqual([]);
  });
});

describe('DM queue consumer', () => {
  async function queued() {
    const { h, contactId, wrap } = await setup();
    const relays = ['wss://a.example.com', 'wss://b.example.com'];
    await broadcast(h, { protocol: 'nip17', deliveries: [{ contactId, relays, event: wrap }] });
    const sent = h.env.DM_QUEUE.sendBatch.mock.calls[0][0] as Array<{ body: DmJobMessage }>;
    return { h, bodies: sent.map((m) => m.body) };
  }

  it('marks the delivery sent when any relay accepts and tracks counts', async () => {
    const { h, bodies } = await queued();
    publishMock.mockResolvedValueOnce([{ relay: bodies[0].relay, accepted: false, message: 'rate-limited' }]);
    const first = fakeQueueBatch('nostr-newsletter-dm-queue', [bodies[0]]);
    first.messages[0].attempts = 3;
    await processDmQueueBatch(first, h.db, h.env);
    expect(rows(h.d1, 'select status from dm_deliveries')).toEqual([{ status: 'pending' }]);

    publishMock.mockResolvedValueOnce([{ relay: bodies[1].relay, accepted: true, message: '' }]);
    const second = fakeQueueBatch('nostr-newsletter-dm-queue', [bodies[1]]);
    await processDmQueueBatch(second, h.db, h.env);
    expect(second.messages[0].ack).toHaveBeenCalled();
    expect(rows(h.d1, 'select status from dm_deliveries')).toEqual([{ status: 'sent' }]);
  });

  it('retries a failed relay before giving up, then fails the delivery when all relays are exhausted', async () => {
    const { h, bodies } = await queued();
    publishMock.mockResolvedValue([{ relay: 'x', accepted: false, message: 'blocked' }]);

    const early = fakeQueueBatch('nostr-newsletter-dm-queue', [bodies[0]]);
    await processDmQueueBatch(early, h.db, h.env);
    expect(early.messages[0].retry).toHaveBeenCalled();
    expect(rows(h.d1, 'select status from dm_deliveries')).toEqual([{ status: 'pending' }]);

    const final = fakeQueueBatch('nostr-newsletter-dm-queue', bodies);
    for (const message of final.messages) message.attempts = 3;
    await processDmQueueBatch(final, h.db, h.env);
    expect(rows(h.d1, 'select status, error from dm_deliveries')[0]).toMatchObject({ status: 'failed' });
  });

  it('Security: never connects to a relay that fails SSRF validation at send time', async () => {
    const { h, bodies } = await queued();
    const batch = fakeQueueBatch('nostr-newsletter-dm-queue', [{ ...bodies[0], relay: 'wss://127.0.0.1' }]);
    await processDmQueueBatch(batch, h.db, h.env);
    expect(publishMock).not.toHaveBeenCalled();
  });
});
