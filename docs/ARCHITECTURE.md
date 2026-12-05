# Nostr Weekly Newsletter SaaS — Architecture Guide

## 1. System Philosophy & Objectives
The **Nostr Weekly Newsletter SaaS** is an edge-native, privacy-conscious platform designed to turn decentralized social presence into curated, high-converting email newsletters.

Key Architectural Pillars:
1. **Decentralized Identity**: No centralized passwords or email magic links. All creator identity is anchored in Nostr public keys (`npub` / `hex`), signed via NIP-07 (browser extensions), NIP-46 (Bunker / Remote Signers), or ephemeral client-side nsec sessions.
2. **Edge-First Performance**: Backend runs globally distributed on Cloudflare Workers with Cloudflare D1 (SQL DB) and Cloudflare Queues for zero cold starts and sub-millisecond edge routing.
3. **Multilingual AI Synthesis**: Ingests mixed-language Nostr notes, articles, videos, and zaps, translating and synthesizing them into polished editorial newsletters in any target language.
4. **Timezone-Aware Delivery**: Sends newsletters during recipients' optimal reading window (e.g., Tuesday 8:00 AM recipient local time) using distributed hourly queue batches.
5. **Pluggable Delivery & Webhooks**: Supports Cloudflare Email Sending, Resend, Mailchimp, and emits HMAC-SHA256 signed outgoing webhooks.
6. **Pure Lightning Monetization**: Predefined credit bundles purchased via Bitcoin Lightning invoices (LNURL / BOLT-11) and 1-click NIP-47 (Nostr Wallet Connect).

---

## 2. Monorepo Organization

```text
nostr-newsletter/
├── apps/
│   ├── web/                     # React 19 + Vite + Tailwind CSS v4 frontend
│   │   ├── src/
│   │   │   ├── components/      # UI components (Radix + Tailwind UI kit)
│   │   │   ├── pages/           # Dashboard, Studio, Contacts, Campaigns, Webhooks, Billing
│   │   │   ├── hooks/           # Nostr, API, Auth, and Theme hooks
│   │   │   ├── lib/             # Client utils, API client, NIP-07 / NIP-46 connectors
│   │   │   └── App.tsx
│   │   ├── index.html
│   │   ├── vite.config.ts
│   │   └── package.json
│   └── worker/                  # Cloudflare Worker API & Background Dispatcher
│       ├── src/
│       │   ├── routes/          # Hono REST & RPC API endpoints
│       │   ├── cron/            # Scheduled hourly timezone window dispatcher
│       │   ├── queue/           # Email dispatch & webhook delivery queue consumers
│       │   ├── middleware/      # NIP-98 auth, rate limiting, credit check
│       │   └── index.ts         # Worker entrypoint
│       ├── wrangler.jsonc       # Cloudflare Workers, D1, Queue, Cron bindings
│       └── package.json
├── packages/
│   ├── core/                    # Domain logic & integration engines
│   │   ├── src/
│   │   │   ├── nostr/           # Relay pool, NIP-65 resolver, event parsers
│   │   │   ├── ai/              # Gemini model router (2 Free, 2 Pro), prompts, schemas
│   │   │   ├── email/           # Cloudflare Email, Resend, Mailchimp drivers
│   │   │   ├── billing/         # LNURL, BOLT-11, NIP-47 (NWC), credit ledger
│   │   │   ├── webhooks/        # HMAC-SHA256 signing & dispatcher engine
│   │   │   ├── timezone/        # Timezone bucket calculator & parser
│   │   │   └── index.ts
│   │   └── package.json
│   ├── templates/               # Responsive HTML email templates
│   │   ├── src/
│   │   │   ├── templates/       # Editorial Classic, Tech Roundup, Minimalist, Creator
│   │   │   ├── renderer.ts      # Inlined CSS compiler & preview builder
│   │   │   └── index.ts
│   │   └── package.json
│   ├── db/                      # Cloudflare D1 database & migrations
│   │   ├── src/
│   │   │   ├── schema/          # Drizzle ORM schema definitions
│   │   │   ├── migrations/      # SQL migration scripts
│   │   │   └── index.ts
│   │   ├── drizzle.config.ts
│   │   └── package.json
│   └── config/                  # Shared configurations (TypeScript, ESLint)
├── docs/                        # Architecture & integration guides
├── Makefile                     # Root build & workflow orchestrator
├── pnpm-workspace.yaml          # Monorepo package layout
├── .nvmrc                       # Node.js version lock (v22.14.0)
├── .bitig                       # Bitig project link (task & roadmap tracking)
└── AGENTS.md                    # AI agent guidelines & coding standards
```

---

## 3. Subsystem Data Flow

```text
+-------------------+      +--------------------+      +--------------------+
| Nostr Relays      | ---> | apps/worker (Hono) | ---> | packages/core      |
| (NIP-65 Outbox)   |      | - NIP-98 Auth      |      | (AI Synthesizer)   |
+-------------------+      | - Ingest Route     |      | - 2 Free / 2 Pro   |
                           +--------------------+      | - Multilingual     |
                                     |                 +--------------------+
                                     v                            |
                           +--------------------+                 v
                           | Cloudflare D1 (DB) |      +--------------------+
                           | - Drizzle ORM      | <--- | packages/templates |
                           +--------------------+      | (Responsive HTML)  |
                                     |                 +--------------------+
                                     v                            |
                           +--------------------+                 v
                           | Cloudflare Queues  | ---> +--------------------+
                           | & Hourly Cron      |      | Email Drivers      |
                           +--------------------+      | - Cloudflare Email |
                                     |                 | - Resend/Mailchimp |
                                     v                 +--------------------+
                           +--------------------+                 |
                           | Outgoing Webhooks  |                 v
                           | (HMAC-SHA256)      | ---> [User Endpoints]
                           +--------------------+
```

---

## 4. Security & Cryptographic Boundaries

1. **NIP-98 Request Authentication**: Every sensitive API request must include a `Bearer <base64-event>` header where the event is kind 27235 containing URL, HTTP method, and timestamp signed with the creator's Nostr private key.
2. **Key Encryption at Rest**: Sensitive integration credentials (NWC connection URIs, Resend API keys, Mailchimp tokens) are encrypted with AES-256-GCM before storage in Cloudflare D1.
3. **HTML Sanitization**: User edits to template HTML pass through rigorous DOM sanitization to strip script tags, dangerous URI schemes, and malicious injections.
4. **Webhook Signing**: All webhook requests carry an `X-Nostr-Newsletter-Signature` header computed as `t=<timestamp>,v1=<hmac_sha256_hex>`.
