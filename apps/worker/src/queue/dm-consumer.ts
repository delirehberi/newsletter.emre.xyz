import { dmDeliveries, eq, and, sql } from '@nostr-newsletter/db';
import { publishEventToRelays, validateRelayUrl } from '@nostr-newsletter/core';
import type { NostrEvent } from 'nostr-tools';
import type { Database } from '@nostr-newsletter/db';
import type { Bindings, DmJobMessage } from '../types';

/** Attempts per (delivery, relay) before that relay is given up on. */
export const MAX_DM_RELAY_ATTEMPTS = 3;
const RETRY_DELAY_SECONDS = 60;
const MS_PER_SECOND = 1_000;
const MAX_ERROR_LENGTH = 200;

/**
 * DM_QUEUE consumer: publishes one prepared DM to one relay. Spacing between events on the same relay
 * comes from the queue delay set when the broadcast was created.
 */
export async function processDmQueueBatch(
  batch: MessageBatch<DmJobMessage>,
  db: Database,
  env: Bindings
): Promise<void> {
  for (const message of batch.messages) {
    try {
      await processDmMessage(message, db, env);
    } catch (error) {
      console.error(`[DmConsumer] Delivery ${message.body?.deliveryId} failed unexpectedly; retrying:`, (error as Error).message);
      message.retry({ delaySeconds: RETRY_DELAY_SECONDS });
    }
  }
}

async function processDmMessage(message: Message<DmJobMessage>, db: Database, env: Bindings): Promise<void> {
  const { deliveryId, relay } = message.body;
  const delivery = await db.query.dmDeliveries.findFirst({ where: eq(dmDeliveries.id, deliveryId) });
  if (!delivery || delivery.status === 'sent') {
    message.ack();
    return;
  }

  // Re-validated at send time: the stored relay list is the only SSRF barrier for this outbound socket.
  const relayCheck = validateRelayUrl(relay, { allowInsecure: env.ENVIRONMENT === 'development' });
  let accepted = false;
  let detail = relayCheck.reason ?? '';
  if (relayCheck.allowed && relayCheck.url) {
    const results = await publishEventToRelays([relayCheck.url], JSON.parse(delivery.event) as NostrEvent);
    accepted = results.some((result) => result.accepted);
    detail = results[0]?.message ?? 'no relay response';
  }

  if (!accepted && relayCheck.allowed && message.attempts < MAX_DM_RELAY_ATTEMPTS) {
    message.retry({ delaySeconds: RETRY_DELAY_SECONDS });
    return;
  }

  // Single atomic update: this relay is done, and the delivery fails only when no relay accepted it.
  const now = Math.floor(Date.now() / MS_PER_SECOND);
  await db
    .update(dmDeliveries)
    .set({
      relaysPending: sql`${dmDeliveries.relaysPending} - 1`,
      status: accepted
        ? 'sent'
        : sql`case when ${dmDeliveries.relaysPending} - 1 <= 0 then 'failed' else ${dmDeliveries.status} end`,
      sentAt: accepted ? now : delivery.sentAt,
      error: accepted ? null : `${relay}: ${detail}`.slice(0, MAX_ERROR_LENGTH),
    })
    .where(and(eq(dmDeliveries.id, deliveryId), eq(dmDeliveries.status, 'pending')));
  message.ack();
}
