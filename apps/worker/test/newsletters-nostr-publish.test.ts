import { describe, it, expect } from 'vitest';
import { finalizeEvent, generateSecretKey, buildLongFormEvent, NewsletterContentSchema } from '@nostr-newsletter/core';
import worker from '../src/index';
import { signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import { rows, seedNewsletter } from './helpers/sqlite-d1';

type Harness = ReturnType<typeof createRouteHarness>;

const content = NewsletterContentSchema.parse({ editorialIntro: 'Hello nostr.' });

function articleEvent(secretKey: Uint8Array, newsletterId: string) {
  return finalizeEvent(buildLongFormEvent({ newsletterId, title: 'Issue #1', content, publishedAt: 1_700_000_000 }), secretKey);
}

function publish(h: Harness, newsletterId: string, body: Record<string, unknown>) {
  return worker.fetch(
    signedJsonRequest(`/api/newsletters/${newsletterId}/nostr-publish`, 'POST', h.secretKey, body),
    h.env,
    {} as ExecutionContext
  );
}

describe('Security: NIP-23 nostr-publish recording', () => {
  it('records the event id and naddr for the owner’s own signed article', async () => {
    const h = createRouteHarness();
    seedNewsletter(h.d1, h.userId);
    const event = articleEvent(h.secretKey, 'nl_1');
    const res = await publish(h, 'nl_1', { event, relays: ['wss://relay.example.com/', 'not a url', 'ftp://x.y'] });
    expect(res.status).toBe(200);
    const [row] = rows<{ nostr_event_id: string; nostr_naddr: string; nostr_relays: string }>(
      h.d1,
      'SELECT nostr_event_id, nostr_naddr, nostr_relays FROM newsletters WHERE id = ?',
      'nl_1'
    );
    expect(row.nostr_event_id).toBe(event.id);
    expect(row.nostr_naddr).toMatch(/^naddr1/);
    expect(JSON.parse(row.nostr_relays)).toEqual(['wss://relay.example.com']);
  });

  it('rejects an article signed by another key', async () => {
    const h = createRouteHarness();
    seedNewsletter(h.d1, h.userId);
    const res = await publish(h, 'nl_1', { event: articleEvent(generateSecretKey(), 'nl_1'), relays: [] });
    expect(res.status).toBe(403);
  });

  it('rejects a tampered signature', async () => {
    const h = createRouteHarness();
    seedNewsletter(h.d1, h.userId);
    const event = articleEvent(h.secretKey, 'nl_1');
    const res = await publish(h, 'nl_1', { event: { ...event, content: 'tampered' }, relays: [] });
    expect(res.status).toBe(400);
  });

  it('rejects wrong kinds and identifiers belonging to another newsletter', async () => {
    const h = createRouteHarness();
    seedNewsletter(h.d1, h.userId);
    seedNewsletter(h.d1, h.userId, 'nl_2');
    const note = finalizeEvent({ kind: 1, content: 'x', tags: [], created_at: 1_700_000_000 }, h.secretKey);
    expect((await publish(h, 'nl_1', { event: note, relays: [] })).status).toBe(400);
    expect((await publish(h, 'nl_1', { event: articleEvent(h.secretKey, 'nl_2'), relays: [] })).status).toBe(400);
  });

  it('returns 404 for newsletters owned by someone else', async () => {
    const h = createRouteHarness();
    const res = await publish(h, 'missing', { event: articleEvent(h.secretKey, 'missing'), relays: [] });
    expect(res.status).toBe(404);
  });
});
