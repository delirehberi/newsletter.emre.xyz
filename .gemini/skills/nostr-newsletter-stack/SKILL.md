---
name: nostr-newsletter-stack
description: Specialized skill for developing, debugging, testing, and reviewing the Nostr Weekly Newsletter SaaS platform running on Cloudflare Workers, D1, React, Nostr, Lightning, and Gemini AI.
---

# Nostr Newsletter Stack Skill

This skill provides domain knowledge, code patterns, and best practices for developing the **Nostr Weekly Newsletter SaaS** monorepo.

## 1. Key Technologies & Workflows

### Node.js & Tooling
- Node version: **Node 22** (`.nvmrc`).
- Always run `nvm use` before running node commands.
- Run commands via the project `Makefile`:
  - `make dev`: Starts local worker and web dev servers concurrently.
  - `make build`: Compiles all packages and builds frontend & worker.
  - `make test`: Runs unit and integration tests across the workspace.
  - `make lint`: Checks types and lint rules.
  - `make deploy`: Deploys D1 migrations, worker, and frontend to Cloudflare.

### Architecture Patterns
- **Monorepo**: pnpm workspace with `apps/web`, `apps/worker`, `packages/core`, `packages/templates`, `packages/db`, `packages/config`.
- **Pure Nostr Auth**:
  - NIP-07 (browser extension), NIP-46 (Bunker / Nostr Connect), ephemeral nsec.
  - API authentication via NIP-98 signed headers.
- **AI Multilingual Synthesis**:
  - Free Tier: `gemini-2.5-flash`, `gemini-1.5-flash-8b`.
  - Premium Tier: `gemini-2.5-pro`, `gemini-1.5-pro`.
  - Transforms mixed-language Nostr notes/articles into the creator's target language.
- **Email Providers**:
  - Unified `EmailProviderDriver` interface.
  - Drivers: `CloudflareEmailDriver`, `ResendDriver`, `MailchimpDriver`.
- **Outgoing Webhooks**:
  - Signed via HMAC-SHA256 (`X-Nostr-Newsletter-Signature`).
  - Dispatched via Cloudflare Queues with exponential retry backoff.
- **Timezone Scheduling**:
  - Cloudflare Cron triggers hourly (`0 * * * *`).
  - Matches recipient timezones to delivery windows.

## 2. Common Code Recipes

### NIP-98 Header Verification
```typescript
import { verifyEvent } from 'nostr-tools/pure';

export function verifyNip98Auth(authHeader: string, expectedUrl: string, expectedMethod: string): { valid: boolean; pubkey?: string } {
  if (!authHeader.startsWith('Nostr ') && !authHeader.startsWith('Bearer ')) return { valid: false };
  const base64Event = authHeader.replace(/^(Nostr|Bearer)\s+/, '');
  try {
    const rawJson = atob(base64Event);
    const event = JSON.parse(rawJson);
    if (event.kind !== 27235) return { valid: false };
    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - event.created_at) > 60) return { valid: false }; // 60s tolerance
    const uTag = event.tags.find((t: string[]) => t[0] === 'u')?.[1];
    const mTag = event.tags.find((t: string[]) => t[0] === 'method')?.[1];
    if (uTag !== expectedUrl || mTag?.toUpperCase() !== expectedMethod.toUpperCase()) return { valid: false };
    if (!verifyEvent(event)) return { valid: false };
    return { valid: true, pubkey: event.pubkey };
  } catch {
    return { valid: false };
  }
}
```

### HMAC Webhook Signer
```typescript
import crypto from 'crypto';

export function signWebhookPayload(payload: string, secret: string, timestamp: number): string {
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${payload}`)
    .digest('hex');
  return `t=${timestamp},v1=${signature}`;
}
```
