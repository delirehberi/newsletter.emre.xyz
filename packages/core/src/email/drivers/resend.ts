/**
 * Resend Email Driver
 * High-throughput batch sending via https://api.resend.com/emails/batch
 */

import type { EmailProviderDriver, SendPayload, SendResult, VerificationResult } from '../types';
import { formatSenderAddress } from '../validation';

export class ResendDriver implements EmailProviderDriver {
  readonly name = 'resend' as const;

  constructor(private fetchFn: typeof fetch = fetch) {}

  async verifyCredentials(config: Record<string, string>): Promise<VerificationResult> {
    const apiKey = config.apiKey?.trim();
    if (!apiKey) {
      return { verified: false, message: 'Resend API key is missing' };
    }
    if (!apiKey.startsWith('re_')) {
      return { verified: false, message: 'Resend API key format invalid (must start with "re_")' };
    }

    try {
      // 1. Probe /api-keys endpoint (succeeds for Full Access keys)
      const res = await this.fetchFn('https://api.resend.com/api-keys', {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
        },
      });

      if (res.ok) {
        return { verified: true, message: 'Resend API key (Full Access) verified successfully' };
      }

      // If status is 401 Unauthorized, key is definitely invalid
      if (res.status === 401) {
        return { verified: false, message: 'Invalid Resend API key (401 Unauthorized)' };
      }

      // If status is 403 Forbidden, key might have "Sending access" only.
      // Probe an endpoint accessible with sending access.
      if (res.status === 403) {
        const sendProbeRes = await this.fetchFn('https://api.resend.com/emails/00000000-0000-0000-0000-000000000000', {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: 'application/json',
          },
        });

        // Authenticated sending key returns 404 (email not found) or 200 OK.
        if (sendProbeRes.status === 404 || sendProbeRes.status === 200) {
          return { verified: true, message: 'Resend API key (Sending Access) verified successfully' };
        }

        if (sendProbeRes.status === 401) {
          return { verified: false, message: 'Invalid Resend API key (401 Unauthorized)' };
        }

        const errorText = await sendProbeRes.text().catch(() => '');
        return {
          verified: false,
          message: `Resend verification probe returned HTTP ${sendProbeRes.status}: ${errorText || 'Access Denied'}`,
        };
      }

      const errorText = await res.text().catch(() => '');
      return {
        verified: false,
        message: `Resend API returned HTTP ${res.status}: ${errorText || 'Verification failed'}`,
      };
    } catch (err) {
      return {
        verified: false,
        message: `Network error verifying Resend credentials: ${(err as Error).message}`,
      };
    }
  }

  async sendBatch(payload: SendPayload, config: Record<string, string>): Promise<SendResult> {
    const apiKey = config.apiKey?.trim();
    if (!apiKey) {
      throw new Error('Resend apiKey is required');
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

    // Resend batch endpoint accepts up to 100 emails per request
    const CHUNK_SIZE = 100;
    const recipientChunks: Array<typeof payload.recipients> = [];
    for (let i = 0; i < payload.recipients.length; i += CHUNK_SIZE) {
      recipientChunks.push(payload.recipients.slice(i, i + CHUNK_SIZE));
    }

    for (const chunk of recipientChunks) {
      const emailBatch = chunk.map((rec) => {
        const headers: Record<string, string> = { ...(payload.headers || {}) };
        if (rec.unsubscribeUrl) {
          headers['List-Unsubscribe'] = `<${rec.unsubscribeUrl}>`;
          headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
        }

        return {
          from: formatSenderAddress(payload.fromEmail, payload.fromName),
          to: [rec.email],
          reply_to: payload.replyTo,
          subject: payload.subject,
          html: payload.html,
          text: payload.text,
          headers,
          tags: payload.tags?.map((t) => ({ name: 'tag', value: t })),
        };
      });

      try {
        const res = await this.fetchFn('https://api.resend.com/emails/batch', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(emailBatch),
        });

        if (!res.ok) {
          const errorData = await res.text();
          for (const rec of chunk) {
            errors.push({
              email: rec.email,
              error: `Resend HTTP ${res.status}: ${errorData}`,
            });
          }
        } else {
          deliveredCount += chunk.length;
        }
      } catch (err) {
        for (const rec of chunk) {
          errors.push({
            email: rec.email,
            error: (err as Error).message || 'Resend network error',
          });
        }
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
