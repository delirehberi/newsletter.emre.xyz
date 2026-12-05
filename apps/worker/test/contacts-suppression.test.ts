import { describe, it, expect } from 'vitest';
import worker from '../src/index';
import { signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import { seedContact, seedUnsubscribe, rows } from './helpers/sqlite-d1';

async function call(h: ReturnType<typeof createRouteHarness>, path: string, method: string, body?: unknown) {
  const res = await worker.fetch(signedJsonRequest(path, method, h.secretKey, body), h.env, {} as any);
  return { res, json: (await res.json()) as any };
}

describe('Contacts: unsubscribed addresses stay unsubscribed (T16)', () => {
  it('batch import skips an email listed in unsubscribes', async () => {
    const h = createRouteHarness();
    seedUnsubscribe(h.d1, h.userId, 'left@example.com');

    const { res, json } = await call(h, '/api/contacts/batch', 'POST', {
      contacts: [{ email: 'Left@Example.com' }, { email: 'new@example.com' }, { email: 'not-an-email' }],
    });

    expect(res.status).toBe(200);
    expect(json.data).toMatchObject({ importedCount: 1, skippedCount: 2, suppressedCount: 1 });
    expect(rows(h.d1, 'SELECT email FROM contacts')).toEqual([{ email: 'new@example.com' }]);
  });

  it('a deleted-then-recreated contact cannot be re-added once it unsubscribed', async () => {
    const h = createRouteHarness();
    seedUnsubscribe(h.d1, h.userId, 'left@example.com');

    const { res } = await call(h, '/api/contacts', 'POST', { email: 'left@example.com' });

    expect(res.status).toBe(409);
    expect(rows(h.d1, 'SELECT id FROM contacts')).toHaveLength(0);
  });

  it('the creator cannot switch an unsubscribed or bounced contact back to subscribed', async () => {
    const h = createRouteHarness();
    const unsub = seedContact(h.d1, h.userId, { status: 'unsubscribed' });
    const bounced = seedContact(h.d1, h.userId, { status: 'bounced' });

    for (const contact of [unsub, bounced]) {
      const { res } = await call(h, `/api/contacts/${contact.id}`, 'PUT', { status: 'subscribed' });
      expect(res.status).toBe(409);
    }
    expect(rows(h.d1, 'SELECT status FROM contacts ORDER BY status')).toEqual([
      { status: 'bounced' },
      { status: 'unsubscribed' },
    ]);
  });

  it('the creator can still edit other fields and unsubscribe a contact', async () => {
    const h = createRouteHarness();
    const contact = seedContact(h.d1, h.userId);

    const rename = await call(h, `/api/contacts/${contact.id}`, 'PUT', { name: 'Reader', status: 'subscribed' });
    expect(rename.res.status).toBe(200);
    const unsubscribe = await call(h, `/api/contacts/${contact.id}`, 'PUT', { status: 'unsubscribed' });
    expect(unsubscribe.res.status).toBe(200);
    expect(rows(h.d1, 'SELECT name, status FROM contacts')).toEqual([{ name: 'Reader', status: 'unsubscribed' }]);
  });
});
