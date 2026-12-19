import type { Database, User } from '@nostr-newsletter/db';
import type { WebhookEnvelope, CloudflareEmailBinding } from '@nostr-newsletter/core';

export interface Bindings {
  DB: D1Database;
  EMAIL_QUEUE: Queue<EmailJobMessage>;
  WEBHOOK_QUEUE: Queue<WebhookJobMessage>;
  DM_QUEUE: Queue<DmJobMessage>;
  EMAIL?: CloudflareEmailBinding;
  GEMINI_API_KEY?: string;
  APP_SECRET?: string;
  PLATFORM_EMAIL_DOMAIN?: string;
  /** Public origin of the API used in outgoing links, e.g. https://newsletter.emre.xyz */
  PUBLIC_BASE_URL?: string;
  /** Set to "development" only for local runs; enables the dev-only APP_SECRET fallback. */
  ENVIRONMENT?: string;
  /**
   * Comma-separated origins NIP-98 tokens may be signed for besides the request URL's own origin,
   * e.g. when a proxy in front of the Worker changes the host. Forwarded headers are never trusted.
   */
  API_ORIGINS?: string;
  /** Cloudflare Turnstile secret. When set, public subscribe requests must carry a valid token. */
  TURNSTILE_SECRET_KEY?: string;
  /** Cloudflare Turnstile site key served to the embed script and the dashboard. */
  TURNSTILE_SITE_KEY?: string;
}

export interface Variables {
  db: Database;
  user?: User;
  pubkey?: string;
  /** Per-request ID returned in X-Request-Id and included in error logs. */
  requestId: string;
}

export interface EmailJobMessage {
  campaignId: string;
  batchId?: string;
  newsletterId: string;
  templateId: string;
  providerKeyId?: string | null;
  userId: string;
  fromEmail: string;
  fromName: string;
  replyTo?: string | null;
  subject: string;
  recipients: Array<{
    recipientId: string;
    contactId: string;
    email: string;
    name?: string | null;
    timezone: string;
  }>;
}

/** Publish one prepared DM (a `dm_deliveries` row) to one inbox relay. */
export interface DmJobMessage {
  deliveryId: string;
  relay: string;
}

export interface WebhookJobMessage {
  webhookId: string;
  userId: string;
  event: string;
  payload: WebhookEnvelope<any>;
  attempt: number;
  deliveryId: string;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
  /** Set on generic 500 responses so a client can quote it when reporting the error. */
  requestId?: string;
  timestamp: number;
}
