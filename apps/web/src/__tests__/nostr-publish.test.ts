import { describe, expect, it, vi, beforeEach } from 'vitest';
import { generateSecretKey, getPublicKey, getEventTag, verifyEvent } from '@nostr-newsletter/core';
import { NostrNewsletterClient, type NewsletterItem } from '../lib/api';

vi.mock('@nostr-newsletter/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@nostr-newsletter/core')>();
  return {
    ...actual,
    resolveOutboxRelays: vi.fn(async () => ['wss://a.example.com', 'wss://b.example.com']),
    publishEventToRelays: vi.fn(),
  };
});

import { publishEventToRelays } from '@nostr-newsletter/core';
import { crossPublishNewsletter } from '../lib/nostr-publish';

const mockedPublish = vi.mocked(publishEventToRelays);

const newsletter: NewsletterItem = {
  id: 'nl_1',
  userId: 'u',
  title: 'Issue #1',
  status: 'ready',
  structuredContent: JSON.stringify({ editorialIntro: 'Hello' }),
  createdAt: 1_700_000_000,
  updatedAt: 1_700_000_000,
  editionNumber: 1,
  targetLanguage: 'en',
};

describe('crossPublishNewsletter', () => {
  const secretKey = generateSecretKey();
  const pubkey = getPublicKey(secretKey);

  beforeEach(() => mockedPublish.mockReset());

  function clientWithRecorder() {
    const client = new NostrNewsletterClient({ getSecretKey: () => secretKey });
    const record = vi.spyOn(client, 'recordNostrPublish').mockResolvedValue({
      success: true,
      timestamp: 0,
      data: { nostrEventId: 'id', nostrNaddr: 'naddr1x', nostrPublishedAt: 1, nostrRelays: [] },
    });
    return { client, record };
  }

  it('signs a kind 30023 event and records only the relays that accepted it', async () => {
    const { client, record } = clientWithRecorder();
    mockedPublish.mockResolvedValue([
      { relay: 'wss://a.example.com', accepted: true, message: '' },
      { relay: 'wss://b.example.com', accepted: false, message: 'blocked' },
    ]);

    const result = await crossPublishNewsletter(client, newsletter, pubkey);

    const [, signed, relays] = record.mock.calls[0]!;
    expect(signed.kind).toBe(30023);
    expect(signed.pubkey).toBe(pubkey);
    expect(getEventTag(signed.tags, 'd')).toBe('newsletter-nl_1');
    expect(verifyEvent(signed)).toBe(true);
    expect(relays).toEqual(['wss://a.example.com']);
    expect(result.naddr).toBe('naddr1x');
  });

  it('fails without recording when no relay accepts the article', async () => {
    const { client, record } = clientWithRecorder();
    mockedPublish.mockResolvedValue([{ relay: 'wss://a.example.com', accepted: false, message: 'timeout' }]);

    await expect(crossPublishNewsletter(client, newsletter, pubkey)).rejects.toThrow(/No relay accepted/);
    expect(record).not.toHaveBeenCalled();
  });

  it('refuses newsletters without structured content', async () => {
    const { client } = clientWithRecorder();
    await expect(
      crossPublishNewsletter(client, { ...newsletter, structuredContent: null }, pubkey)
    ).rejects.toThrow(/structured content/);
  });
});
