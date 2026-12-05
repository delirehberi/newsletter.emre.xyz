import { describe, it, expect, vi } from 'vitest';
import worker from '../src/index';
import { MAX_CAMPAIGN_RECIPIENTS } from '../src/routes/campaigns';
import { MAX_CONTACTS_PER_IMPORT, MAX_TAGS_PER_IMPORTED_CONTACT } from '../src/routes/contacts';
import { D1_MAX_BOUND_PARAMETERS, chunk, rowsPerInsert } from '../src/db/batch-insert';
import { campaignRecipients, contacts, contactTags, getTableColumns } from '@nostr-newsletter/db';
import { signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import {
  seedContact,
  seedNewsletter,
  seedTemplate,
  seedTag,
  seedUser,
  balanceOf,
  rows,
  type SqliteD1,
} from './helpers/sqlite-d1';

type Harness = ReturnType<typeof createRouteHarness>;
type BatchStatement = { query: string; params: unknown[] };

async function post(h: Harness, path: string, body: unknown) {
  const res = await worker.fetch(signedJsonRequest(path, 'POST', h.secretKey, body), h.env, {} as any);
  return { res, json: (await res.json()) as any };
}

/** Records every D1 batch the route runs, without changing behaviour. */
function recordBatches(d1: SqliteD1) {
  const batches: BatchStatement[][] = [];
  const original = d1.batch.bind(d1);
  vi.spyOn(d1, 'batch').mockImplementation(async (statements) => {
    batches.push(statements.map((s) => ({ query: s.query, params: [...s.params] })));
    return original(statements);
  });
  return batches;
}

function seedManyContacts(h: Harness, total: number) {
  h.d1.sqlite.exec('BEGIN');
  const insert = h.d1.sqlite.prepare(
    `INSERT INTO contacts (id, user_id, email, timezone, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'subscribed', 1700000000, 1700000000)`
  );
  for (let i = 0; i < total; i++) {
    insert.run(`con_${i}`, h.userId, `reader${i}@example.com`, i % 2 === 0 ? 'UTC' : 'Europe/Berlin');
  }
  h.d1.sqlite.exec('COMMIT');
}

describe('D1 batch helpers', () => {
  it('sizes multi-row inserts under the bound-parameter limit', () => {
    for (const table of [contacts, contactTags, campaignRecipients]) {
      const columns = Object.keys(getTableColumns(table)).length;
      expect(rowsPerInsert(table) * columns).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMETERS);
      expect((rowsPerInsert(table) + 1) * columns).toBeGreaterThan(D1_MAX_BOUND_PARAMETERS);
    }
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(() => chunk([1], 0)).toThrow();
  });
});

