/**
 * Outgoing Webhook Event Catalog & Payload Envelopes
 */

export const WEBHOOK_EVENT_NAMES = [
  'newsletter.generated',
  'campaign.created',
  'campaign.started',
  'campaign.completed',
  'email.sent',
  'email.bounced',
  'subscriber.created',
  'subscriber.unsubscribed',
  'credits.added',
  'credits.low',
  'test.ping',
] as const;

export type WebhookEventName = (typeof WEBHOOK_EVENT_NAMES)[number];
export type WebhookEventType = WebhookEventName;

export const DEFAULT_WEBHOOK_EVENTS: WebhookEventName[] = [
  'campaign.started',
  'campaign.completed',
  'subscriber.created',
  'subscriber.unsubscribed',
  'email.bounced',
];

const WEBHOOK_EVENT_SET: ReadonlySet<string> = new Set<string>(WEBHOOK_EVENT_NAMES);

/**
 * Checks whether an event name is a recognized WebhookEventName (or wildcard '*').
 */
export function isValidWebhookEvent(value: unknown, allowWildcard = true): value is WebhookEventName {
  if (typeof value !== 'string') {
    return false;
  }
  if (allowWildcard && value === '*') {
    return true;
  }
  return WEBHOOK_EVENT_SET.has(value);
}

export interface WebhookEnvelope<T = Record<string, any>> {
  id: string; // Unique delivery / event ID
  event: WebhookEventName;
  timestamp: number;
  data: T;
}

/**
 * Creates a standard webhook delivery payload envelope.
 */
export function createWebhookEnvelope<T extends Record<string, any>>(
  event: WebhookEventName,
  data: T,
  deliveryId?: string,
  timestamp?: number
): WebhookEnvelope<T> {
  return {
    id: deliveryId || `del_${crypto.randomUUID().replace(/-/g, '')}`,
    event,
    timestamp: timestamp || Math.floor(Date.now() / 1000),
    data,
  };
}

