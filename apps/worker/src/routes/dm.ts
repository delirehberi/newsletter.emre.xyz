import { Hono } from 'hono';
import { nip98AuthMiddleware } from '../middleware/auth';
import {
  contacts,
  contactTags,
  dmBroadcasts,
  dmDeliveries,
  newsletters,
  eq,
  and,
  isNotNull,
  inArray,
  sql,
} from '@nostr-newsletter/db';
import {
  normalizeToHexPubkey,
  validateRelayUrl,
  verifyEvent,
  planRelayDeliveries,
  DM_GIFT_WRAP_KIND,
  DM_LEGACY_KIND,
  MAX_INBOX_RELAYS_PER_RECIPIENT,
  DEFAULT_RELAY_MIN_INTERVAL_MS,
  MAX_DM_RECIPIENTS_PER_BROADCAST,
} from '@nostr-newsletter/core';
import type { NostrEvent } from 'nostr-tools';
import { chunk, rowsPerInsert, runAtomicBatch } from '../db/batch-insert';
import type { Bindings, Variables, ApiResponse, DmJobMessage } from '../types';

export const dmRouter = new Hono<{ Bindings: Bindings; Variables: Variables }>();

dmRouter.use('*', nip98AuthMiddleware);

/** Largest accepted JSON size of one prepared DM event. */
export const MAX_DM_EVENT_BYTES = 100_000;
/** `Queue.sendBatch` accepts at most 100 messages per call. */
const QUEUE_SEND_BATCH_SIZE = 100;
const MAX_QUEUE_DELAY_SECONDS = 43_200;
const MS_PER_SECOND = 1_000;
const HEX_PUBKEY_PATTERN = /^[0-9a-f]{64}$/;

const fail = (c: { json: (body: ApiResponse, status: 400 | 404) => Response }, error: string, status: 400 | 404 = 400) =>
  c.json({ success: false, error, timestamp: Date.now() }, status);

/** Opted-in audience: subscribed contacts with a Nostr pubkey, optionally limited to one tag segment. */
dmRouter.get('/audience', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const tagId = c.req.query('tagId');

  const conditions = [
    eq(contacts.userId, user.id),
    eq(contacts.status, 'subscribed'),
    isNotNull(contacts.nostrPubkey),
    isNotNull(contacts.dmOptInAt),
  ];
  const baseQuery = db
    .select({ id: contacts.id, email: contacts.email, name: contacts.name, nostrPubkey: contacts.nostrPubkey })
    .from(contacts);

  const rows = tagId
    ? await baseQuery
        .innerJoin(contactTags, eq(contactTags.contactId, contacts.id))
        .where(and(...conditions, eq(contactTags.tagId, tagId)))
    : await baseQuery.where(and(...conditions));

  return c.json<ApiResponse>({ success: true, data: rows, timestamp: Date.now() });
});

/**
 * Records a subscriber's Nostr identity and DM consent. Consent is a timestamp so withdrawing it is
 * `dmOptIn: false`; the audience query and broadcast creation both require it.
 */
dmRouter.put('/subscribers/:contactId', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as { nostrPubkey?: unknown; dmOptIn?: unknown };

  const contact = await db.query.contacts.findFirst({
    where: and(eq(contacts.id, c.req.param('contactId')), eq(contacts.userId, user.id)),
  });
  if (!contact) return fail(c, 'Contact not found', 404);

  if (typeof body.dmOptIn !== 'boolean') return fail(c, 'dmOptIn must be a boolean');

  let pubkey = contact.nostrPubkey;
  if (body.nostrPubkey !== undefined) {
    if (typeof body.nostrPubkey !== 'string') return fail(c, 'nostrPubkey must be an npub or hex pubkey');
    try {
      pubkey = normalizeToHexPubkey(body.nostrPubkey);
    } catch {
      return fail(c, 'nostrPubkey must be a valid npub or 64-character hex pubkey');
    }
  }
  if (body.dmOptIn && !pubkey) return fail(c, 'A Nostr pubkey is required to opt in to DMs');

  const now = Math.floor(Date.now() / MS_PER_SECOND);
  const dmOptInAt = body.dmOptIn ? (contact.dmOptInAt ?? now) : null;
  await db
    .update(contacts)
    .set({ nostrPubkey: pubkey, dmOptInAt, updatedAt: now })
    .where(and(eq(contacts.id, contact.id), eq(contacts.userId, user.id)));

  return c.json<ApiResponse>({
    success: true,
    data: { id: contact.id, nostrPubkey: pubkey, dmOptIn: dmOptInAt !== null },
    timestamp: Date.now(),
  });
});

