import { describe, it, expect } from 'vitest';
import {
  getTimezoneBucketInfo,
  calculateEmailDeliveryCost,
  generateWebhookSignature,
  verifyWebhookSignature,
} from '@nostr-newsletter/core';

describe('Background Cron & Queue Mechanics', () => {
  it('calculates recipient timezone offsets and delivery windows', () => {
    const nyc = getTimezoneBucketInfo('America/New_York');
    const tokyo = getTimezoneBucketInfo('Asia/Tokyo');
    const london = getTimezoneBucketInfo('Europe/London');

    expect(nyc.timezone).toBe('America/New_York');
    expect(tokyo.timezone).toBe('Asia/Tokyo');
    expect(london.timezone).toBe('Europe/London');
    expect(typeof nyc.currentLocalHour).toBe('number');
  });

  it('calculates credit costs accurately for batch deliveries', () => {
    expect(calculateEmailDeliveryCost(0)).toBe(0);
    expect(calculateEmailDeliveryCost(25)).toBe(5);
    expect(calculateEmailDeliveryCost(50)).toBe(5);
    expect(calculateEmailDeliveryCost(51)).toBe(10);
    expect(calculateEmailDeliveryCost(500)).toBe(50);
    expect(calculateEmailDeliveryCost(500, true)).toBe(0);
  });

  it('signs and verifies webhook payload with HMAC-SHA256', async () => {
    const payload = JSON.stringify({ event: 'campaign.completed', id: 'evt_123' });
    const secret = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    const sigHeader = await generateWebhookSignature(payload, secret);
    expect(sigHeader).toContain('t=');
    expect(sigHeader).toContain('v1=');

    const isValid = await verifyWebhookSignature(payload, sigHeader, secret, 300);
    expect(isValid).toBe(true);
  });
});
