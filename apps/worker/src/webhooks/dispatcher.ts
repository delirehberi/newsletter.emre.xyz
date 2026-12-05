import { webhooks, eq, and, type Database } from '@nostr-newsletter/db';
import { createWebhookEnvelope, type WebhookEventName } from '@nostr-newsletter/core';
import type { Bindings } from '../types';

/**
 * Finds all active webhooks for `userId` subscribed to `event` (or `'*'`) and enqueues
 * a signed delivery job on `env.WEBHOOK_QUEUE`. Returns the number of enqueued jobs.
 */
export async function enqueueWebhookEvent<T extends Record<string, unknown>>(
  db: Database,
  env: Bindings,
  userId: string,
  event: WebhookEventName,
  data: T,
  timestamp?: number
): Promise<number> {
  if (!env?.WEBHOOK_QUEUE || !db?.query?.webhooks?.findMany) {
    return 0;
  }

  let userWebhooks: Awaited<ReturnType<Database['query']['webhooks']['findMany']>> = [];
  try {
    userWebhooks = await db.query.webhooks.findMany({
      where: and(eq(webhooks.userId, userId), eq(webhooks.isActive, true)),
    });
  } catch (err) {
    console.error(`[WebhookDispatcher] Failed to query webhooks for user ${userId}:`, (err as Error).message);
    return 0;
  }

  const now = timestamp ?? Math.floor(Date.now() / 1000);
  let enqueued = 0;

  for (const wh of userWebhooks) {
    let subscribedEvents: string[] = [];
    try {
      const parsed: unknown = JSON.parse(wh.events);
      if (Array.isArray(parsed)) {
        subscribedEvents = parsed.filter((item): item is string => typeof item === 'string');
      }
    } catch {
      subscribedEvents = [];
    }

    if (subscribedEvents.includes(event) || subscribedEvents.includes('*')) {
      const deliveryId = crypto.randomUUID();
      const payload = createWebhookEnvelope(event, data, deliveryId, now);

      try {
        await env.WEBHOOK_QUEUE.send({
          webhookId: wh.id,
          userId,
          event,
          payload,
          attempt: 1,
          deliveryId,
        });
        enqueued++;
      } catch (err) {
        console.error(
          `[WebhookDispatcher] Failed to enqueue ${event} for webhook ${wh.id}:`,
          (err as Error).message
        );
      }
    }
  }

  return enqueued;
}

