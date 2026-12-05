import { describe, it, expect, vi } from 'vitest';
import {
  createNip98Header,
  verifyWebhookSignature,
  signUnsubscribeToken,
  MAX_WEBHOOK_ATTEMPTS,
  MAX_WEBHOOK_CONSECUTIVE_FAILURES,
} from '@nostr-newsletter/core';
import {
  webhooks,
  webhookDeliveries,
  contacts,
  subscriptionConfirmations,
  eq,
} from '@nostr-newsletter/db';
import worker from '../src/index';
import { processWebhookQueueBatch } from '../src/queue/webhook-consumer';
import { processEmailJob } from '../src/queue/email-consumer';
import { enqueueWebhookEvent } from '../src/webhooks/dispatcher';
import {
  MASKED_WEBHOOK_SECRET,
  isEncryptedSecretPayload,
  decryptWebhookSecret,
  getAppSecret,
} from '../src/middleware/encryption';
import { payloadHash } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import { insertRow } from './helpers/sqlite-d1';
import type { WebhookJobMessage } from '../src/types';

describe('Security: Webhook Secret Encryption at Rest & Delivery Hardening', () => {
  it('Security: encrypts webhook signing secrets at rest in D1 and masks secrets on GET and PUT', async () => {
    const h = createRouteHarness();
    const ctx = {} as ExecutionContext;

    const createUrl = 'http://localhost/api/webhooks';
    const createBody = JSON.stringify({
      url: 'https://hooks.example.com/nostr',
      description: 'Production webhook',
      events: ['campaign.completed', 'subscriber.created'],
    });
    const createAuth = createNip98Header(createUrl, 'POST', h.secretKey, payloadHash(createBody));
    const createRes = await worker.fetch(
      new Request(createUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: createAuth,
        },
        body: createBody,
      }),
      h.env,
      ctx
    );

    expect(createRes.status).toBe(200);
    const createJson = (await createRes.json()) as {
      success: boolean;
      data: { id: string; secret: string; url: string };
    };
    expect(createJson.success).toBe(true);
    const returnedPlaintextSecret = createJson.data.secret;
    expect(returnedPlaintextSecret).toMatch(/^[0-9a-f]{64}$/);

    // Verify stored row in D1 is encrypted with AES-256-GCM (not plaintext)
    const storedRow = await h.db.query.webhooks.findFirst({
      where: eq(webhooks.id, createJson.data.id),
    });
    expect(storedRow).toBeDefined();
    expect(storedRow!.secret).not.toBe(returnedPlaintextSecret);
    expect(isEncryptedSecretPayload(storedRow!.secret)).toBe(true);

    // Round-trip decrypt matches the one-time secret returned on POST
    const decrypted = await decryptWebhookSecret(storedRow!.secret, h.env.APP_SECRET, h.env.ENVIRONMENT);
    expect(decrypted).toBe(returnedPlaintextSecret);

    // GET /api/webhooks must return masked secret
    const listUrl = 'http://localhost/api/webhooks';
    const listAuth = createNip98Header(listUrl, 'GET', h.secretKey);
    const listRes = await worker.fetch(
      new Request(listUrl, {
        method: 'GET',
        headers: { Authorization: listAuth },
      }),
      h.env,
      ctx
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      success: boolean;
      data: Array<{ id: string; secret: string }>;
    };
    expect(listJson.data).toHaveLength(1);
    expect(listJson.data[0]?.secret).toBe(MASKED_WEBHOOK_SECRET);

    // PUT /api/webhooks/:id must also return masked secret
    const updateUrl = `http://localhost/api/webhooks/${createJson.data.id}`;
    const updateBody = JSON.stringify({ description: 'Updated description' });
    const updateAuth = createNip98Header(updateUrl, 'PUT', h.secretKey, payloadHash(updateBody));
    const updateRes = await worker.fetch(
      new Request(updateUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: updateAuth,
        },
        body: updateBody,
      }),
      h.env,
      ctx
    );
    expect(updateRes.status).toBe(200);
    const updateJson = (await updateRes.json()) as {
      success: boolean;
      data: { id: string; secret: string; description: string };
    };
    expect(updateJson.data.secret).toBe(MASKED_WEBHOOK_SECRET);
    expect(updateJson.data.description).toBe('Updated description');
  });

  it('Security: webhook queue consumer decrypts encrypted secret before signing outgoing payload', async () => {
    const h = createRouteHarness();
    const ctx = {} as ExecutionContext;

    const createUrl = 'http://localhost/api/webhooks';
    const createBody = JSON.stringify({
      url: 'https://hooks.example.com/nostr',
      events: ['campaign.completed'],
    });
    const createAuth = createNip98Header(createUrl, 'POST', h.secretKey, payloadHash(createBody));
    const createRes = await worker.fetch(
      new Request(createUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: createAuth,
        },
        body: createBody,
      }),
      h.env,
      ctx
    );
    const createJson = (await createRes.json()) as {
      data: { id: string; secret: string };
    };
    const plaintextSecret = createJson.data.secret;

    let capturedSignature = '';
    let capturedBody = '';
    let capturedRedirect: RequestRedirect | undefined;
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      capturedSignature = headers['X-Nostr-Newsletter-Signature'] || '';
      capturedBody = String(init?.body || '');
      capturedRedirect = init?.redirect;
      return {
        ok: true,
        status: 200,
        text: async () => 'OK',
      };
    });

    try {
      const ackFn = vi.fn();
      const batch: MessageBatch<WebhookJobMessage> = {
        queue: 'nostr-newsletter-webhook-queue',
        messages: [
          {
            id: 'msg_enc_1',
            timestamp: new Date(),
            attempts: 1,
            body: {
              webhookId: createJson.data.id,
              userId: h.userId,
              event: 'campaign.completed',
              payload: {
                id: 'del_enc_1',
                event: 'campaign.completed',
                timestamp: Math.floor(Date.now() / 1000),
                data: { campaignId: 'camp_1' },
              },
              attempt: 1,
              deliveryId: 'del_enc_1',
            },
            ack: ackFn,
            retry: vi.fn(),
          },
        ],
        ackAll: vi.fn(),
        retryAll: vi.fn(),
      };

      await processWebhookQueueBatch(batch, h.db, h.env);
      expect(ackFn).toHaveBeenCalledOnce();
      expect(capturedRedirect).toBe('manual');
      expect(capturedSignature).toContain('v1=');

      const valid = await verifyWebhookSignature(capturedBody, capturedSignature, plaintextSecret);
      expect(valid).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('Security: rejects invalid or empty webhook event names on POST and PUT with HTTP 400', async () => {
    const h = createRouteHarness();
    const ctx = {} as ExecutionContext;
    const createUrl = 'http://localhost/api/webhooks';

    // Invalid event name on POST
    const badCreateBody = JSON.stringify({
      url: 'https://hooks.example.com/nostr',
      events: ['campaign.completed', 'evil.arbitrary.event'],
    });
    const badCreateRes = await worker.fetch(
      new Request(createUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: createNip98Header(createUrl, 'POST', h.secretKey, payloadHash(badCreateBody)),
        },
        body: badCreateBody,
      }),
      h.env,
      ctx
    );
    expect(badCreateRes.status).toBe(400);

    // Empty events array on POST
    const emptyCreateBody = JSON.stringify({
      url: 'https://hooks.example.com/nostr',
      events: [],
    });
    const emptyCreateRes = await worker.fetch(
      new Request(createUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: createNip98Header(createUrl, 'POST', h.secretKey, payloadHash(emptyCreateBody)),
        },
        body: emptyCreateBody,
      }),
      h.env,
      ctx
    );
    expect(emptyCreateRes.status).toBe(400);

    // Valid creation, then invalid event on PUT
    const validBody = JSON.stringify({
      url: 'https://hooks.example.com/nostr',
      events: ['subscriber.created'],
    });
    const validRes = await worker.fetch(
      new Request(createUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: createNip98Header(createUrl, 'POST', h.secretKey, payloadHash(validBody)),
        },
        body: validBody,
      }),
      h.env,
      ctx
    );
    expect(validRes.status).toBe(200);
    const created = (await validRes.json()) as { data: { id: string } };

    const putUrl = `http://localhost/api/webhooks/${created.data.id}`;
    const badPutBody = JSON.stringify({ events: ['unknown.topic'] });
    const badPutRes = await worker.fetch(
      new Request(putUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: createNip98Header(putUrl, 'PUT', h.secretKey, payloadHash(badPutBody)),
        },
        body: badPutBody,
      }),
      h.env,
      ctx
    );
    expect(badPutRes.status).toBe(400);
  });

  it('Security: rejects 3xx redirect responses and schedules retry via runtime message.attempts', async () => {
    const h = createRouteHarness();
    const ctx = {} as ExecutionContext;

    const createUrl = 'http://localhost/api/webhooks';
    const createBody = JSON.stringify({
      url: 'https://hooks.example.com/nostr',
      events: ['campaign.completed'],
    });
    const createRes = await worker.fetch(
      new Request(createUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: createNip98Header(createUrl, 'POST', h.secretKey, payloadHash(createBody)),
        },
        body: createBody,
      }),
      h.env,
      ctx
    );
    const { data: wh } = (await createRes.json()) as { data: { id: string } };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 302,
      text: async () => 'Redirecting to internal host',
    });

    try {
      const ackFn = vi.fn();
      const retryFn = vi.fn();
      const batch: MessageBatch<WebhookJobMessage> = {
        queue: 'nostr-newsletter-webhook-queue',
        messages: [
          {
            id: 'msg_redir_1',
            timestamp: new Date(),
            attempts: 1,
            body: {
              webhookId: wh.id,
              userId: h.userId,
              event: 'campaign.completed',
              payload: {
                id: 'del_redir_1',
                event: 'campaign.completed',
                timestamp: Math.floor(Date.now() / 1000),
                data: {},
              },
              attempt: 1,
              deliveryId: 'del_redir_1',
            },
            ack: ackFn,
            retry: retryFn,
          },
        ],
        ackAll: vi.fn(),
        retryAll: vi.fn(),
      };

      await processWebhookQueueBatch(batch, h.db, h.env);
      expect(ackFn).not.toHaveBeenCalled();
      expect(retryFn).toHaveBeenCalledWith({ delaySeconds: 60 });

      const delivery = await h.db.query.webhookDeliveries.findFirst({
        where: eq(webhookDeliveries.deliveryId, 'del_redir_1'),
      });
      expect(delivery?.status).toBe('retrying');
      expect(delivery?.statusCode).toBe(302);
      expect(delivery?.responseBody).toContain('Redirect responses are not allowed');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('Security: marks delivery failed when runtime message.attempts reaches MAX_WEBHOOK_ATTEMPTS and auto-disables webhook after MAX_WEBHOOK_CONSECUTIVE_FAILURES', async () => {
    const h = createRouteHarness();
    const ctx = {} as ExecutionContext;

    const createUrl = 'http://localhost/api/webhooks';
    const createBody = JSON.stringify({
      url: 'https://hooks.example.com/nostr',
      events: ['campaign.completed'],
    });
    const createRes = await worker.fetch(
      new Request(createUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: createNip98Header(createUrl, 'POST', h.secretKey, payloadHash(createBody)),
        },
        body: createBody,
      }),
      h.env,
      ctx
    );
    const { data: wh } = (await createRes.json()) as { data: { id: string } };

    // Pre-seed failureCount to MAX_WEBHOOK_CONSECUTIVE_FAILURES - 1 (4) so the next exhausted delivery auto-disables it
    await h.db
      .update(webhooks)
      .set({ failureCount: MAX_WEBHOOK_CONSECUTIVE_FAILURES - 1 })
      .where(eq(webhooks.id, wh.id));

    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      text: async () => 'Service Unavailable',
    });

    try {
      const ackFn = vi.fn();
      const retryFn = vi.fn();
      // Even though job.attempt is still 1 (original message body), runtime message.attempts is MAX_WEBHOOK_ATTEMPTS (4)
      const batch: MessageBatch<WebhookJobMessage> = {
        queue: 'nostr-newsletter-webhook-queue',
        messages: [
          {
            id: 'msg_exhaust_1',
            timestamp: new Date(),
            attempts: MAX_WEBHOOK_ATTEMPTS,
            body: {
              webhookId: wh.id,
              userId: h.userId,
              event: 'campaign.completed',
              payload: {
                id: 'del_exhaust_1',
                event: 'campaign.completed',
                timestamp: Math.floor(Date.now() / 1000),
                data: {},
              },
              attempt: 1,
              deliveryId: 'del_exhaust_1',
            },
            ack: ackFn,
            retry: retryFn,
          },
        ],
        ackAll: vi.fn(),
        retryAll: vi.fn(),
      };

      await processWebhookQueueBatch(batch, h.db, h.env);
      expect(retryFn).not.toHaveBeenCalled();
      expect(ackFn).toHaveBeenCalledOnce();

      const delivery = await h.db.query.webhookDeliveries.findFirst({
        where: eq(webhookDeliveries.deliveryId, 'del_exhaust_1'),
      });
      expect(delivery?.status).toBe('failed');
      expect(delivery?.attempt).toBe(MAX_WEBHOOK_ATTEMPTS);

      const updatedWebhook = await h.db.query.webhooks.findFirst({
        where: eq(webhooks.id, wh.id),
      });
      expect(updatedWebhook?.failureCount).toBe(MAX_WEBHOOK_CONSECUTIVE_FAILURES);
      expect(updatedWebhook?.isActive).toBe(false);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('emits test.ping, subscriber.created, subscriber.unsubscribed, and email.bounced webhook events through the shared helper', async () => {
    const h = createRouteHarness();
    const ctx = {} as ExecutionContext;
    const sentJobs: WebhookJobMessage[] = [];
    h.env.WEBHOOK_QUEUE = {
      send: vi.fn().mockImplementation(async (msg: WebhookJobMessage) => {
        sentJobs.push(msg);
      }),
    } as unknown as Queue<WebhookJobMessage>;

    // Register a webhook subscribed to all lifecycle events
    const createUrl = 'http://localhost/api/webhooks';
    const createBody = JSON.stringify({
      url: 'https://hooks.example.com/nostr',
      events: [
        'subscriber.created',
        'subscriber.unsubscribed',
        'email.bounced',
        'newsletter.generated',
        'test.ping',
      ],
    });
    const createRes = await worker.fetch(
      new Request(createUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: createNip98Header(createUrl, 'POST', h.secretKey, payloadHash(createBody)),
        },
        body: createBody,
      }),
      h.env,
      ctx
    );
    const { data: wh } = (await createRes.json()) as { data: { id: string } };

    // 1. Test Ping endpoint uses 'test.ping' envelope event type
    const testPingUrl = `http://localhost/api/webhooks/${wh.id}/test`;
    const testPingRes = await worker.fetch(
      new Request(testPingUrl, {
        method: 'POST',
        headers: {
          Authorization: createNip98Header(testPingUrl, 'POST', h.secretKey),
        },
      }),
      h.env,
      ctx
    );
    expect(testPingRes.status).toBe(200);
    expect(sentJobs.at(-1)?.event).toBe('test.ping');
    expect(sentJobs.at(-1)?.payload.event).toBe('test.ping');

    // 2. POST /api/contacts emits subscriber.created
    const contactsUrl = 'http://localhost/api/contacts';
    const contactBody = JSON.stringify({
      email: 'alice@example.com',
      name: 'Alice',
      timezone: 'UTC',
    });
    const contactRes = await worker.fetch(
      new Request(contactsUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: createNip98Header(contactsUrl, 'POST', h.secretKey, payloadHash(contactBody)),
        },
        body: contactBody,
      }),
      h.env,
      ctx
    );
    expect(contactRes.status).toBe(200);
    const createdContact = (await contactRes.json()) as { data: { id: string } };
    expect(sentJobs.at(-1)?.event).toBe('subscriber.created');
    expect(sentJobs.at(-1)?.payload.data.email).toBe('alice@example.com');

    // 3. Double Opt-In confirmation emits subscriber.created
    const now = Math.floor(Date.now() / 1000);
    const pendingContactId = 'contact_doi_1';
    const token = 'a'.repeat(64);
    await h.db.insert(contacts).values({
      id: pendingContactId,
      userId: h.userId,
      email: 'bob@example.com',
      name: 'Bob',
      timezone: 'UTC',
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    });
    await h.db.insert(subscriptionConfirmations).values({
      id: 'conf_doi_1',
      userId: h.userId,
      contactId: pendingContactId,
      token,
      source: 'web_form',
      expiresAt: now + 3600,
      createdAt: now,
    });

    const confirmRes = await worker.fetch(
      new Request(`http://localhost/api/public/confirm-subscription?token=${token}`, {
        method: 'GET',
      }),
      h.env,
      ctx
    );
    expect(confirmRes.status).toBe(200);
    expect(sentJobs.at(-1)?.event).toBe('subscriber.created');
    expect(sentJobs.at(-1)?.payload.data.email).toBe('bob@example.com');

    // 4. POST /api/public/unsubscribe emits subscriber.unsubscribed
    const secret = getAppSecret(h.env.APP_SECRET, h.env.ENVIRONMENT);
    const unsubSig = await signUnsubscribeToken(pendingContactId, null, secret);
    const unsubRes = await worker.fetch(
      new Request(`http://localhost/api/public/unsubscribe?id=${pendingContactId}&sig=${unsubSig}`, {
        method: 'POST',
      }),
      h.env,
      ctx
    );
    expect(unsubRes.status).toBe(200);
    expect(sentJobs.at(-1)?.event).toBe('subscriber.unsubscribed');
    expect(sentJobs.at(-1)?.payload.data.contactId).toBe(pendingContactId);

    // 5. PUT /api/contacts/:id marking contact as bounced emits email.bounced
    const bounceUrl = `http://localhost/api/contacts/${createdContact.data.id}`;
    const bounceBody = JSON.stringify({ status: 'bounced' });
    const bounceRes = await worker.fetch(
      new Request(bounceUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: createNip98Header(bounceUrl, 'PUT', h.secretKey, payloadHash(bounceBody)),
        },
        body: bounceBody,
      }),
      h.env,
      ctx
    );
    expect(bounceRes.status).toBe(200);
    expect(sentJobs.at(-1)?.event).toBe('email.bounced');
    expect(sentJobs.at(-1)?.payload.data.contactId).toBe(createdContact.data.id);

    // 6. Email consumer delivery failure emits email.bounced
    insertRow(h.d1, 'newsletters', {
      id: 'nl_bounce_1',
      user_id: h.userId,
      title: 'Issue 1',
      edition_number: 1,
      target_language: 'en',
      model_tier: 'gemini-3.8-flash',
      source_pubkeys: JSON.stringify([h.pubkey]),
      source_date_range_start: now - 86400,
      source_date_range_end: now,
      extracted_items_count: 1,
      structured_content: '{}',
      html_content: '<p>Hello <a href="{{UNSUBSCRIBE_URL}}">Unsub</a></p>',
      status: 'ready',
      created_at: now,
      updated_at: now,
    });
    insertRow(h.d1, 'templates', {
      id: 'tpl_bounce_1',
      user_id: h.userId,
      name: 'Default',
      slug: 'atelier-magazine',
      html_layout: '<p>{{CONTENT}}</p>',
      css_styles: '',
      is_system: 1,
      created_at: now,
      updated_at: now,
    });
    insertRow(h.d1, 'contacts', {
      id: 'contact_bounce_2',
      user_id: h.userId,
      email: 'charlie@example.com',
      timezone: 'UTC',
      status: 'subscribed',
      created_at: now,
      updated_at: now,
    });
    insertRow(h.d1, 'campaigns', {
      id: 'camp_bounce_1',
      user_id: h.userId,
      newsletter_id: 'nl_bounce_1',
      template_id: 'tpl_bounce_1',
      name: 'Bounce Campaign',
      subject: 'Hello',
      from_name: 'Creator',
      from_email: 'creator@example.com',
      target_send_window_hour: 8,
      scheduled_date: '2026-10-19',
      status: 'processing',
      total_recipients: 1,
      sent_count: 0,
      failed_count: 0,
      bounced_count: 0,
      created_at: now,
      updated_at: now,
    });
    insertRow(h.d1, 'campaign_recipients', {
      id: 'rec_bounce_1',
      campaign_id: 'camp_bounce_1',
      contact_id: 'contact_bounce_2',
      email: 'charlie@example.com',
      status: 'queued',
    });

    h.env.EMAIL = {
      send: vi.fn().mockRejectedValue(new Error('550 5.1.1 Mailbox does not exist')),
    };

    await processEmailJob(
      {
        campaignId: 'camp_bounce_1',
        newsletterId: 'nl_bounce_1',
        templateId: 'tpl_bounce_1',
        userId: h.userId,
        fromEmail: 'creator@example.com',
        fromName: 'Creator',
        subject: 'Hello',
        recipients: [
          {
            recipientId: 'rec_bounce_1',
            contactId: 'contact_bounce_2',
            email: 'charlie@example.com',
            timezone: 'UTC',
          },
        ],
      },
      h.db,
      h.env,
      { secret, publicBaseUrl: 'https://newsletter.example.com' }
    );

    const bounceEvents = sentJobs.filter((j) => j.event === 'email.bounced');
    expect(bounceEvents.length).toBeGreaterThanOrEqual(2);
    expect(bounceEvents.at(-1)?.payload.data.email).toBe('charlie@example.com');

    // 7. Direct enqueueWebhookEvent for newsletter.generated
    const count = await enqueueWebhookEvent(h.db, h.env, h.userId, 'newsletter.generated', {
      newsletterId: 'nl_gen_1',
      title: 'Synthesized Issue',
    });
    expect(count).toBe(1);
    expect(sentJobs.at(-1)?.event).toBe('newsletter.generated');
  });
});