describe('Campaign creation uses one atomic D1 batch (T28)', () => {
  function harness(balanceCredits = 1000) {
    const h = createRouteHarness({ balanceCredits, env: { PLATFORM_EMAIL_DOMAIN: 'mail.example.com' } });
    seedNewsletter(h.d1, h.userId);
    seedTemplate(h.d1);
    return h;
  }

  it('writes campaign, batches, and recipients in one batch of bounded multi-row inserts', async () => {
    const h = harness();
    seedManyContacts(h, 120);
    const batches = recordBatches(h.d1);

    const { res } = await post(h, '/api/campaigns', { newsletterId: 'nl_1', name: 'Issue' });

    expect(res.status).toBe(200);
    const creation = batches.find((b) => b.some((s) => s.query.startsWith('insert into "campaigns"')));
    expect(creation).toBeDefined();
    const recipientInserts = creation!.filter((s) => s.query.startsWith('insert into "campaign_recipients"'));
    expect(recipientInserts).toHaveLength(Math.ceil(120 / rowsPerInsert(campaignRecipients)));
    for (const statement of creation!) {
      expect(statement.params.length).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMETERS);
    }
    expect(rows(h.d1, 'SELECT COUNT(*) AS n FROM campaign_recipients')).toEqual([{ n: 120 }]);
    expect(rows(h.d1, 'SELECT COUNT(*) AS n FROM campaign_batches')).toEqual([{ n: 2 }]);
  });

  it('rolls back every row and refunds the charge when the creation batch fails', async () => {
    const h = harness();
    seedManyContacts(h, 30);
    const original = h.d1.batch.bind(h.d1);
    vi.spyOn(h.d1, 'batch').mockImplementation(async (statements) => {
      if (statements.some((s) => s.query.startsWith('insert into "campaign_recipients"'))) {
        // Apply part of the batch, then fail, to prove the transaction rolls back.
        return original([...statements, h.d1.prepare('INSERT INTO no_such_table VALUES (1)')]);
      }
      return original(statements);
    });

    const { res, json } = await post(h, '/api/campaigns', { newsletterId: 'nl_1', name: 'Issue' });

    expect(res.status).toBe(500);
    expect(json.error).toMatch(/refunded/);
    expect(rows(h.d1, 'SELECT id FROM campaigns')).toHaveLength(0);
    expect(rows(h.d1, 'SELECT id FROM campaign_batches')).toHaveLength(0);
    expect(rows(h.d1, 'SELECT id FROM campaign_recipients')).toHaveLength(0);
    expect(balanceOf(h.d1, h.userId)).toBe(1000);
    expect(rows(h.d1, `SELECT amount FROM credit_transactions WHERE type = 'refund'`)).toEqual([{ amount: 10 }]);
  });

  it('rejects audiences above MAX_CAMPAIGN_RECIPIENTS before charging', async () => {
    const h = harness();
    seedManyContacts(h, MAX_CAMPAIGN_RECIPIENTS + 1);

    const { res, json } = await post(h, '/api/campaigns', { newsletterId: 'nl_1', name: 'Too big' });

    expect(res.status).toBe(400);
    expect(json.error).toMatch(/at most 10000/);
    expect(balanceOf(h.d1, h.userId)).toBe(1000);
    expect(rows(h.d1, 'SELECT id FROM campaigns')).toHaveLength(0);
  });
});

describe('Security: contact batch import (T28)', () => {
  it('imports contacts and tags in one batch and reports exact counts', async () => {
    const h = createRouteHarness();
    seedTag(h.d1, h.userId, 'tag_vip');
    seedContact(h.d1, h.userId, { email: 'existing@example.com' });
    const batches = recordBatches(h.d1);

    const contactsPayload = [
      ...Array.from({ length: 250 }, (_, i) => ({ email: `new${i}@example.com`, tagIds: ['tag_vip'] })),
      { email: 'existing@example.com' },
      { email: 'NEW0@example.com' },
      { email: 'broken' },
    ];
    const { res, json } = await post(h, '/api/contacts/batch', { contacts: contactsPayload });

    expect(res.status).toBe(200);
    expect(json.data).toMatchObject({ importedCount: 250, skippedCount: 3, suppressedCount: 0, totalProcessed: 253 });
    expect(rows(h.d1, `SELECT COUNT(*) AS n FROM contacts WHERE email LIKE 'new%'`)).toEqual([{ n: 250 }]);
    expect(rows(h.d1, `SELECT COUNT(*) AS n FROM contact_tags WHERE tag_id = 'tag_vip'`)).toEqual([{ n: 250 }]);

    expect(batches).toHaveLength(1);
    const statements = batches[0]!;
    expect(statements.filter((s) => s.query.startsWith('insert into "contacts"'))).toHaveLength(
      Math.ceil(250 / rowsPerInsert(contacts))
    );
    for (const statement of statements) {
      expect(statement.params.length).toBeLessThanOrEqual(D1_MAX_BOUND_PARAMETERS);
    }
  });

  it('Security: rejects more than MAX_CONTACTS_PER_IMPORT contacts with 413', async () => {
    const h = createRouteHarness();
    const payload = Array.from({ length: MAX_CONTACTS_PER_IMPORT + 1 }, (_, i) => ({ email: `c${i}@example.com` }));

    const { res } = await post(h, '/api/contacts/batch', { contacts: payload });

    expect(res.status).toBe(413);
    expect(rows(h.d1, 'SELECT id FROM contacts')).toHaveLength(0);
  });

  it("Security: rejects tag ids owned by another creator and imports nothing", async () => {
    const h = createRouteHarness();
    seedUser(h.d1, { id: 'other_user' });
    seedTag(h.d1, 'other_user', 'tag_foreign');

    const { res, json } = await post(h, '/api/contacts/batch', {
      contacts: [{ email: 'a@example.com', tagIds: ['tag_foreign'] }],
    });

    expect(res.status).toBe(400);
    expect(json.error).toMatch(/tags were not found/);
    expect(rows(h.d1, 'SELECT id FROM contacts')).toHaveLength(0);
    expect(rows(h.d1, 'SELECT * FROM contact_tags')).toHaveLength(0);
  });

  it('Security: rejects malformed or oversized tagIds', async () => {
    const h = createRouteHarness();
    const tooMany = Array.from({ length: MAX_TAGS_PER_IMPORTED_CONTACT + 1 }, (_, i) => `t${i}`);
    for (const tagIds of ['tag_vip', [42], tooMany]) {
      const { res } = await post(h, '/api/contacts/batch', { contacts: [{ email: 'a@example.com', tagIds }] });
      expect(res.status).toBe(400);
    }
    expect(rows(h.d1, 'SELECT id FROM contacts')).toHaveLength(0);
  });

  it('returns 500 and writes nothing when the import batch fails', async () => {
    const h = createRouteHarness();
    const original = h.d1.batch.bind(h.d1);
    vi.spyOn(h.d1, 'batch').mockImplementation(async (statements) =>
      original([...statements, h.d1.prepare('INSERT INTO no_such_table VALUES (1)')])
    );

    const { res } = await post(h, '/api/contacts/batch', { contacts: [{ email: 'a@example.com' }] });

    expect(res.status).toBe(500);
    expect(rows(h.d1, 'SELECT id FROM contacts')).toHaveLength(0);
  });
});

