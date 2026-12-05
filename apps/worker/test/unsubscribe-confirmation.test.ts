import { describe, it, expect } from 'vitest';
import { buildUnsubscribeUrl, signUnsubscribeToken } from '@nostr-newsletter/core';
import worker from '../src/index';
import { TEST_APP_SECRET } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import { rows, seedContact } from './helpers/sqlite-d1';

const ctx = {} as ExecutionContext;

async function signedUrl(contactId: string, campaignId = 'camp_1'): Promise<string> {
  const sig = await signUnsubscribeToken(contactId, campaignId, TEST_APP_SECRET);
  return buildUnsubscribeUrl('http://localhost', contactId, campaignId, sig);
}

function formPost(url: string): Request {
  return new Request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'text/html' },
    body: 'List-Unsubscribe=One-Click',
  });
}

describe('Security: GET unsubscribe links do not change state (T19)', () => {
  it('Security: a GET (as a link scanner would send) shows a confirmation form and leaves the contact subscribed', async () => {
    const h = createRouteHarness();
    const contact = seedContact(h.d1, h.userId, { email: 'bob@example.com' });
    const url = await signedUrl(contact.id);

    const res = await worker.fetch(new Request(url), h.env, ctx);

    expect(res.status).toBe(200);
    const html = await res.text();
    const path = new URL(url);
    expect(html).toContain('<form method="POST"');
    expect(html).toContain(`action="${`${path.pathname}${path.search}`.replace(/&/g, '&amp;')}"`);
    expect(html).toContain('name="List-Unsubscribe" value="One-Click"');
    expect(html).toContain('bob@example.com');
    expect(rows(h.d1, 'SELECT status FROM contacts')).toEqual([{ status: 'subscribed' }]);
    expect(rows(h.d1, 'SELECT id FROM unsubscribes')).toEqual([]);
  });

  it('Security: GET with a bad signature returns 403 and no form', async () => {
    const h = createRouteHarness();
    const contact = seedContact(h.d1, h.userId);
    const url = buildUnsubscribeUrl('http://localhost', contact.id, 'camp_1', 'f'.repeat(64));

    const res = await worker.fetch(new Request(url), h.env, ctx);

    expect(res.status).toBe(403);
    expect(await res.text()).not.toContain('<form');
  });

  it('Security: submitting the confirmation form unsubscribes and returns the HTML success page', async () => {
    const h = createRouteHarness();
    const contact = seedContact(h.d1, h.userId, { email: 'bob@example.com' });
    const url = await signedUrl(contact.id);

    const res = await worker.fetch(formPost(url), h.env, ctx);

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toContain('Unsubscribed');
    expect(rows(h.d1, 'SELECT status FROM contacts')).toEqual([{ status: 'unsubscribed' }]);
    expect(rows(h.d1, 'SELECT campaign_id, reason FROM unsubscribes')).toEqual([
      { campaign_id: 'camp_1', reason: 'Web Unsubscribe (Confirmed)' },
    ]);
  });

  it('an RFC 8058 one-click POST from a mail client still unsubscribes with a plain-text reply', async () => {
    const h = createRouteHarness();
    const contact = seedContact(h.d1, h.userId);
    const url = await signedUrl(contact.id);

    const res = await worker.fetch(
      new Request(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'List-Unsubscribe=One-Click',
      }),
      h.env,
      ctx
    );

    expect(res.status).toBe(200);
    expect(await res.text()).toBe('Unsubscribed successfully');
    expect(rows(h.d1, 'SELECT status FROM contacts')).toEqual([{ status: 'unsubscribed' }]);
  });

  it('a GET for an already unsubscribed contact shows the unsubscribed page without a form', async () => {
    const h = createRouteHarness();
    const contact = seedContact(h.d1, h.userId, { status: 'unsubscribed' });

    const res = await worker.fetch(new Request(await signedUrl(contact.id)), h.env, ctx);

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('Unsubscribed');
    expect(html).not.toContain('<form');
  });
});
