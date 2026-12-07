/**
 * Mailchimp Transactional (Mandrill) Email Driver
 * Dispatches via Mandrill API endpoint https://mandrillapp.com/api/1.0/messages/send.json
 */

import type { EmailProviderDriver, SendPayload, SendResult, VerificationResult } from '../types';
import { sanitizeDisplayName } from '../validation';

const DEFAULT_MANDRILL_FROM_NAME = 'Nostr Newsletter';

export class MailchimpDriver implements EmailProviderDriver {
  readonly name = 'mailchimp' as const;

  constructor(private fetchFn: typeof fetch = fetch) {}

  async verifyCredentials(config: Record<string, string>): Promise<VerificationResult> {
    const apiKey = config.apiKey?.trim();
    if (!apiKey) {
      return { verified: false, message: 'Mailchimp Mandrill API key is missing' };
    }

    try {
      const res = await this.fetchFn('https://mandrillapp.com/api/1.0/users/ping.json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: apiKey }),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return {
          verified: false,
          message: `Mandrill API returned HTTP ${res.status}: ${errText || 'Invalid API key'}`,
        };
      }

      const text = await res.text();
      if (text.includes('PONG') || (text.includes('"status":"error"') === false && text.length > 0)) {
        return { verified: true, message: 'Mailchimp / Mandrill credentials verified successfully' };
      }

      return { verified: false, message: `Mandrill ping failed: ${text}` };
    } catch (err) {
      return {
        verified: false,
        message: `Network error verifying Mailchimp credentials: ${(err as Error).message}`,
      };
    }
  }

  async sendBatch(payload: SendPayload, config: Record<string, string>): Promise<SendResult> {
    const apiKey = config.apiKey?.trim();
    if (!apiKey) {
      throw new Error('Mailchimp Mandrill apiKey is required');
    }

    if (payload.recipients.length === 0) {
      return {
        success: true,
        provider: this.name,
        deliveredCount: 0,
        failedCount: 0,
      };
    }

    const errors: Array<{ email: string; error: string }> = [];
    let deliveredCount = 0;

    const toRecipients = payload.recipients.map((rec) => ({
      email: rec.email,
      name: rec.name || rec.email,
      type: 'to' as const,
    }));

    const message = {
      html: payload.html,
      text: payload.text,
      subject: payload.subject,
      from_email: payload.fromEmail,
      from_name: sanitizeDisplayName(payload.fromName) || DEFAULT_MANDRILL_FROM_NAME,
      to: toRecipients,
      headers: {
        ...(payload.replyTo ? { 'Reply-To': payload.replyTo } : {}),
        ...(payload.headers || {}),
      },
      tags: payload.tags || ['nostr-newsletter'],
    };

    try {
      const res = await this.fetchFn('https://mandrillapp.com/api/1.0/messages/send.json', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          key: apiKey,
          message,
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        for (const rec of payload.recipients) {
          errors.push({ email: rec.email, error: `Mandrill error HTTP ${res.status}: ${errText}` });
        }
      } else {
        const results = (await res.json()) as Array<{
          email: string;
          status: 'sent' | 'queued' | 'scheduled' | 'rejected' | 'invalid';
          reject_reason?: string;
        }>;

        for (const r of results) {
          if (r.status === 'sent' || r.status === 'queued' || r.status === 'scheduled') {
            deliveredCount++;
          } else {
            errors.push({
              email: r.email,
              error: `Mandrill delivery failed: status=${r.status}, reason=${r.reject_reason || 'unknown'}`,
            });
          }
        }
      }
    } catch (err) {
      for (const rec of payload.recipients) {
        errors.push({
          email: rec.email,
          error: (err as Error).message || 'Mailchimp network failure',
        });
      }
    }

    return {
      success: errors.length === 0,
      provider: this.name,
      deliveredCount,
      failedCount: errors.length,
      errors: errors.length > 0 ? errors : undefined,
    };
  }
}