interface PreparedDelivery {
  contactId: string;
  relays: string[];
  event: NostrEvent;
}

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

function parseRelays(input: unknown, env: Bindings): Parsed<string[]> {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_INBOX_RELAYS_PER_RECIPIENT) {
    return { ok: false, error: `relays must list 1 to ${MAX_INBOX_RELAYS_PER_RECIPIENT} relay URLs` };
  }
  const relays = new Set<string>();
  for (const raw of input) {
    const check = validateRelayUrl(raw, { allowInsecure: env.ENVIRONMENT === 'development' });
    if (!check.allowed || !check.url) return { ok: false, error: `Relay rejected: ${check.reason ?? 'invalid relay URL'}` };
    relays.add(check.url);
  }
  return { ok: true, value: [...relays] };
}

/** Accepts only a correctly signed event of the expected shape for `protocol` and `recipient`. */
function validateDmEvent(
  raw: unknown,
  protocol: 'nip17' | 'nip04',
  recipient: string,
  creatorPubkey: string
): Parsed<NostrEvent> {
  if (!raw || typeof raw !== 'object' || JSON.stringify(raw).length > MAX_DM_EVENT_BYTES) {
    return { ok: false, error: 'event must be a signed Nostr event within the size limit' };
  }
  const event = raw as NostrEvent;
  if (!verifyEvent(event)) return { ok: false, error: 'event signature is invalid' };

  const expectedKind = protocol === 'nip17' ? DM_GIFT_WRAP_KIND : DM_LEGACY_KIND;
  if (event.kind !== expectedKind) return { ok: false, error: `event must be kind ${expectedKind} for ${protocol}` };
  const pTags = event.tags.filter((tag) => tag[0] === 'p');
  if (pTags.length !== 1 || pTags[0]?.[1] !== recipient) {
    return { ok: false, error: 'event must address exactly the opted-in recipient' };
  }
  if (protocol === 'nip04' && event.pubkey !== creatorPubkey) {
    return { ok: false, error: 'NIP-04 events must be signed by the creator' };
  }
  return { ok: true, value: event };
}

/**
 * Accepts DMs already signed/wrapped in the creator's client and queues them for rate-limited relay
 * delivery. The Worker never sees the creator's key or the plaintext.
 */
