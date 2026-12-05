import { Hono } from 'hono';
import { nip98AuthMiddleware } from '../middleware/auth';
import { webhooks, webhookDeliveries, eq, and, desc } from '@nostr-newsletter/db';
import {
  createWebhookEnvelope,
  validateWebhookUrl,
  DEFAULT_WEBHOOK_EVENTS,
  isValidWebhookEvent,
} from '@nostr-newsletter/core';
import { encryptWithAppSecret, MASKED_WEBHOOK_SECRET } from '../middleware/encryption';
import type { Bindings, Variables, ApiResponse } from '../types';

export const webhooksRouter = new Hono<{ Bindings: Bindings; Variables: Variables }>();

webhooksRouter.use('*', nip98AuthMiddleware);

/**
 * GET /api/webhooks
 * Lists all registered webhook endpoints for the creator (secrets masked).
 */
webhooksRouter.get('/', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');

  const items = await db.query.webhooks.findMany({
    where: eq(webhooks.userId, user.id),
    orderBy: [desc(webhooks.createdAt)],
  });

  const sanitized = items.map((item) => ({
    ...item,
    secret: MASKED_WEBHOOK_SECRET,
  }));

  return c.json<ApiResponse>({
    success: true,
    data: sanitized,
    timestamp: Date.now(),
  });
});

/**
 * POST /api/webhooks
 * Registers a new webhook subscription, encrypts the 32-byte HMAC secret at rest,
 * and returns the plaintext secret only once.
 */
webhooksRouter.post('/', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    url?: string;
    description?: string;
    events?: unknown;
  };

  const ssrfCheck = validateWebhookUrl(body.url || '');
  if (!ssrfCheck.allowed) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: ssrfCheck.reason || 'Webhook URL must be a valid public HTTPS endpoint',
        timestamp: Date.now(),
      },
      400
    );
  }

  let events: string[] = [...DEFAULT_WEBHOOK_EVENTS];
  if (body.events !== undefined) {
    if (
      !Array.isArray(body.events) ||
      body.events.length === 0 ||
      !body.events.every((ev) => isValidWebhookEvent(ev))
    ) {
      return c.json<ApiResponse>(
        {
          success: false,
          error: 'Invalid webhook events: events must be a non-empty array of valid WebhookEventType names',
          timestamp: Date.now(),
        },
        400
      );
    }
    events = Array.from(new Set(body.events));
  }

  // Generate 32-byte hex HMAC secret and encrypt at rest with AES-256-GCM
  const secretBytes = crypto.getRandomValues(new Uint8Array(32));
  const secretHex = Array.from(secretBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const encrypted = await encryptWithAppSecret(secretHex, c.env.APP_SECRET, c.env.ENVIRONMENT);

  const now = Math.floor(Date.now() / 1000);
  const id = crypto.randomUUID();

  const storedWebhook = {
    id,
    userId: user.id,
    url: (body.url || '').trim(),
    secret: encrypted.encryptedPayload,
    description: body.description || null,
    events: JSON.stringify(events),
    isActive: true,
    failureCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  await db.insert(webhooks).values(storedWebhook);

  return c.json<ApiResponse>({
    success: true,
    data: {
      ...storedWebhook,
      // Plaintext secret is returned only once on creation
      secret: secretHex,
    },
    timestamp: Date.now(),
  });
});

/**
 * PUT /api/webhooks/:id
 * Updates webhook target URL, events, or active status.
 */
webhooksRouter.put('/:id', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    url?: string;
    description?: string;
    events?: unknown;
    isActive?: boolean;
  };
  const now = Math.floor(Date.now() / 1000);

  const existing = await db.query.webhooks.findFirst({
    where: and(eq(webhooks.id, id), eq(webhooks.userId, user.id)),
  });

  if (!existing) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Webhook not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  const updates: Partial<typeof existing> = {
    updatedAt: now,
  };

  if (body.url) {
    const ssrfCheck = validateWebhookUrl(body.url);
    if (!ssrfCheck.allowed) {
      return c.json<ApiResponse>(
        {
          success: false,
          error: ssrfCheck.reason || 'Invalid webhook target URL',
          timestamp: Date.now(),
        },
        400
      );
    }
    updates.url = body.url.trim();
  }
  if (body.description !== undefined) updates.description = body.description;
  if (body.events !== undefined) {
    if (
      !Array.isArray(body.events) ||
      body.events.length === 0 ||
      !body.events.every((ev) => isValidWebhookEvent(ev))
    ) {
      return c.json<ApiResponse>(
        {
          success: false,
          error: 'Invalid webhook events: events must be a non-empty array of valid WebhookEventType names',
          timestamp: Date.now(),
        },
        400
      );
    }
    updates.events = JSON.stringify(Array.from(new Set(body.events)));
  }
  if (typeof body.isActive === 'boolean') updates.isActive = body.isActive;

  await db.update(webhooks).set(updates).where(eq(webhooks.id, id));

  const updated = await db.query.webhooks.findFirst({
    where: eq(webhooks.id, id),
  });

  return c.json<ApiResponse>({
    success: true,
    data: updated
      ? {
          ...updated,
          secret: MASKED_WEBHOOK_SECRET,
        }
      : null,
    timestamp: Date.now(),
  });
});

/**
 * DELETE /api/webhooks/:id
 * Deletes a webhook subscription.
 */
webhooksRouter.delete('/:id', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');

  const existing = await db.query.webhooks.findFirst({
    where: and(eq(webhooks.id, id), eq(webhooks.userId, user.id)),
  });

  if (!existing) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Webhook not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  await db.delete(webhooks).where(eq(webhooks.id, id));

  return c.json<ApiResponse>({
    success: true,
    message: 'Webhook deleted successfully',
    timestamp: Date.now(),
  });
});

/**
 * GET /api/webhooks/:id/deliveries
 * Lists delivery audit attempts and HTTP status codes for a webhook.
 */
webhooksRouter.get('/:id/deliveries', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');

  const items = await db.query.webhookDeliveries.findMany({
    where: and(eq(webhookDeliveries.webhookId, id), eq(webhookDeliveries.userId, user.id)),
    orderBy: [desc(webhookDeliveries.createdAt)],
    limit: 50,
  });

  return c.json<ApiResponse>({
    success: true,
    data: items,
    timestamp: Date.now(),
  });
});

/**
 * POST /api/webhooks/:id/test
 * Enqueues a test ping event to the webhook queue.
 */
webhooksRouter.post('/:id/test', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');

  const webhook = await db.query.webhooks.findFirst({
    where: and(eq(webhooks.id, id), eq(webhooks.userId, user.id)),
  });

  if (!webhook) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Webhook not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  const deliveryId = crypto.randomUUID();
  const testPayload = createWebhookEnvelope(
    'test.ping',
    {
      message: 'This is a test webhook event from Nostr Newsletter SaaS.',
      webhookId: webhook.id,
      url: webhook.url,
    },
    deliveryId
  );

  if (c.env.WEBHOOK_QUEUE) {
    await c.env.WEBHOOK_QUEUE.send({
      webhookId: webhook.id,
      userId: user.id,
      event: 'test.ping',
      payload: testPayload,
      attempt: 1,
      deliveryId,
    });
  }

  return c.json<ApiResponse>({
    success: true,
    message: 'Test webhook event enqueued for delivery',
    data: { deliveryId },
    timestamp: Date.now(),
  });
});
