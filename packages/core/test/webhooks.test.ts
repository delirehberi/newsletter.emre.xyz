import { describe, it, expect } from 'vitest';
import { generateWebhookSignature, verifyWebhookSignature } from '../src/webhooks/signer';
import {
  evaluateWebhookRetry,
  MAX_WEBHOOK_ATTEMPTS,
  MAX_WEBHOOK_CONSECUTIVE_FAILURES,
} from '../src/webhooks/backoff';
import {
  createWebhookEnvelope,
  DEFAULT_WEBHOOK_EVENTS,
  isValidWebhookEvent,
} from '../src/webhooks/events';

describe('Outgoing Webhook Engine', () => {
  const sampleSecret = 'whsec_abcdef1234567890abcdef1234567890';
  const samplePayload = JSON.stringify({ event: 'newsletter.generated', issueTitle: 'Weekly #42' });

  describe('HMAC-SHA256 Signing & Verification', () => {
    it('generates and verifies valid webhook signature', async () => {
      const now = Math.floor(Date.now() / 1000);
      const signatureHeader = await generateWebhookSignature(samplePayload, sampleSecret, now);

      expect(signatureHeader).toContain(`t=${now},v1=`);

      const isValid = await verifyWebhookSignature(samplePayload, signatureHeader, sampleSecret);
      expect(isValid).toBe(true);
    });

    it('rejects tampered payload', async () => {
      const signatureHeader = await generateWebhookSignature(samplePayload, sampleSecret);
      const tamperedPayload = JSON.stringify({ event: 'newsletter.generated', issueTitle: 'Tampered Title' });

      const isValid = await verifyWebhookSignature(tamperedPayload, signatureHeader, sampleSecret);
      expect(isValid).toBe(false);
    });

    it('rejects incorrect secret key', async () => {
      const signatureHeader = await generateWebhookSignature(samplePayload, sampleSecret);
      const isValid = await verifyWebhookSignature(samplePayload, signatureHeader, 'wrong_secret');
      expect(isValid).toBe(false);
    });

    it('rejects expired timestamp (replay attack defense)', async () => {
      const oldTimestamp = Math.floor(Date.now() / 1000) - 600; // 10 minutes ago
      const signatureHeader = await generateWebhookSignature(samplePayload, sampleSecret, oldTimestamp);

      // Default tolerance is 300s
      const isValid = await verifyWebhookSignature(samplePayload, signatureHeader, sampleSecret, 300);
      expect(isValid).toBe(false);
    });
  });

  describe('Exponential Backoff Calculation', () => {
    it('calculates scheduled delays for attempts 1 through 4', () => {
      const now = 1700000000;

      // Current attempt count 0 -> Next attempt 1 (Immediate: 0s delay)
      const attempt1 = evaluateWebhookRetry(0, now);
      expect(attempt1.shouldRetry).toBe(true);
      expect(attempt1.nextAttemptNumber).toBe(1);
      expect(attempt1.delaySeconds).toBe(0);
      expect(attempt1.nextScheduledAt).toBe(now);

      // Current attempt count 1 -> Next attempt 2 (+60s)
      const attempt2 = evaluateWebhookRetry(1, now);
      expect(attempt2.shouldRetry).toBe(true);
      expect(attempt2.nextAttemptNumber).toBe(2);
      expect(attempt2.delaySeconds).toBe(60);
      expect(attempt2.nextScheduledAt).toBe(now + 60);

      // Current attempt count 2 -> Next attempt 3 (+300s)
      const attempt3 = evaluateWebhookRetry(2, now);
      expect(attempt3.shouldRetry).toBe(true);
      expect(attempt3.nextAttemptNumber).toBe(3);
      expect(attempt3.delaySeconds).toBe(300);
      expect(attempt3.nextScheduledAt).toBe(now + 300);

      // Current attempt count 3 -> Next attempt 4 (+900s)
      const attempt4 = evaluateWebhookRetry(3, now);
      expect(attempt4.shouldRetry).toBe(true);
      expect(attempt4.nextAttemptNumber).toBe(4);
      expect(attempt4.delaySeconds).toBe(900);
      expect(attempt4.nextScheduledAt).toBe(now + 900);

      // Current attempt count 4 -> No more retries (Max reached)
      const attempt5 = evaluateWebhookRetry(MAX_WEBHOOK_ATTEMPTS, now);
      expect(attempt5.shouldRetry).toBe(false);
      expect(attempt5.nextAttemptNumber).toBe(5);
      expect(MAX_WEBHOOK_CONSECUTIVE_FAILURES).toBe(5);
    });
  });

  describe('Webhook Payload Envelopes & Event Validation', () => {
    it('creates compliant webhook envelopes including test.ping', () => {
      const envelope = createWebhookEnvelope('newsletter.generated', { issueId: 'iss_123' }, 'del_custom_1', 1700000000);
      expect(envelope.id).toBe('del_custom_1');
      expect(envelope.event).toBe('newsletter.generated');
      expect(envelope.timestamp).toBe(1700000000);
      expect(envelope.data.issueId).toBe('iss_123');

      const pingEnvelope = createWebhookEnvelope('test.ping', { webhookId: 'wh_1' }, 'del_ping_1', 1700000000);
      expect(pingEnvelope.event).toBe('test.ping');
    });

    it('Security: validates webhook event names against WebhookEventType catalog', () => {
      for (const ev of DEFAULT_WEBHOOK_EVENTS) {
        expect(isValidWebhookEvent(ev)).toBe(true);
      }
      expect(isValidWebhookEvent('test.ping')).toBe(true);
      expect(isValidWebhookEvent('*')).toBe(true);
      expect(isValidWebhookEvent('*', false)).toBe(false);
      expect(isValidWebhookEvent('invalid.event')).toBe(false);
      expect(isValidWebhookEvent('')).toBe(false);
      expect(isValidWebhookEvent(123)).toBe(false);
    });
  });
});
