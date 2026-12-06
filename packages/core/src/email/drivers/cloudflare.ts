/**
 * Cloudflare Email Sending Driver
 * Uses native Cloudflare Workers Email Sending binding (env.EMAIL).
 */

import type { EmailProviderDriver, SendPayload, SendResult, VerificationResult } from '../types';
import { sanitizeDisplayName } from '../validation';

export interface CloudflareEmailAddress {
  email: string;
  name?: string;
}

export interface CloudflareEmailMessage {
  from: string | CloudflareEmailAddress;
  to: string | CloudflareEmailAddress | (string | CloudflareEmailAddress)[];
  subject: string;
  html?: string;
  text?: string;
  replyTo?: string | CloudflareEmailAddress;
  headers?: Record<string, string>;
}

export interface CloudflareEmailSendResponse {
  messageId?: string;
}

export interface CloudflareEmailBinding {
  send(message: CloudflareEmailMessage): Promise<CloudflareEmailSendResponse | void>;
}

export class CloudflareEmailDriver implements EmailProviderDriver {
  readonly name = 'cloudflare_email' as const;

  constructor(private emailBinding?: CloudflareEmailBinding) {}

  async verifyCredentials(config: Record<string, string>): Promise<VerificationResult> {
    if (this.emailBinding) {
      return { verified: true, message: 'Cloudflare Worker Email binding (env.EMAIL) is active' };
    }

    const domain =
      config.verifiedDomain?.trim() ||
      (config.fromEmail?.includes('@') ? (config.fromEmail.split('@')[1]?.trim() ?? '') : '');
    if (domain && domain.includes('.')) {
      return { verified: true, message: `Sender domain "${domain}" configured for Cloudflare Email delivery` };
    }

    return {
      verified: false,
      message: 'Cloudflare Email requires an active Worker env.EMAIL binding or a verified sender domain configured with a valid From Email',
    };
  }

  async sendBatch(payload: SendPayload, _config: Record<string, string>): Promise<SendResult> {
    if (payload.recipients.length === 0) {
      return {
        success: true,
        provider: this.name,
        deliveredCount: 0,
        failedCount: 0,
      };
    }

    if (!this.emailBinding) {
      return {
        success: false,
        provider: this.name,
        deliveredCount: 0,
        failedCount: payload.recipients.length,
        errors: payload.recipients.map((r) => ({
          email: r.email,
          error: 'Cloudflare Worker Email binding (env.EMAIL) is not configured in worker environment',
        })),
      };
    }

    const errors: Array<{ email: string; error: string }> = [];
    let deliveredCount = 0;
    let lastMessageId: string | undefined = undefined;
    // Structured { email, name } form: Cloudflare encodes the name itself, so no RFC 5322 quoting is needed here.
    const senderName = sanitizeDisplayName(payload.fromName);

    for (const recipient of payload.recipients) {
      try {
        const headers: Record<string, string> = {
          ...(payload.headers || {}),
        };

        // RFC 8058 One-Click List-Unsubscribe
        if (recipient.unsubscribeUrl) {
          headers['List-Unsubscribe'] = `<${recipient.unsubscribeUrl}>`;
          headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
        }

        const messagePayload: CloudflareEmailMessage = {
          from: senderName ? { email: payload.fromEmail, name: senderName } : payload.fromEmail,
          to: recipient.name ? { email: recipient.email, name: recipient.name } : recipient.email,
          subject: payload.subject,
          html: payload.html,
          text: payload.text || undefined,
          replyTo: payload.replyTo || undefined,
          headers: Object.keys(headers).length > 0 ? headers : undefined,
        };

        const result = await this.emailBinding.send(messagePayload);
        if (result && typeof result === 'object' && 'messageId' in result) {
          lastMessageId = result.messageId;
        }

        deliveredCount++;
      } catch (err) {
        errors.push({
          email: recipient.email,
          error: (err as Error).message || 'Failed to send via Cloudflare Email',
        });
      }
    }

    return {
      success: errors.length === 0,
      provider: this.name,
      messageId: lastMessageId,
      deliveredCount,
      failedCount: errors.length,
      errors: errors.length > 0 ? errors : undefined,
    };
  }
}

