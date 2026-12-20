import type { Context } from 'hono';
import { newsletters, eq, and } from '@nostr-newsletter/db';
import {
  NostrPublishRequestSchema,
  verifyEvent,
  LONG_FORM_KIND,
  buildLongFormIdentifier,
  getEventTag,
  longFormNaddr,
  normalizeRelayUrl,
} from '@nostr-newsletter/core';
import type { Bindings, Variables, ApiResponse } from '../types';

type RouteContext = Context<{ Bindings: Bindings; Variables: Variables }>;

function fail(c: RouteContext, error: string, status: 400 | 403 | 404) {
  return c.json<ApiResponse>({ success: false, error, timestamp: Date.now() }, status);
}

function sanitizeRelays(relays: string[]): string[] {
  const accepted = new Set<string>();
  for (const relay of relays) {
    try {
      accepted.add(normalizeRelayUrl(relay));
    } catch (error) {
      console.warn('[nostr-publish] Dropping invalid relay URL:', error);
    }
  }
  return [...accepted];
}

/**
 * POST /api/newsletters/:id/nostr-publish
 * Records a creator-signed kind 30023 article for a newsletter. The worker never publishes or signs:
 * it only verifies that the event is authentic, belongs to the caller and targets this newsletter.
 */
export async function handleNostrPublish(c: RouteContext) {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id') ?? '';

  const parsed = NostrPublishRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return fail(c, 'Invalid Nostr publish payload', 400);
  const { event, relays } = parsed.data;

  if (event.kind !== LONG_FORM_KIND) return fail(c, 'Event must be a kind 30023 long-form article', 400);
  if (event.pubkey.toLowerCase() !== user.pubkey.toLowerCase()) {
    return fail(c, 'Event is not signed by the authenticated creator', 403);
  }
  // verifyEvent caches its result on the object, so verify a fresh copy of the signed fields.
  const { id: eventId, pubkey, sig, kind, created_at, content, tags } = event;
  if (!verifyEvent({ id: eventId, pubkey, sig, kind, created_at, content, tags })) {
    return fail(c, 'Event signature is invalid', 400);
  }

  const newsletter = await db.query.newsletters.findFirst({
    where: and(eq(newsletters.id, id), eq(newsletters.userId, user.id)),
  });
  if (!newsletter) return fail(c, 'Newsletter not found', 404);

  const identifier = getEventTag(tags, 'd');
  if (identifier !== buildLongFormIdentifier(newsletter.id)) {
    return fail(c, 'Event identifier does not match this newsletter', 400);
  }

  const acceptedRelays = sanitizeRelays(relays);
  const naddr = longFormNaddr(pubkey, identifier, acceptedRelays);
  const publishedAt = Math.floor(Date.now() / 1000);

  await db
    .update(newsletters)
    .set({
      nostrEventId: eventId,
      nostrNaddr: naddr,
      nostrPublishedAt: publishedAt,
      nostrRelays: JSON.stringify(acceptedRelays),
      updatedAt: publishedAt,
    })
    .where(and(eq(newsletters.id, newsletter.id), eq(newsletters.userId, user.id)));

  return c.json<ApiResponse>({
    success: true,
    data: { nostrEventId: eventId, nostrNaddr: naddr, nostrPublishedAt: publishedAt, nostrRelays: acceptedRelays },
    timestamp: Date.now(),
  });
}