describe('Security: single-contact tag ownership validation (NOS-21)', () => {
  it('Security: POST /api/contacts rejects cross-tenant or malformed tagIds and writes nothing', async () => {
    const h = createRouteHarness();
    seedUser(h.d1, { id: 'other_user' });
    seedTag(h.d1, 'other_user', 'tag_foreign');

    const crossTenant = await post(h, '/api/contacts', {
      email: 'reader@example.com',
      tagIds: ['tag_foreign'],
    });
    expect(crossTenant.res.status).toBe(400);
    expect(crossTenant.json.error).toMatch(/tags were not found/);

    const malformed = await post(h, '/api/contacts', {
      email: 'reader@example.com',
      tagIds: 'not-an-array',
    });
    expect(malformed.res.status).toBe(400);

    expect(rows(h.d1, 'SELECT id FROM contacts')).toHaveLength(0);
    expect(rows(h.d1, 'SELECT * FROM contact_tags')).toHaveLength(0);
  });

  it('attaches owned tags on POST /api/contacts and rejects cross-tenant tags on PUT /api/contacts/:id', async () => {
    const h = createRouteHarness();
    seedTag(h.d1, h.userId, 'tag_owned');
    seedUser(h.d1, { id: 'other_user' });
    seedTag(h.d1, 'other_user', 'tag_foreign');

    const created = await post(h, '/api/contacts', {
      email: 'reader@example.com',
      firstName: 'Satoshi',
      lastName: 'Nakamoto',
      tagIds: ['tag_owned', 'tag_owned'],
    });
    expect(created.res.status).toBe(200);
    expect(created.json.data.name).toBe('Satoshi Nakamoto');
    const contactId = created.json.data.id as string;
    expect(rows(h.d1, 'SELECT tag_id FROM contact_tags WHERE contact_id = ?', contactId)).toEqual([
      { tag_id: 'tag_owned' },
    ]);

    const updateRes = await worker.fetch(
      signedJsonRequest(`/api/contacts/${contactId}`, 'PUT', h.secretKey, { tagIds: ['tag_foreign'] }),
      h.env,
      {} as ExecutionContext
    );
    expect(updateRes.status).toBe(400);
    expect(rows(h.d1, 'SELECT tag_id FROM contact_tags WHERE contact_id = ?', contactId)).toEqual([
      { tag_id: 'tag_owned' },
    ]);
  });
});
