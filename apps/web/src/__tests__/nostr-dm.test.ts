import { describe, expect, it, vi, beforeEach } from 'vitest';
import { generateSecretKey, getPublicKey, unwrapGiftWrappedDm } from '@nostr-newsletter/core';
import { NostrNewsletterClient, type NewsletterItem } from '../lib/api';

vi.mock('@nostr-newsletter/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@nostr-newsletter/core')>();
  return { ...actual, fetchEventsFromRelays: vi.fn(async () => []) };
});

import { broadcastNewsletterDm } from '../lib/nostr-dm';

const newsletter: NewsletterItem = {
  id: 'nl_1',
  userId: 'u',
  title: 'Issue #1',
  status: 'ready',
  structuredContent: JSON.stringify({ editorialIntro: 'Hello readers' }),
  createdAt: 1_700_000_000,
  updatedAt: 1_700_000_000,
  editionNumber: 1,
  targetLanguage: 'en',
};

describe('broadcastNewsletterDm', () => {
  const secretKey = generateSecretKey();
  const pubkey = getPublicKey(secretKey);
  const recipientKey = generateSecretKey();
  const recipient = getPublicKey(recipientKey);
  let client: NostrNewsletterClient;

  beforeEach(() => {
    client = new NostrNewsletterClient({ getSecretKey: () => secretKey });
  });

  it('sends each opted-in subscriber a Markdown gift wrap and falls back to bootstrap relays', async () => {
    vi.spyOn(client, 'getDmAudience').mockResolvedValue({
      success: true,
      data: [{ id: 'c1', email: 'a@example.com', name: null, nostrPubkey: recipient }],
      timestamp: 0,
    });
    const create = vi.spyOn(client, 'createDmBroadcast').mockResolvedValue({
      success: true,
      data: { id: 'b1', total: 1, queuedRelayDeliveries: 3 },
      timestamp: 0,
    });

    const result = await broadcastNewsletterDm(client, newsletter, pubkey, { protocol: 'nip17' });
    expect(result).toEqual({ broadcastId: 'b1', total: 1 });

    const delivery = create.mock.calls[0]?.[0].deliveries[0];
    if (!delivery) throw new Error('No delivery was queued');
    expect(delivery.relays.length).toBeGreaterThan(0);
    const rumor = unwrapGiftWrappedDm(delivery.event, recipientKey);
    expect(rumor.content).toContain('# Issue #1');
    expect(rumor.content).toContain('Hello readers');
  });

  it('refuses to send when the segment has no opted-in subscribers', async () => {
    vi.spyOn(client, 'getDmAudience').mockResolvedValue({ success: true, data: [], timestamp: 0 });
    await expect(broadcastNewsletterDm(client, newsletter, pubkey, { protocol: 'nip17' })).rejects.toThrow(/No opted-in/);
  });

  it('refuses to sign with a signer that is not the logged-in identity', async () => {
    const other = getPublicKey(generateSecretKey());
    await expect(broadcastNewsletterDm(client, newsletter, other, { protocol: 'nip17' })).rejects.toThrow(/does not match/);
  });
});
