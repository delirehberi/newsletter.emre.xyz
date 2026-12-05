# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

The rules in AGENTS.md are binding. In particular, run everything through the root `Makefile`: each target sources nvm and switches to Node 22 (`.nvmrc`) before invoking pnpm.

## Commands

```bash
make install         # pnpm install
make dev             # wrangler dev (worker, :8787) + vite (web, :3000) via concurrently
make build           # build all workspaces except packages/config
make typecheck       # tsc -b over the project references (`make lint` is an alias; there is no ESLint step)
make test            # vitest run (whole monorepo)
make test-watch
make test-security   # vitest run -t "Security|SSRF|NIP-98|Sanitizer"
make audit           # pnpm audit
make db-generate     # drizzle-kit generate -> packages/db/src/migrations
make db-migrate-local / make db-migrate-remote
make deploy          # remote migrations -> wrangler deploy -> web build
```

- **Single test**: no Makefile target exists. From the repo root, load Node 22 and call vitest directly:
  `source ~/.nvm/nvm.sh && nvm use && pnpm vitest run packages/core/test/webhooks.test.ts` (or `-t "<test name>"`).
- There is no vitest config file. Vitest discovers `*.test.ts` across the workspace: `packages/core/test/`, `apps/worker/test/`, `apps/web/src/__tests__/`.
- `test:security` selects tests **by name**. A new security test must have `Security`, `SSRF`, `NIP-98` or `Sanitizer` in its describe/it title, or it won't run in that CI step.
- The Vite dev server proxies `/api` and `/health` to the worker on `127.0.0.1:8787`.
- Migrations: a single squashed `packages/db/src/migrations/0000_baseline.sql` plus drizzle's journal and snapshot. Change the schema in `packages/db/src/schema/`, then run `make db-generate`; never hand-write SQL files, because wrangler applies every `.sql` file in filename order and a hand-written one drifts from drizzle's journal.
- Env templates: `apps/worker/.dev.vars.example` (worker) and `.env.example` (root; Cloudflare/D1 credentials for drizzle-kit and wrangler). The Makefile exports the root `.env` to every target.
- Local worker secrets go in `apps/worker/.dev.vars` (`GEMINI_API_KEY`, `APP_SECRET`, plus `ENVIRONMENT=development` and `PUBLIC_BASE_URL=http://127.0.0.1:8787`). `APP_SECRET` must be 64 hex chars; outside `ENVIRONMENT=development` the worker throws instead of falling back to a dev key (`make secret-check` validates the format).
- CI (`.github/workflows/ci.yml`) runs `make typecheck`, `make test`, `make test-security` and `make build`.

## Architecture

pnpm monorepo: Cloudflare Worker backend + React SPA. Together they turn a creator's Nostr activity into AI-synthesized email newsletters, delivered in each recipient's local timezone and paid for with Lightning credits.

### Workspace wiring
- Workspace packages export their TypeScript source directly (`"exports": { ".": "./src/index.ts" }`). Consumers don't need a package build, but **every new module must be re-exported from that package's `src/index.ts`**.
- Dependency direction: `db` <- `core` <- `templates` <- `worker`. `web` imports `core` and `templates`, so `core` must stay usable in both Workers and the browser (e.g. `nostr/fetcher.ts` vs `nostr/browser-fetcher.ts`).
- `packages/db` re-exports all of `drizzle-orm` (`eq`, `and`, ...). Import query helpers from `@nostr-newsletter/db`, not from `drizzle-orm`.

### Worker (`apps/worker/src/index.ts`)
The entrypoint exports three handlers:
- `fetch`: a Hono app. Middleware runs in this order: CORS -> security headers -> DB injection (`c.set('db', ...)`). Routers are mounted at `/api/{auth,nostr,newsletters,templates,contacts,campaigns,billing,providers,webhooks,public}`. `/api/public` serves unauthenticated subscribe flows.
- `scheduled`: the hourly cron (`0 * * * *`) calls `cron/dispatcher.ts` `runHourlyCampaignDispatcher`. It finds scheduled timezone batches whose UTC window matches the current hour and enqueues their messages on `EMAIL_QUEUE`.
- `queue`: dispatches on `batch.queue` name to `queue/email-consumer.ts` or `queue/webhook-consumer.ts`.

