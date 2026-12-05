import { describe, it, expect } from 'vitest';
import { renderOptInEmail } from '../templates/opt-in';

describe('Opt-In Email Template Renderer', () => {
  it('renders double opt-in email with proper inlined styles and confirmation URL', () => {
    const rendered = renderOptInEmail({
      newsletterTitle: 'Bitcoin & Nostr Weekly',
      creatorName: 'Alice',
      confirmationUrl: 'https://example.com/api/public/confirm-subscription?token=abcdef123456',
      recipientEmail: 'reader@example.com',
      expiresInHours: 24,
    });

    expect(rendered.subject).toBe('Confirm your subscription to Bitcoin & Nostr Weekly');
    expect(rendered.html).toContain('https://example.com/api/public/confirm-subscription?token=abcdef123456');
    expect(rendered.html).toContain('Bitcoin &amp; Nostr Weekly');
    expect(rendered.html).toContain('reader@example.com');
    expect(rendered.html).toContain('Confirm Subscription');
    expect(rendered.text).toContain('https://example.com/api/public/confirm-subscription?token=abcdef123456');
    expect(rendered.text).toContain('24 hours');
  });

  it('escapes malicious HTML in creator name or title to prevent injection', () => {
    const rendered = renderOptInEmail({
      newsletterTitle: '<script>alert("xss")</script>Newsletter',
      confirmationUrl: 'https://example.com/confirm?token=safe',
      recipientEmail: 'user@test.com',
    });

    expect(rendered.html).not.toContain('<script>');
    expect(rendered.html).toContain('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;Newsletter');
  });
});
