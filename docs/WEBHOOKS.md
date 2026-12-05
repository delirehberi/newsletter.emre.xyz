# Outgoing Webhooks System Specification

## 1. Overview
The platform allows creators to register webhook endpoints to receive real-time HTTP POST notifications for critical newsletter events (generation, scheduling, sending, bounces, subscriber updates, and billing).

---

## 2. Event Catalog

| Event Name | Description | Trigger Moment |
|---|---|---|
| `newsletter.generated` | A new AI newsletter draft has been synthesized | When Gemini completes digest generation |
| `campaign.created` | A campaign has been created or scheduled | When creator confirms draft and schedule |
| `campaign.started` | Timezone dispatch has begun | When the first timezone queue batch fires |
| `campaign.completed` | All timezone batches have completed | When final batch report finishes |
| `email.sent` | An individual recipient email was dispatched | When email provider driver returns success |
| `email.bounced` | An email address bounced or failed | When provider reports permanent failure |
| `subscriber.created` | A new subscriber was added or imported | When contact is created |
| `subscriber.unsubscribed` | A subscriber clicked unsubscribe | When unsubscribe link is processed |
| `credits.added` | Credits were added to user balance | When Lightning invoice / NWC payment clears |
| `credits.low` | Balance dropped below threshold | When credits reach < 5 credits |

---

## 3. Webhook Delivery Protocol

### Request Headers
Every webhook HTTP POST request contains the following standard headers:

```http
POST /your-webhook-endpoint HTTP/1.1
Host: api.yourdomain.com
Content-Type: application/json
User-Agent: NostrNewsletter-Webhook/1.0
X-Nostr-Newsletter-Event: newsletter.generated
X-Nostr-Newsletter-Delivery: del_01j7x9k2v3m4p5q6r7s8t9u0v1
X-Nostr-Newsletter-Timestamp: 1726833600
X-Nostr-Newsletter-Signature: t=1726833600,v1=9b71d224bd62f3785d96d4f12...
```

### Signature Verification Algorithm
Signatures are computed using **HMAC-SHA256**:

1. Extract the timestamp `t` and signature `v1` from the `X-Nostr-Newsletter-Signature` header.
2. Verify that `|current_time - t| < 300` seconds to protect against replay attacks.
3. Construct the signed payload string: `${timestamp}.${raw_request_body}`.
4. Compute the HMAC-SHA256 of the signed payload using the user's webhook secret.
5. Perform a constant-time comparison between the computed hex string and `v1`.

### Reference Implementation (TypeScript / Node.js)
```typescript
import crypto from 'crypto';

export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  secret: string,
  toleranceSeconds: number = 300
): boolean {
  const parts = signatureHeader.split(',');
  const timestampPart = parts.find(p => p.startsWith('t='));
  const sigPart = parts.find(p => p.startsWith('v1='));

  if (!timestampPart || !sigPart) return false;

  const timestamp = parseInt(timestampPart.slice(2), 10);
  const signature = sigPart.slice(3);

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > toleranceSeconds) {
    return false; // Timestamp out of tolerance
  }

  const payloadToSign = `${timestamp}.${rawBody}`;
  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(payloadToSign, 'utf8')
    .digest('hex');

  return crypto.timingSafeEqual(
    Buffer.from(signature, 'hex'),
    Buffer.from(expectedSignature, 'hex')
  );
}
```

---

## 4. Retry & Failure Policy
- If the endpoint returns a non-2xx status code or times out (10s limit), the delivery is marked as failed.
- The Cloudflare Queue worker automatically retries with exponential backoff:
  - Attempt 1: Immediate
  - Attempt 2: After 1 minute
  - Attempt 3: After 5 minutes
  - Attempt 4: After 15 minutes
- After 4 failed attempts, the delivery is logged as permanently failed.
