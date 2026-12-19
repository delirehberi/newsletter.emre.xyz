import {
  DEFAULT_BOOTSTRAP_RELAYS,
  DM_INBOX_RELAY_LIST_KIND,
  MAX_DM_RECIPIENTS_PER_BROADCAST,
  NewsletterContentSchema,
  buildDm,
  fetchEventsFromRelays,
  newsletterContentToMarkdown,
  resolveDmRelays,
  selectFetchedEvents,
  type DmProtocol,
} from '@nostr-newsletter/core';
import type { DmAudienceMember, DmBroadcastInput, NewsletterItem, NostrNewsletterClient } from './api';

const RELAY_LIST_KIND = 10002;
const INBOX_DISCOVERY_TIMEOUT_MS = 6_000;
/** Authors per relay query; keeps the REQ filter small enough for strict relays. */
const INBOX_LOOKUP_CHUNK = 100;

export interface DmBroadcastResult {
  broadcastId: string;
  total: number;
}

/** Newsletter body for DMs: the issue title followed by its Markdown rendering. */
export function newsletterToDmMarkdown(newsletter: NewsletterItem): string {
  if (!newsletter.structuredContent) throw new Error('This newsletter has no structured content to send');
  const content = NewsletterContentSchema.parse(JSON.parse(newsletter.structuredContent));
  return `# ${newsletter.title}\n\n${newsletterContentToMarkdown(content)}`;
}

/** Latest kind 10050 / 10002 tags per recipient, discovered on the bootstrap relays. */
async function discoverRecipientRelays(pubkeys: string[]): Promise<Map<string, { dmRelayTags?: string[][]; nip65Tags?: string[][] }>> {
  const found = new Map<string, { dmRelayTags?: string[][]; nip65Tags?: string[][] }>();
  for (let i = 0; i < pubkeys.length; i += INBOX_LOOKUP_CHUNK) {
    const authors = pubkeys.slice(i, i + INBOX_LOOKUP_CHUNK);
    const filters = [
      { kinds: [DM_INBOX_RELAY_LIST_KIND], authors },
      { kinds: [RELAY_LIST_KIND], authors },
    ];
    const events = selectFetchedEvents(
      await fetchEventsFromRelays(DEFAULT_BOOTSTRAP_RELAYS, filters, { timeoutMs: INBOX_DISCOVERY_TIMEOUT_MS }),
      filters
    );
    // Newest first, so the first event seen per author and kind is the current list.
    for (const event of events) {
      const entry = found.get(event.pubkey) ?? {};
      if (event.kind === DM_INBOX_RELAY_LIST_KIND && !entry.dmRelayTags) entry.dmRelayTags = event.tags;
      if (event.kind === RELAY_LIST_KIND && !entry.nip65Tags) entry.nip65Tags = event.tags;
      found.set(event.pubkey, entry);
    }
  }
  return found;
}

/**
 * Builds one DM per opted-in subscriber in the browser (the creator's key never reaches the Worker) and
 * hands them to the Worker, which queues relay delivery at a per-relay rate limit.
 */
export async function broadcastNewsletterDm(
  client: NostrNewsletterClient,
  newsletter: NewsletterItem,
  pubkey: string,
  options: { protocol: DmProtocol; tagId?: string }
): Promise<DmBroadcastResult> {
  const markdown = newsletterToDmMarkdown(newsletter);
  const signer = await client.getDmSigner();
  if (signer.pubkey !== pubkey) {
    throw new Error('The available Nostr signer does not match your logged-in identity');
  }

  const audienceResponse = await client.getDmAudience(options.tagId);
  const audience: DmAudienceMember[] = audienceResponse.data ?? [];
  if (!audienceResponse.success) throw new Error(audienceResponse.error || 'Failed to load the DM audience');
  if (audience.length === 0) throw new Error('No opted-in Nostr subscribers in this segment');
  if (audience.length > MAX_DM_RECIPIENTS_PER_BROADCAST) {
    throw new Error(`A broadcast is limited to ${MAX_DM_RECIPIENTS_PER_BROADCAST} recipients; narrow the segment with a tag`);
  }

  const relayEvents = await discoverRecipientRelays(audience.map((member) => member.nostrPubkey));
  const deliveries: DmBroadcastInput['deliveries'] = [];
  for (const member of audience) {
    const { relays } = resolveDmRelays(member.nostrPubkey, relayEvents.get(member.nostrPubkey) ?? {});
    const event = await buildDm(options.protocol, signer, member.nostrPubkey, markdown, { subject: newsletter.title });
    deliveries.push({ contactId: member.id, relays, event });
  }

  const created = await client.createDmBroadcast({ newsletterId: newsletter.id, protocol: options.protocol, deliveries });
  if (!created.success || !created.data) throw new Error(created.error || 'Failed to queue the DM broadcast');
  return { broadcastId: created.data.id, total: created.data.total };
}
