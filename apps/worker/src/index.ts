import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createDb } from '@nostr-newsletter/db';
import type { Bindings, Variables, ApiResponse, EmailJobMessage, WebhookJobMessage, DmJobMessage } from './types';

// Routers
import { authRouter } from './routes/auth';
import { nostrRouter } from './routes/nostr';
import { newslettersRouter } from './routes/newsletters';
import { templatesRouter } from './routes/templates';
import { dmRouter } from './routes/dm';
import { contactsRouter } from './routes/contacts';
import { campaignsRouter } from './routes/campaigns';
import { billingRouter } from './routes/billing';
import { subscriptionsRouter } from './routes/subscriptions';
import { providersRouter } from './routes/providers';
import { aiProviderRouter } from './routes/ai-provider';
import { webhooksRouter } from './routes/webhooks';
import { publicRouter } from './routes/public';

// Background dispatcher & queue consumers
import { runHourlyCampaignDispatcher } from './cron/dispatcher';
import { processEmailQueueBatch } from './queue/email-consumer';
import { processWebhookQueueBatch } from './queue/webhook-consumer';
import { processDmQueueBatch } from './queue/dm-consumer';
import { sweepExpiredSecurityRows } from './cron/maintenance';
import { requestIdMiddleware, REQUEST_ID_HEADER } from './middleware/request-id';

const EMAIL_QUEUE_NAME = 'nostr-newsletter-email-queue';
const WEBHOOK_QUEUE_NAME = 'nostr-newsletter-webhook-queue';
const DM_QUEUE_NAME = 'nostr-newsletter-dm-queue';

export * from './types';

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();

// Request ID first, so every response (including CORS preflights and errors) carries one
app.use('*', requestIdMiddleware);

// Enable CORS for dashboard frontend
app.use('*', cors({
  origin: '*',
  allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'X-Nostr-Newsletter-Signature'],
  exposeHeaders: [REQUEST_ID_HEADER],
}));

// Standard HTTP Security Headers Middleware
app.use('*', async (c, next) => {
  await next();
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  c.header('Permissions-Policy', 'accelerometer=(), camera=(), microphone=(), geolocation=()');
  c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
});

// Database injection middleware
app.use('*', async (c, next) => {
  if ((c.env as any)?.__mockDb) {
    c.set('db', (c.env as any).__mockDb);
  } else if (c.env.DB) {
    c.set('db', createDb(c.env.DB));
  }
  await next();
});

// Health check endpoint
app.get('/health', (c) => {
  return c.json({
    status: 'ok',
    service: 'nostr-newsletter-worker',
    timestamp: Date.now(),
    version: '0.1.0',
  });
});

// Root route
app.get('/', (c) => {
  return c.json({
    message: 'Nostr Newsletter SaaS Edge API',
    docs: 'https://github.com/delirehberi/nostr-newsletter',
    version: '0.1.0',
    timestamp: Date.now(),
  });
});

// Mount Subsystem API Routers
app.route('/api/auth', authRouter);
app.route('/api/nostr', nostrRouter);
app.route('/api/newsletters', newslettersRouter);
app.route('/api/templates', templatesRouter);
app.route('/api/contacts', contactsRouter);
app.route('/api/dm', dmRouter);
app.route('/api/campaigns', campaignsRouter);
app.route('/api/billing', billingRouter);
app.route('/api/subscriptions', subscriptionsRouter);
app.route('/api/providers', providersRouter);
app.route('/api/ai-provider', aiProviderRouter);
app.route('/api/webhooks', webhooksRouter);
app.route('/api/public', publicRouter);

// Global 404 Handler
app.notFound((c) => {
  return c.json<ApiResponse>(
    {
      success: false,
      error: `Endpoint not found: ${c.req.method} ${c.req.path}`,
      timestamp: Date.now(),
    },
    404
  );
});

// Global Error Handler
// Internal error details go to the log only; the client gets the request ID to report.
app.onError((err, c) => {
  const requestId = c.get('requestId');
  console.error(`[UnhandledError] requestId=${requestId} ${c.req.method} ${c.req.path}: ${err.message}`, err.stack);
  return c.json<ApiResponse>(
    {
      success: false,
      error: 'Internal Server Error',
      requestId,
      timestamp: Date.now(),
    },
    500
  );
});

export default {
  fetch: app.fetch,

  // Scheduled Cron Handler (every 15 minutes) that dispatches campaign batches whose target time has passed.
  // Awaited directly (not via waitUntil) so a failure marks the cron run as failed.
  async scheduled(event: ScheduledEvent, env: Bindings, _ctx: ExecutionContext): Promise<void> {
    if (!env.DB) {
      throw new Error('[Cron] D1 database binding not available in scheduled execution');
    }
    const db = createDb(env.DB);
    const result = await runHourlyCampaignDispatcher(db, env, event.scheduledTime);
    console.log(
      `[Cron] Campaign dispatcher finished. Batches: ${result.dispatchedBatches}, Messages: ${result.enqueuedMessages}`
    );
    await sweepExpiredSecurityRows(db, Math.floor(event.scheduledTime / 1000));
  },

  // Queue Consumer Handler for email sending and outgoing webhooks.
  // Awaited directly: the runtime treats the batch as handled when this returns, and the consumers
  // ack or retry each message before that.
  async queue(batch: MessageBatch<unknown>, env: Bindings, _ctx: ExecutionContext): Promise<void> {
    if (!env.DB) {
      // Throwing retries the whole batch instead of implicitly acknowledging it.
      throw new Error('[Queue] D1 database binding not available in queue consumer');
    }
    const db = createDb(env.DB);

    if (batch.queue === EMAIL_QUEUE_NAME) {
      await processEmailQueueBatch(batch as MessageBatch<EmailJobMessage>, db, env);
    } else if (batch.queue === WEBHOOK_QUEUE_NAME) {
      await processWebhookQueueBatch(batch as MessageBatch<WebhookJobMessage>, db, env);
    } else if (batch.queue === DM_QUEUE_NAME) {
      await processDmQueueBatch(batch as MessageBatch<DmJobMessage>, db, env);
    } else {
      console.error(`[Queue] Unknown queue received: ${batch.queue}`);
      batch.retryAll();
    }
  },
};
