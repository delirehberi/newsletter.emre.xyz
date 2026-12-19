import { vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { createDb, type Database } from '@nostr-newsletter/db';

const MIGRATIONS_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../packages/db/src/migrations'
);

type Param = null | number | bigint | string | Uint8Array;

function normalizeParams(params: unknown[]): Param[] {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    return p as Param;
  });
}

function rowsAsArrays(stmt: StatementSync, params: Param[]): unknown[][] {
  stmt.setReturnArrays(true);
  try {
    return stmt.all(...params) as unknown as unknown[][];
  } finally {
    stmt.setReturnArrays(false);
  }
}

/**
 * A D1 prepared statement backed by node:sqlite. Every method is async so concurrent
 * callers interleave at the same await points they would against real D1.
 */
class SqliteD1Statement {
  constructor(
    private readonly sqlite: DatabaseSync,
    readonly query: string,
    readonly params: Param[] = []
  ) {}

  bind(...values: unknown[]): SqliteD1Statement {
    return new SqliteD1Statement(this.sqlite, this.query, normalizeParams(values));
  }

  /** Runs the statement synchronously; used by both single calls and batches. */
  execute(): { results: Record<string, unknown>[]; changes: number; lastRowId: number } {
    const stmt = this.sqlite.prepare(this.query);
    const results = stmt.columns().length > 0 ? (stmt.all(...this.params) as Record<string, unknown>[]) : [];
    if (stmt.columns().length === 0) stmt.run(...this.params);
    const meta = this.sqlite.prepare('SELECT changes() AS changes, last_insert_rowid() AS id').get() as {
      changes: number;
      id: number;
    };
    return { results, changes: meta.changes, lastRowId: meta.id };
  }

  async all() {
    await Promise.resolve();
    const { results, changes, lastRowId } = this.execute();
    return { results, success: true, meta: { changes, last_row_id: lastRowId } };
  }

  async run() {
    return this.all();
  }

  async first(column?: string) {
    const { results } = await this.all();
    const row = results[0];
    if (!row) return null;
    return column ? row[column] : row;
  }

  async raw() {
    await Promise.resolve();
    return rowsAsArrays(this.sqlite.prepare(this.query), this.params);
  }
}

/**
 * A D1Database-compatible adapter over an in-memory node:sqlite database.
 * `batch` runs its statements in one transaction, as D1 does.
 */
export class SqliteD1 {
  readonly sqlite: DatabaseSync;

  constructor() {
    this.sqlite = new DatabaseSync(':memory:');
    this.sqlite.exec('PRAGMA foreign_keys = ON');
  }

  prepare(query: string): SqliteD1Statement {
    return new SqliteD1Statement(this.sqlite, query);
  }

  async batch(statements: SqliteD1Statement[]) {
    await Promise.resolve();
    this.sqlite.exec('BEGIN');
    try {
      const results = statements.map((s) => {
        const { results: rows, changes, lastRowId } = s.execute();
        return { results: rows, success: true, meta: { changes, last_row_id: lastRowId } };
      });
      this.sqlite.exec('COMMIT');
      return results;
    } catch (error) {
      this.sqlite.exec('ROLLBACK');
      throw error;
    }
  }

  async exec(query: string) {
    this.sqlite.exec(query);
    return { count: 1, duration: 0 };
  }
}

/**
 * Applies every migration in filename order, the same way `wrangler d1 migrations apply` does.
 */
export function applyMigrations(d1: SqliteD1): void {
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files) {
    const sql = readFileSync(join(MIGRATIONS_DIR, file), 'utf8');
    for (const statement of sql.split('--> statement-breakpoint')) {
      if (statement.trim()) d1.sqlite.exec(statement);
    }
  }
}

/**
 * Creates a migrated in-memory database and a Drizzle client bound to it.
 */
export function createSqliteTestDb(): { d1: SqliteD1; db: Database } {
  const d1 = new SqliteD1();
  applyMigrations(d1);
  return { d1, db: createDb(d1 as unknown as D1Database) };
}

export interface SeedUserOptions {
  id?: string;
  pubkey?: string;
  balanceCredits?: number;
}

/**
 * Inserts a creator and their credit ledger row.
 */
