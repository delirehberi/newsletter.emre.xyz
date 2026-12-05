import { describe, it, expect } from 'vitest';
import {
  generateSubscriptionToken,
  buildConfirmationUrl,
  isTokenExpired,
  DEFAULT_OPT_IN_EXPIRATION_SECONDS,
} from '../src/email/subscription';

describe('Subscription Helpers', () => {
  it('generates unique 64-char hex cryptographically secure tokens', () => {
    const token1 = generateSubscriptionToken();
    const token2 = generateSubscriptionToken();

    expect(token1).toHaveLength(64);
    expect(token2).toHaveLength(64);
    expect(token1).toMatch(/^[0-9a-f]{64}$/);
    expect(token1).not.toBe(token2);
  });

  it('builds valid confirmation URLs with search params', () => {
    const url = buildConfirmationUrl('https://newsletter.example.com/', 'token123');
    expect(url).toBe('https://newsletter.example.com/api/public/confirm-subscription?token=token123');
  });

  it('correctly calculates token expiration', () => {
    const now = 1700000000;
    const future = now + 3600;
    const past = now - 100;

    expect(isTokenExpired(future, now)).toBe(false);
    expect(isTokenExpired(past, now)).toBe(true);
    expect(isTokenExpired(now, now)).toBe(true);
    expect(DEFAULT_OPT_IN_EXPIRATION_SECONDS).toBe(172800); // 48 hours
  });
});
