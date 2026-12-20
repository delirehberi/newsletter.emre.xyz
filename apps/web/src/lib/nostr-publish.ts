import {
  NewsletterContentSchema,
  buildLongFormEvent,
  publishEventToRelays,
  resolveOutboxRelays,
  type RelayPublishResult,
} from '@nostr-newsletter/core';
import type { NewsletterItem, NostrNewsletterClient } from './api';

const RELAY_DISCOVERY_TIMEOUT_MS = 6_000;

export interface CrossPublishResult {
  naddr: string;
  eventId: string;
  publishedAt: number;
  relays: RelayPublishResult[];
}

/**
 * Signs the newsletter as a NIP-23 article with the creator's signer, publishes it to their NIP-65
 * write relays and records the resulting event on the newsletter. Re-publishing replaces the article
 * because the `d` tag is derived from the newsletter id.
 */
export async function crossPublishNewsletter(
  client: NostrNewsletterClient,
  newsletter: NewsletterItem,
  pubkey: string,
  signal?: AbortSignal
): Promise<CrossPublishResult> {
  if (!newsletter.structuredContent) {
    throw new Error('This newsletter has no structured content to publish');
  }
  const content = NewsletterContentSchema.parse(JSON.parse(newsletter.structuredContent));
  const unsigned = buildLongFormEvent({
    newsletterId: newsletter.id,
    title: newsletter.title,
    subtitle: newsletter.subtitle,
    content,
    publishedAt: newsletter.nostrPublishedAt ?? newsletter.createdAt,
  });
  const signed = await client.signNostrEvent(unsigned);

  const relayUrls = await resolveOutboxRelays(pubkey, RELAY_DISCOVERY_TIMEOUT_MS);
  const results = await publishEventToRelays(relayUrls, signed, { signal });
  const accepted = results.filter((result) => result.accepted).map((result) => result.relay);
  if (accepted.length === 0) {
    throw new Error('No relay accepted the article. Check your relay list and try again.');
  }

  const recorded = await client.recordNostrPublish(newsletter.id, signed, accepted);
  if (!recorded.success || !recorded.data) {
    throw new Error(recorded.error || 'Published to relays but failed to record the article');
  }
  return {
    naddr: recorded.data.nostrNaddr,
    eventId: recorded.data.nostrEventId,
    publishedAt: recorded.data.nostrPublishedAt,
    relays: results,
  };
}
