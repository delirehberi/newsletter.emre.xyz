import { describe, it, expect } from 'vitest';
import worker from '../src/index';
import { signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import {
  seedCampaign,
  seedContact,
  seedNewsletter,
  seedTemplate,
} from './helpers/sqlite-d1';

const SUBSCRIBED_CONTACT_COUNT = 3;
const UNSUBSCRIBED_CONTACT_COUNT = 1;
const CAMPAIGN_COUNT = 3;
const ONE_ITEM_PAGE = 1;

async function getJson(h: ReturnType<typeof createRouteHarness>, path: string) {
  const res = await worker.fetch(signedJsonRequest(path, 'GET', h.secretKey), h.env);
  const json = (await res.json()) as { data: { items: unknown[]; total: number } };
  return { res, json };
}

describe('List endpoints return the full total, not the page length', () => {
  it('contacts total counts every matching contact across pages', async () => {
    const h = createRouteHarness();
    for (let index = 0; index < SUBSCRIBED_CONTACT_COUNT; index += 1) {
      seedContact(h.d1, h.userId, { status: 'subscribed' });
    }
    for (let index = 0; index < UNSUBSCRIBED_CONTACT_COUNT; index += 1) {
      seedContact(h.d1, h.userId, { status: 'unsubscribed' });
    }

    const { res, json } = await getJson(h, `/api/contacts?limit=${ONE_ITEM_PAGE}`);

    expect(res.status).toBe(200);
    expect(json.data.items).toHaveLength(ONE_ITEM_PAGE);
    expect(json.data.total).toBe(SUBSCRIBED_CONTACT_COUNT + UNSUBSCRIBED_CONTACT_COUNT);
  });

  it('contacts total honours the subscribed status filter', async () => {
    const h = createRouteHarness();
    for (let index = 0; index < SUBSCRIBED_CONTACT_COUNT; index += 1) {
      seedContact(h.d1, h.userId, { status: 'subscribed' });
    }
    seedContact(h.d1, h.userId, { status: 'unsubscribed' });

    const { json } = await getJson(h, `/api/contacts?status=subscribed&limit=${ONE_ITEM_PAGE}`);

    expect(json.data.items).toHaveLength(ONE_ITEM_PAGE);
    expect(json.data.total).toBe(SUBSCRIBED_CONTACT_COUNT);
  });

  it('campaigns total counts every campaign of the creator across pages', async () => {
    const h = createRouteHarness();
    seedTemplate(h.d1);
    seedNewsletter(h.d1, h.userId);
    for (let index = 0; index < CAMPAIGN_COUNT; index += 1) {
      seedCampaign(h.d1, h.userId, { id: `camp_${index}` });
    }

    const { res, json } = await getJson(h, `/api/campaigns?limit=${ONE_ITEM_PAGE}`);

    expect(res.status).toBe(200);
    expect(json.data.items).toHaveLength(ONE_ITEM_PAGE);
    expect(json.data.total).toBe(CAMPAIGN_COUNT);
  });
});
