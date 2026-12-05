# Email Provider Drivers & Configuration

## 1. Abstract Driver Interface

All email deliveries in the platform go through a unified, strictly typed provider interface (`EmailProviderDriver` in `packages/core`):

```typescript
export interface SendRecipient {
  email: string;
  name?: string;
  timezone?: string;
  metadata?: Record<string, string>;
}

export interface SendPayload {
  from: string;
  replyTo?: string;
  subject: string;
  html: string;
  text?: string;
  recipients: SendRecipient[];
  headers?: Record<string, string>;
}

export interface SendResult {
  success: boolean;
  provider: string;
  messageId?: string;
  deliveredCount: number;
  failedCount: number;
  errors?: Array<{ email: string; error: string }>;
}

export interface EmailProviderDriver {
  readonly name: 'cloudflare_email' | 'resend' | 'mailchimp' | 'custom';
  verifyCredentials(config: Record<string, string>): Promise<boolean>;
  sendBatch(payload: SendPayload, config: Record<string, string>): Promise<SendResult>;
}
```

---

## 2. Supported Providers

### A. Cloudflare Email Sending (`cloudflare_email`)
- **Execution**: Uses the native Cloudflare Workers `env.EMAIL.send()` binding.
- **Prerequisites**: A verified domain in Cloudflare Email Routing with Sending enabled.
- **Advantages**: Zero third-party API dependencies, sub-millisecond edge execution, included in Cloudflare Workers plans.
- **Compliance Headers**: Automatically injects `List-Unsubscribe` and `List-Unsubscribe-Post`.

### B. Resend API (`resend`)
- **Execution**: High-throughput REST API calls using `https://api.resend.com/emails/batch`.
- **Configuration**: `apiKey` (starts with `re_...`).
- **Features**: Automatic domain DKIM/SPF verification status checking, webhook bounce tracking.

### C. Mailchimp Marketing / Mandrill API (`mailchimp`)
- **Execution**: Dispatches transactional or campaign lists via Mailchimp Transactional (Mandrill) API endpoint `https://mandrillapp.com/api/1.0/messages/send.json`.
- **Configuration**: `apiKey`, `serverPrefix` (e.g. `us1`, `us2`).

---

## 3. Rate Limiting & Queue Batching
- Providers are dispatched in chunks of 50–100 recipients per Cloudflare Queue task.
- Concurrency limits are enforced per provider to avoid hitting upstream API rate limits.