export function seedUser(d1: SqliteD1, options: SeedUserOptions = {}) {
  const id = options.id ?? 'user_owner';
  const pubkey = options.pubkey ?? id.padEnd(64, '0').slice(0, 64);
  d1.sqlite
    .prepare(
      'INSERT INTO users (id, pubkey, npub, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(id, pubkey, `npub_${id}`, 'creator', 1700000000, 1700000000);
  d1.sqlite
    .prepare(
      'INSERT INTO credit_ledger (id, user_id, balance_credits, total_purchased, total_consumed, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(`ledger_${id}`, id, options.balanceCredits ?? 0, options.balanceCredits ?? 0, 0, 1700000000);
  return { id, pubkey };
}

export function balanceOf(d1: SqliteD1, userId: string): number {
  const row = d1.sqlite.prepare('SELECT balance_credits AS b FROM credit_ledger WHERE user_id = ?').get(userId) as
    | { b: number }
    | undefined;
  return row?.b ?? 0;
}

export function rows<T = Record<string, unknown>>(d1: SqliteD1, query: string, ...params: Param[]): T[] {
  return d1.sqlite.prepare(query).all(...params) as T[];
}

/**
 * Inserts a row using snake_case column names exactly as in the migrations.
 */
export function insertRow(d1: SqliteD1, table: string, values: Record<string, unknown>): void {
  const columns = Object.keys(values);
  d1.sqlite
    .prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
    .run(...normalizeParams(Object.values(values)));
}

const T0 = 1700000000;

export function seedContact(
  d1: SqliteD1,
  userId: string,
  overrides: Partial<{ id: string; email: string; status: string; timezone: string; name: string | null }> = {}
) {
  const id = overrides.id ?? `con_${crypto.randomUUID()}`;
  const email = overrides.email ?? `${id}@example.com`;
  insertRow(d1, 'contacts', {
    id,
    user_id: userId,
    email,
    name: overrides.name ?? null,
    timezone: overrides.timezone ?? 'UTC',
    status: overrides.status ?? 'subscribed',
    created_at: T0,
    updated_at: T0,
  });
  return { id, email };
}

export function seedTag(d1: SqliteD1, userId: string, id: string, contactIds: string[] = []) {
  insertRow(d1, 'tags', { id, user_id: userId, name: id, created_at: T0 });
  for (const contactId of contactIds) {
    insertRow(d1, 'contact_tags', { contact_id: contactId, tag_id: id, created_at: T0 });
  }
}

export function seedUnsubscribe(d1: SqliteD1, userId: string, email: string, unsubscribedAt = T0) {
  insertRow(d1, 'unsubscribes', {
    id: `unsub_${crypto.randomUUID()}`,
    user_id: userId,
    email,
    unsubscribed_at: unsubscribedAt,
  });
}

export function seedSuppression(
  d1: SqliteD1,
  userId: string,
  email: string,
  reason: 'bounce' | 'complaint' = 'bounce',
  createdAt = T0
) {
  insertRow(d1, 'suppressions', {
    id: `sup_${crypto.randomUUID()}`,
    user_id: userId,
    email,
    reason,
    created_at: createdAt,
  });
}

export function seedNewsletter(d1: SqliteD1, userId: string, id = 'nl_1', htmlContent = '<p>Hello</p>') {
  insertRow(d1, 'newsletters', {
    id,
    user_id: userId,
    title: 'Issue #1',
    source_pubkeys: '[]',
    source_date_range_start: T0,
    source_date_range_end: T0,
    structured_content: '{}',
    html_content: htmlContent,
    status: 'ready',
    created_at: T0,
    updated_at: T0,
  });
  return id;
}

export function seedTemplate(d1: SqliteD1, id = 'tpl_1') {
  insertRow(d1, 'templates', {
    id,
    slug: id,
    name: id,
    is_system: 1,
    html_layout: '{{CONTENT}}',
    css_styles: '',
    created_at: T0,
    updated_at: T0,
  });
  return id;
}

export function seedCampaign(
  d1: SqliteD1,
  userId: string,
  overrides: Partial<{
    id: string;
    status: string;
    providerKeyId: string | null;
    deliveryMode: 'platform' | 'custom';
    newsletterId: string;
    templateId: string;
  }> = {}
) {
  const id = overrides.id ?? 'camp_1';
  insertRow(d1, 'campaigns', {
    id,
    user_id: userId,
    newsletter_id: overrides.newsletterId ?? 'nl_1',
    template_id: overrides.templateId ?? 'tpl_1',
    provider_key_id: overrides.providerKeyId ?? null,
    // Campaign creation stores 'custom' exactly when it resolved a provider key.
    delivery_mode: overrides.deliveryMode ?? (overrides.providerKeyId ? 'custom' : 'platform'),
    name: 'Campaign',
    subject: 'Issue #1',
    from_email: 'creator@mail.example.com',
    from_name: 'Creator',
    scheduled_date: '2026-10-06',
    status: overrides.status ?? 'scheduled',
    created_at: T0,
    updated_at: T0,
  });
  return id;
}

export function seedBatch(
  d1: SqliteD1,
  campaignId: string,
  overrides: Partial<{ id: string; status: string; targetDispatchTimeUtc: number; timezone: string }> = {}
) {
  const id = overrides.id ?? `batch_${crypto.randomUUID()}`;
  insertRow(d1, 'campaign_batches', {
    id,
    campaign_id: campaignId,
    timezone: overrides.timezone ?? 'UTC',
    target_dispatch_time_utc: overrides.targetDispatchTimeUtc ?? T0,
    status: overrides.status ?? 'pending',
    created_at: T0,
  });
  return id;
}

export function seedRecipient(
  d1: SqliteD1,
  campaignId: string,
  batchId: string,
  contact: { id: string; email: string },
  overrides: Partial<{ id: string; status: string }> = {}
) {
  const id = overrides.id ?? `rec_${crypto.randomUUID()}`;
  insertRow(d1, 'campaign_recipients', {
    id,
    campaign_id: campaignId,
    batch_id: batchId,
    contact_id: contact.id,
    email: contact.email,
    status: overrides.status ?? 'pending',
  });
  return id;
}

export interface FakeMessage<T> {
  id: string;
  timestamp: Date;
  attempts: number;
  body: T;
  ack: ReturnType<typeof vi.fn>;
  retry: ReturnType<typeof vi.fn>;
}

/**
 * Builds a Queues MessageBatch whose messages record ack()/retry() calls.
 */
export function fakeQueueBatch<T>(queue: string, bodies: T[]) {
  const messages: FakeMessage<T>[] = bodies.map((body, i) => ({
    id: `msg_${i}`,
    timestamp: new Date(),
    attempts: 1,
    body,
    ack: vi.fn(),
    retry: vi.fn(),
  }));
  return {
    queue,
    messages,
    ackAll: vi.fn(),
    retryAll: vi.fn(),
  } as unknown as MessageBatch<T> & { messages: FakeMessage<T>[]; retryAll: ReturnType<typeof vi.fn> };
}
