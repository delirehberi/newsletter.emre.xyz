# Agent Guidelines & Coding Standards

## 1. Universal Operating Principles
All autonomous coding agents and human developers working in this repository MUST strictly abide by the following rules:

1. **Production-Grade Code Only**: Never write placeholder code, mocked functions with fake data in production paths, or `TODO` comments. Always implement complete, robust, error-handled solutions.
2. **Node 22 Requirement**: Always verify and load Node 22 via `nvm use` prior to running node/npm/pnpm commands (as specified in `.nvmrc`).
3. **Makefile Orchestration**: Always invoke builds, tests, development servers, and deployments through the root `Makefile` (`make dev`, `make build`, `make test`, `make lint`, `make deploy`).
4. **Step-by-Step Function Execution**: Always develop function-by-function with clear type contracts and unit tests.
5. **No Mermaid Diagrams**: When creating diagrams in documentation or artifacts, always use clean ASCII / text-based diagrams.
6. **English Only**: All code, comments, docstrings, commits, documentation, and agent responses must be strictly in English.
7. **Security-First Mindset**:
   - Check all new endpoints for authentication, authorization, and input validation.
   - User-edited HTML must always be sanitized before storage or rendering.
   - Encrypt third-party keys and secrets at rest with AES-256-GCM.
   - Sign all outgoing webhooks with HMAC-SHA256 and include replay-resistant timestamps.

---

## 2. Tech Stack & Conventions

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide React, Radix UI.
- **Backend / Edge**: Cloudflare Workers, Hono, TypeScript, Cloudflare D1 (Drizzle ORM), Cloudflare Queues, Cloudflare Cron Triggers.
- **Nostr Protocols**: `nostr-tools`, `@nostr-dev-kit/ndk`, NIP-01, NIP-07, NIP-19, NIP-23, NIP-46, NIP-47, NIP-65, NIP-98.
- **AI Engine**: `@google/genai` (Gemini 2.5 Flash, 1.5 Flash-8B, Gemini 2.5 Pro, 1.5 Pro).
- **Email Drivers**: Native Cloudflare Email Sending (`send_email`), Resend API, Mailchimp API.
- **Monorepo**: pnpm workspaces (`apps/*`, `packages/*`).

---

## 3. Key Directory Layout

- `apps/web`: React client dashboard.
- `apps/worker`: Cloudflare Worker API, cron handlers, queue consumers.
- `packages/core`: Pure business logic (Nostr, AI, Billing, Email, Webhooks, Timezones).
- `packages/templates`: Responsive email layouts and inlined HTML renderer.
- `packages/db`: Drizzle schemas, migrations, and D1 database client.
- `packages/config`: Shared TSConfig, ESLint, and Prettier rules.
- `docs/`: Architecture, Nostr ingestion, webhooks, and provider documentation.