dmRouter.post('/broadcasts', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    newsletterId?: unknown;
    protocol?: unknown;
    deliveries?: unknown;
  };

  if (body.protocol !== 'nip17' && body.protocol !== 'nip04') return fail(c, 'protocol must be "nip17" or "nip04"');
  const protocol = body.protocol;
  if (
    !Array.isArray(body.deliveries) ||
    body.deliveries.length === 0 ||
    body.deliveries.length > MAX_DM_RECIPIENTS_PER_BROADCAST
  ) {
    return fail(c, `deliveries must list 1 to ${MAX_DM_RECIPIENTS_PER_BROADCAST} recipients`);
  }

  let newsletterId: string | null = null;
  if (body.newsletterId !== undefined && body.newsletterId !== null) {
    if (typeof body.newsletterId !== 'string') return fail(c, 'newsletterId must be a string');
    const newsletter = await db.query.newsletters.findFirst({
      where: and(eq(newsletters.id, body.newsletterId), eq(newsletters.userId, user.id)),
    });
    if (!newsletter) return fail(c, 'Newsletter not found', 404);
    newsletterId = newsletter.id;
  }

  const requested = body.deliveries as Array<{ contactId?: unknown; relays?: unknown; event?: unknown }>;
  const contactIds = requested.map((entry) => (typeof entry?.contactId === 'string' ? entry.contactId : ''));
  if (contactIds.some((id) => !id) || new Set(contactIds).size !== contactIds.length) {
    return fail(c, 'Each delivery needs a unique contactId');
  }

  const owned = await lookupOptedInContacts(db, user.id, contactIds);
  const prepared: PreparedDelivery[] = [];
  for (const entry of requested) {
    const contact = owned.get(entry.contactId as string);
    if (!contact?.nostrPubkey || !HEX_PUBKEY_PATTERN.test(contact.nostrPubkey)) {
      return fail(c, `Contact ${String(entry.contactId)} is not an opted-in Nostr subscriber`);
    }
    const relays = parseRelays(entry.relays, c.env);
    if (!relays.ok) return fail(c, relays.error);
    const event = validateDmEvent(entry.event, protocol, contact.nostrPubkey, user.pubkey);
    if (!event.ok) return fail(c, `Contact ${contact.id}: ${event.error}`);
    prepared.push({ contactId: contact.id, relays: relays.value, event: event.value });
  }

  const now = Math.floor(Date.now() / MS_PER_SECOND);
  const broadcastId = crypto.randomUUID();
  const rows = prepared.map((delivery) => ({
    id: crypto.randomUUID(),
    broadcastId,
    userId: user.id,
    contactId: delivery.contactId,
    recipientPubkey: owned.get(delivery.contactId)!.nostrPubkey!,
    relays: JSON.stringify(delivery.relays),
    event: JSON.stringify(delivery.event),
    status: 'pending' as const,
    relaysPending: delivery.relays.length,
    createdAt: now,
  }));

  await runAtomicBatch(db, [
    db.insert(dmBroadcasts).values({
      id: broadcastId,
      userId: user.id,
      newsletterId,
      protocol,
      totalCount: rows.length,
      createdAt: now,
      updatedAt: now,
    }),
    ...chunk(rows, rowsPerInsert(dmDeliveries)).map((part) => db.insert(dmDeliveries).values(part)),
  ]);

  // One message per (delivery, relay): the queue delay spaces events so no relay sees a burst.
  const plan = planRelayDeliveries(
    rows.map((row) => ({ id: row.id, relays: JSON.parse(row.relays) as string[] })),
    DEFAULT_RELAY_MIN_INTERVAL_MS
  );
  const messages = plan.map((step) => ({
    body: { deliveryId: step.id, relay: step.relay } satisfies DmJobMessage,
    delaySeconds: Math.min(MAX_QUEUE_DELAY_SECONDS, Math.ceil(step.delayMs / MS_PER_SECOND)),
  }));
  for (const part of chunk(messages, QUEUE_SEND_BATCH_SIZE)) {
    await c.env.DM_QUEUE.sendBatch(part);
  }

  return c.json<ApiResponse>(
    { success: true, data: { id: broadcastId, total: rows.length, queuedRelayDeliveries: messages.length }, timestamp: Date.now() },
    201
  );
});

dmRouter.get('/broadcasts/:id', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const broadcast = await db.query.dmBroadcasts.findFirst({
    where: and(eq(dmBroadcasts.id, c.req.param('id')), eq(dmBroadcasts.userId, user.id)),
  });
  if (!broadcast) return fail(c, 'Broadcast not found', 404);

  const counts = await db
    .select({ status: dmDeliveries.status, count: sql<number>`count(*)` })
    .from(dmDeliveries)
    .where(eq(dmDeliveries.broadcastId, broadcast.id))
    .groupBy(dmDeliveries.status);
  const countOf = (status: string) => counts.find((row) => row.status === status)?.count ?? 0;

  return c.json<ApiResponse>({
    success: true,
    data: {
      id: broadcast.id,
      protocol: broadcast.protocol,
      total: broadcast.totalCount,
      sent: countOf('sent'),
      failed: countOf('failed'),
      pending: countOf('pending'),
      createdAt: broadcast.createdAt,
    },
    timestamp: Date.now(),
  });
});

async function lookupOptedInContacts(db: Variables['db'], userId: string, ids: string[]) {
  const found = new Map<string, { id: string; nostrPubkey: string | null }>();
  for (const part of chunk(ids, 90)) {
    const rows = await db
      .select({ id: contacts.id, nostrPubkey: contacts.nostrPubkey })
      .from(contacts)
      .where(
        and(
          eq(contacts.userId, userId),
          eq(contacts.status, 'subscribed'),
          isNotNull(contacts.dmOptInAt),
          inArray(contacts.id, part)
        )
      );
    for (const row of rows) found.set(row.id, row);
  }
  return found;
}
