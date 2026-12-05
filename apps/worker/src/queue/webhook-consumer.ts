import {
  webhooks,
  webhookDeliveries,
  eq,
  and,
} from '@nostr-newsletter/db';
import {
  generateWebhookSignature,
  evaluateWebhookRetry,
  validateWebhookUrl,
  MAX_WEBHOOK_ATTEMPTS,
  MAX_WEBHOOK_CONSECUTIVE_FAILURES,
} from '@nostr-newsletter/core';
import { decryptWebhookSecret } from '../middleware/encryption';
import type { Database } from '@nostr-newsletter/db';
import type { Bindings, WebhookJobMessage } from '../types';

/**
 * WEBHOOK_QUEUE Consumer
 * Dispatches HMAC-SHA256 signed outgoing webhooks with automatic exponential backoff retries.
 */
export async function processWebhookQueueBatch(
  batch: MessageBatch<WebhookJobMessage>,
  db: Database,
  env: Bindings
): Promise<void> {
  for (const message of batch.messages) {
    try {
      await processWebhookMessage(message, db, env);
    } catch (err) {
      // Unexpected failure (e.g. D1): retry so the delivery is not silently dropped.
      console.error(
        `[WebhookConsumer] Delivery ${message.body?.deliveryId} failed unexpectedly; retrying:`,
        (err as Error).message
      );
      message.retry();
    }
  }
}

/**
 * Delivers one webhook message. Acks or schedules a retry itself for delivery outcomes;
 * throws only on unexpected errors, which the batch loop retries.
 */
async function processWebhookMessage(
  message: Message<WebhookJobMessage>,
  db: Database,
  env: Bindings
): Promise<void> {
  const job = message.body;
  const currentAttempt =
    typeof message.attempts === 'number' && message.attempts > 0
      ? message.attempts
      : job.attempt || 1;

  const webhook = await db.query.webhooks.findFirst({
    where: and(eq(webhooks.id, job.webhookId), eq(webhooks.isActive, true)),
  });

  if (!webhook) {
    console.warn(`[WebhookConsumer] Webhook ${job.webhookId} inactive or not found`);
    message.ack();
    return;
  }

  // SSRF validation check
  const ssrfCheck = validateWebhookUrl(webhook.url);
  if (!ssrfCheck.allowed) {
    console.error(`[WebhookConsumer] Blocked dangerous webhook target URL "${webhook.url}": ${ssrfCheck.reason}`);
    message.ack();
    return;
  }

  const signingSecret = await decryptWebhookSecret(webhook.secret, env.APP_SECRET, env.ENVIRONMENT);
  const payloadJson = JSON.stringify(job.payload);
  const signatureHeader = await generateWebhookSignature(payloadJson, signingSecret);
  const startTime = Date.now();
  const now = Math.floor(Date.now() / 1000);

  let statusCode: number | null = null;
  let responseBody: string | null = null;
  let isSuccess = false;

  try {
    const response = await fetch(webhook.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'NostrNewsletter-Webhook/1.0',
        'X-Nostr-Newsletter-Signature': signatureHeader,
        'X-Nostr-Newsletter-Delivery-Id': job.deliveryId,
        'X-Nostr-Newsletter-Event': job.event,
      },
      body: payloadJson,
      redirect: 'manual',
      signal: AbortSignal.timeout(10000), // 10s timeout
    });

    statusCode = response.status;
    if (response.status >= 300 && response.status < 400) {
      responseBody = 'Redirect responses are not allowed for webhook endpoints';
      isSuccess = false;
    } else {
      responseBody = (await response.text().catch(() => ''))?.slice(0, 1000) || null;
      isSuccess = response.ok;
    }
  } catch (err) {
    responseBody = `Error: ${(err as Error).message}`;
    isSuccess = false;
  }

  const durationMs = Date.now() - startTime;

  // Record or update delivery log
  const existingDelivery = await db.query.webhookDeliveries.findFirst({
    where: eq(webhookDeliveries.deliveryId, job.deliveryId),
  });

  if (isSuccess) {
    if (existingDelivery) {
      await db
        .update(webhookDeliveries)
        .set({
          statusCode,
          responseBody,
          durationMs,
          attempt: currentAttempt,
          status: 'success',
          completedAt: now,
        })
        .where(eq(webhookDeliveries.id, existingDelivery.id));
    } else {
      await db.insert(webhookDeliveries).values({
        id: crypto.randomUUID(),
        webhookId: webhook.id,
        userId: webhook.userId,
        event: job.event,
        deliveryId: job.deliveryId,
        payload: payloadJson,
        statusCode,
        responseBody,
        durationMs,
        attempt: currentAttempt,
        maxAttempts: MAX_WEBHOOK_ATTEMPTS,
        status: 'success',
        createdAt: now,
        completedAt: now,
      });
    }

    // Reset failure count on success
    if (webhook.failureCount > 0) {
      await db
        .update(webhooks)
        .set({ failureCount: 0, updatedAt: now })
        .where(eq(webhooks.id, webhook.id));
    }

    message.ack();
  } else {
    // Failed attempt: calculate next retry or mark failed
    const retryEval = evaluateWebhookRetry(currentAttempt, now);

    if (retryEval.shouldRetry) {
      if (existingDelivery) {
        await db
          .update(webhookDeliveries)
          .set({
            statusCode,
            responseBody,
            durationMs,
            attempt: retryEval.nextAttemptNumber,
            nextRetryAt: retryEval.nextScheduledAt,
            status: 'retrying',
          })
          .where(eq(webhookDeliveries.id, existingDelivery.id));
      } else {
        await db.insert(webhookDeliveries).values({
          id: crypto.randomUUID(),
          webhookId: webhook.id,
          userId: webhook.userId,
          event: job.event,
          deliveryId: job.deliveryId,
          payload: payloadJson,
          statusCode,
          responseBody,
          durationMs,
          attempt: currentAttempt,
          maxAttempts: MAX_WEBHOOK_ATTEMPTS,
          nextRetryAt: retryEval.nextScheduledAt,
          status: 'retrying',
          createdAt: now,
        });
      }

      // Retry message with calculated delay
      message.retry({ delaySeconds: retryEval.delaySeconds });
    } else {
      // Exceeded max attempts: mark failed
      if (existingDelivery) {
        await db
          .update(webhookDeliveries)
          .set({
            statusCode,
            responseBody,
            durationMs,
            attempt: currentAttempt,
            status: 'failed',
            completedAt: now,
          })
          .where(eq(webhookDeliveries.id, existingDelivery.id));
      } else {
        await db.insert(webhookDeliveries).values({
          id: crypto.randomUUID(),
          webhookId: webhook.id,
          userId: webhook.userId,
          event: job.event,
          deliveryId: job.deliveryId,
          payload: payloadJson,
          statusCode,
          responseBody,
          durationMs,
          attempt: currentAttempt,
          maxAttempts: MAX_WEBHOOK_ATTEMPTS,
          status: 'failed',
          createdAt: now,
          completedAt: now,
        });
      }

      // Increment webhook failure count and auto-disable after threshold
      const nextFailureCount = webhook.failureCount + 1;
      await db
        .update(webhooks)
        .set({
          failureCount: nextFailureCount,
          isActive: nextFailureCount < MAX_WEBHOOK_CONSECUTIVE_FAILURES,
          updatedAt: now,
        })
        .where(eq(webhooks.id, webhook.id));

      message.ack();
    }
  }
}
