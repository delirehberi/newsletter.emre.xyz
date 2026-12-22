/**
 * @nostr-newsletter/core
 * Core Domain Logic, Cryptography, Ingestion, AI Synthesis, Billing, Email, and Webhooks
 */

// Nostr Protocol Engine
export { generateSecretKey, getPublicKey, finalizeEvent, verifyEvent, nip19 } from 'nostr-tools';
export * from './nostr/nip19';
export * from './nostr/nip65';
export * from './nostr/nip98';
export * from './nostr/nip05';
export * from './nostr/nip46';
export * from './nostr/nip23';
export * from './nostr/publisher';
export * from './nostr/parsers/profile';
export * from './nostr/parsers/note';
export * from './nostr/parsers/article';
export * from './nostr/parsers/video';
export * from './nostr/parsers/zaps';
export * from './nostr/parsers/highlight';
export * from './nostr/parsers/calendar';
export * from './nostr/parsers/livestream';
export * from './nostr/parsers/sets';
export * from './nostr/parsers/poll';
export * from './nostr/parsers/git';
export * from './nostr/parsers/lists';
export * from './nostr/parsers/formstr';
export * from './nostr/dm';
export * from './nostr/dm-relays';
export * from './nostr/dm-rate-limit';
export * from './nostr/ingestion';
export * from './nostr/fetcher';
export * from './nostr/event-cache';
export * from './nostr/browser-fetcher';

// AI Synthesis Engine (Google Gemini)
export * from './ai/models';
export * from './ai/schemas';
export * from './ai/prompts';
export * from './ai/synthesizer';
export * from './ai/openai-compatible';
export * from './ai/synthesis-input';

// Bitcoin Lightning & NWC Credit Engine
export * from './billing/lightning';
export * from './billing/nwc';
export * from './billing/ledger';
export * from './billing/subscriptions';

// Email Provider Drivers
export * from './email/types';
export * from './email/drivers/cloudflare';
export * from './email/drivers/resend';
export * from './email/drivers/mailchimp';
export * from './email/factory';
export * from './email/validation';
export * from './email/subscription';
export * from './email/unsubscribe';

// Outgoing Webhook Engine
export * from './webhooks/signer';
export * from './webhooks/backoff';
export * from './webhooks/events';
export * from './webhooks/ssrf';

// Security & Cryptography Utilities
export * from './security/aes';
export * from './security/origin';
export * from './security/turnstile';

// Timezone Engine
export * from './timezone/buckets';