Bindings are typed in `apps/worker/src/types.ts` (`DB`, `EMAIL_QUEUE`, `WEBHOOK_QUEUE`, `EMAIL`, `GEMINI_API_KEY`, `APP_SECRET`, `PLATFORM_EMAIL_DOMAIN`). The same file defines the queue message shapes. `wrangler.jsonc` points D1 migrations at `packages/db/src/migrations`.

**Auth** uses NIP-98 only; there are no passwords or sessions. `middleware/auth.ts` verifies the signed kind-27235 event in `Authorization` via core `verifyNip98Header` and sets `user`/`pubkey` on the context. Stored provider credentials are AES-256-GCM encrypted with a key derived from `APP_SECRET` (`middleware/encryption.ts`, `core/src/security/aes.ts`).

**Testing the worker:** call `worker.fetch(new Request(...), env, ctx)` directly with no wrangler runtime. Pass a database as `env.__mockDb`, which the DB middleware uses instead of `createDb(env.DB)`. Build signed requests with `signedJsonRequest` (`apps/worker/test/helpers/mock-env.ts`); the auth middleware requires a NIP-98 `payload` tag (sha256 of the body) on every request with a body, and records each event id in `nip98_replays`.
- Prefer the real-SQLite harness for anything touching SQL semantics (atomic updates, concurrency, filters): `createRouteHarness()` (`test/helpers/route-harness.ts`) or `createSqliteTestDb()` (`test/helpers/sqlite-d1.ts`) give a migrated in-memory D1 over `node:sqlite`, which needs the Node 22.13+ that `make` selects.
- `createMockDb` remains for tests that only check call shapes.

### Core (`packages/core/src`)
Domain logic, grouped by area:
- `nostr/`: NIP-19/46/65/98 helpers, the relay fetcher and ingestion filter, and `parsers/` (one parser per event kind).
- `ai/`: Gemini model tiers, prompts, zod schemas and the synthesizer.
- `email/`: driver factory (Cloudflare / Resend / Mailchimp), sender validation and subscription confirmation.
- `webhooks/`: HMAC signer (`t=<ts>,v1=<hex>`), SSRF guard and retry backoff.
- `billing/`: LNURL/BOLT-11, NWC (NIP-47) and the credit ledger.
- `timezone/`: delivery buckets.
- `security/`: AES and origin checks.

### Templates (`packages/templates`)
`renderer.ts` turns a template slug plus a render context into inlined email HTML. The worker renders when a newsletter is created or re-rendered (`POST /api/newsletters/:id/render`) and for `/api/templates/preview`, and stores the result as `newsletter.htmlContent`. The email queue consumer sends that stored HTML with per-recipient substitutions and doesn't render again. The web Studio also imports the renderer for client-side previews.

### Web (`apps/web/src`)
React 19 + Vite + Tailwind v4 SPA with a **custom router**: `lib/router.ts` defines the `RouteName` union, consumed through `context/RouterContext.tsx`. There is no react-router.
- Screens: `components/views/*View.tsx`.
- Shell: `components/layout/`.
- Auth state (NIP-07 / nsec / NIP-46 bunker): `context/AuthContext.tsx`.
- API client, which signs requests with NIP-98: `lib/api.ts`.

### Docs
`docs/ARCHITECTURE.md` (system overview), `docs/NOSTR_INGESTION.md`, `docs/WEBHOOKS.md`, `docs/EMAIL_PROVIDERS.md`. The web directory tree in ARCHITECTURE.md (`pages/`, `hooks/`) is aspirational and doesn't match the code; trust the code.
