/**
 * Email Provider Driver Interfaces and Types
 */

export interface SendRecipient {
  email: string;
  name?: string;
  timezone?: string;
  metadata?: Record<string, string>;
  unsubscribeUrl?: string;
}

export interface SendPayload {
  /** Bare sender mailbox, e.g. "news@example.com". Never includes a display name. */
  fromEmail: string;
  /** Raw, unquoted display name. Drivers quote or encode it as their API requires. */
  fromName?: string;
  replyTo?: string;
  subject: string;
  html: string;
  text?: string;
  recipients: SendRecipient[];
  headers?: Record<string, string>;
  tags?: string[];
}

export interface SendResult {
  success: boolean;
  provider: 'cloudflare_email' | 'resend' | 'mailchimp' | 'custom';
  messageId?: string;
  deliveredCount: number;
  failedCount: number;
  errors?: Array<{ email: string; error: string }>;
}

export interface VerificationResult {
  verified: boolean;
  message?: string;
  details?: Record<string, any>;
}

export interface EmailProviderDriver {
  readonly name: 'cloudflare_email' | 'resend' | 'mailchimp' | 'custom';
  verifyCredentials(config: Record<string, string>): Promise<boolean | VerificationResult>;
  sendBatch(payload: SendPayload, config: Record<string, string>): Promise<SendResult>;
}
