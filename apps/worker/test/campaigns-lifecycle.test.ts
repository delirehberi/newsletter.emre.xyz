import { describe, it, expect, vi } from 'vitest';
import worker from '../src/index';
import { signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import {
  seedContact,
  seedNewsletter,
  seedTemplate,
  seedUser,
  seedCampaign,
  insertRow,
  balanceOf,
  rows,
} from './helpers/sqlite-d1';

type Harness = ReturnType<typeof createRouteHarness>;

function harness(balanceCredits = 1000, withSystemTemplate = true) {
  const h = createRouteHarness({ balanceCredits, env: { PLATFORM_EMAIL_DOMAIN: 'mail.example.com' } });
  seedNewsletter(h.d1, h.userId);
  if (withSystemTemplate) seedTemplate(h.d1);
  return h;
}

async function post(h: Harness, path: string, body: unknown = {}) {
  const res = await worker.fetch(signedJsonRequest(path, 'POST', h.secretKey, body), h.env, {} as any);
  return { res, json: (await res.json()) as any };
}

function seedContacts(h: Harness, total: number, timezone = 'UTC') {
  for (let i = 0; i < total; i++) {
    seedContact(h.d1, h.userId, { email: `reader${i}-${timezone.replace('/', '_')}@example.com`, timezone });
  }
}

async function createCampaign(h: Harness, extra: Record<string, unknown> = {}) {
  const { res, json } = await post(h, '/api/campaigns', { newsletterId: 'nl_1', name: 'Issue', ...extra });
  expect(res.status).toBe(200);
  return json.data.campaign.id as string;
}

function campaignStatus(h: Harness, id: string) {
  return rows<{ status: string }>(h.d1, 'SELECT status FROM campaigns WHERE id = ?', id)[0]?.status;
}

function markRecipients(h: Harness, campaignId: string, status: string, limit: number) {
  h.d1.sqlite
    .prepare(
      `UPDATE campaign_recipients SET status = ? WHERE id IN (SELECT id FROM campaign_recipients WHERE campaign_id = ? ORDER BY email LIMIT ?)`
    )
    .run(status, campaignId, limit);
}

describe('Security: campaign status transitions (T27)', () => {
  it('Security: completed, failed, and cancelled campaigns cannot be cancelled', async () => {
    const h = harness();
    for (const status of ['completed', 'failed', 'cancelled']) {
      const id = seedCampaign(h.d1, h.userId, { id: `camp_${status}`, status });
      const { res } = await post(h, `/api/campaigns/${id}/cancel`);
      expect(res.status).toBe(409);
      expect(campaignStatus(h, id)).toBe(status);
    }
    expect(balanceOf(h.d1, h.userId)).toBe(1000);
  });

  it('Security: a cancelled campaign cannot be rescheduled', async () => {
    const h = harness();
    seedContacts(h, 2);
    const id = await createCampaign(h);
    await post(h, `/api/campaigns/${id}/cancel`);
    const balanceAfterCancel = balanceOf(h.d1, h.userId);

    const { res } = await post(h, `/api/campaigns/${id}/schedule`);

    expect(res.status).toBe(409);
    expect(campaignStatus(h, id)).toBe('cancelled');
    expect(balanceOf(h.d1, h.userId)).toBe(balanceAfterCancel);
  });

  it('Security: scheduling a draft requires and debits its credits', async () => {
    const poor = harness(3);
    const draft = seedCampaign(poor.d1, poor.userId, { id: 'camp_draft', status: 'draft' });
    const insufficient = await post(poor, `/api/campaigns/${draft}/schedule`);
    expect(insufficient.res.status).toBe(402);
    expect(campaignStatus(poor, draft)).toBe('draft');

    const h = harness(100);
    const id = seedCampaign(h.d1, h.userId, { id: 'camp_draft', status: 'draft' });
    const { res, json } = await post(h, `/api/campaigns/${id}/schedule`);
    expect(res.status).toBe(200);
    expect(campaignStatus(h, id)).toBe('scheduled');
    expect(balanceOf(h.d1, h.userId)).toBe(100 - json.data.chargedCredits);
    expect(json.data.chargedCredits).toBeGreaterThan(0);

    const again = await post(h, `/api/campaigns/${id}/schedule`);
    expect(again.res.status).toBe(409);
  });
});

describe('Security: cancellation refunds (T27)', () => {
  it('Security: cancelling before any send refunds everything and skips every recipient', async () => {
    const h = harness();
    seedContacts(h, 3);
    const id = await createCampaign(h);
    expect(balanceOf(h.d1, h.userId)).toBe(990);

    const { res, json } = await post(h, `/api/campaigns/${id}/cancel`);

    expect(res.status).toBe(200);
    expect(json.data.refundedCredits).toBe(10);
    expect(balanceOf(h.d1, h.userId)).toBe(1000);
    expect(rows(h.d1, `SELECT DISTINCT status FROM campaign_recipients WHERE campaign_id = ?`, id)).toEqual([
      { status: 'skipped' },
    ]);
    expect(rows(h.d1, `SELECT DISTINCT status FROM campaign_batches WHERE campaign_id = ?`, id)).toEqual([
      { status: 'failed' },
    ]);
  });

  it('Security: a partially sent campaign refunds only the unsent delivery units', async () => {
    const h = harness();
    seedContacts(h, 120);
    const id = await createCampaign(h);
    // 5 platform + ceil(120 / 50) * 5 delivery
    expect(balanceOf(h.d1, h.userId)).toBe(980);
    markRecipients(h, id, 'sent', 10);

    const { res, json } = await post(h, `/api/campaigns/${id}/cancel`);

    expect(res.status).toBe(200);
    // Keeps the platform fee and one delivery unit for the 10 attempted recipients
    expect(json.data.refundedCredits).toBe(10);
    expect(balanceOf(h.d1, h.userId)).toBe(990);
    expect(rows(h.d1, `SELECT COUNT(*) AS n FROM campaign_recipients WHERE campaign_id = ? AND status = 'sent'`, id)).toEqual([
      { n: 10 },
    ]);
  });

  it('Security: deleting already-emailed contacts does not raise the cancellation refund', async () => {
    const h = harness();
    seedContacts(h, 3);
    const id = await createCampaign(h);
    // 5 platform + 5 for the single delivery unit
    expect(balanceOf(h.d1, h.userId)).toBe(990);
    // What the email consumer records for one delivered recipient: the row outcome plus the counter.
    markRecipients(h, id, 'sent', 1);
    h.d1.sqlite.prepare(`UPDATE campaigns SET sent_count = 1 WHERE id = ?`).run(id);
    const [emailed] = rows<{ contactId: string }>(
      h.d1,
      `SELECT contact_id AS contactId FROM campaign_recipients WHERE campaign_id = ? AND status = 'sent'`,
      id
    );

    const deleted = await worker.fetch(
      signedJsonRequest(`/api/contacts/${emailed!.contactId}`, 'DELETE', h.secretKey),
      h.env,
      {} as any
    );
    expect(deleted.status).toBe(200);
    // The contact FK cascades, so the delivery evidence is gone from campaign_recipients.
    expect(
      rows(h.d1, `SELECT COUNT(*) AS n FROM campaign_recipients WHERE campaign_id = ? AND status = 'sent'`, id)
    ).toEqual([{ n: 0 }]);

    const { res, json } = await post(h, `/api/campaigns/${id}/cancel`);

    expect(res.status).toBe(200);
    // Same as without the deletion: the platform fee and the delivery unit are kept.
    expect(json.data.refundedCredits).toBe(0);
    expect(balanceOf(h.d1, h.userId)).toBe(990);
  });

  it('Security: a second cancel does not refund again', async () => {
    const h = harness();
    seedContacts(h, 3);
    const id = await createCampaign(h);
    await post(h, `/api/campaigns/${id}/cancel`);

    const { res } = await post(h, `/api/campaigns/${id}/cancel`);

    expect(res.status).toBe(409);
    expect(balanceOf(h.d1, h.userId)).toBe(1000);
    expect(rows(h.d1, `SELECT id FROM credit_transactions WHERE type = 'refund'`)).toHaveLength(1);
  });

  it('Security: parallel cancels refund exactly once', async () => {
    const h = harness();
    seedContacts(h, 3);
    const id = await createCampaign(h);

    const statuses = (await Promise.all([post(h, `/api/campaigns/${id}/cancel`), post(h, `/api/campaigns/${id}/cancel`)]))
      .map((r) => r.res.status)
      .sort();

    expect(statuses).toEqual([200, 409]);
    expect(balanceOf(h.d1, h.userId)).toBe(1000);
  });
});

describe('Campaign scheduling modes (T27)', () => {
  function batchTimes(h: Harness, id: string) {
    return rows<{ timezone: string; t: number }>(
      h.d1,
      'SELECT timezone, target_dispatch_time_utc AS t FROM campaign_batches WHERE campaign_id = ? ORDER BY timezone',
      id
    );
  }

  it('scheduled_utc dispatches every timezone batch at the same UTC instant', async () => {
    const h = harness();
    seedContacts(h, 1, 'America/New_York');
    seedContacts(h, 1, 'Asia/Tokyo');

    const id = await createCampaign(h, { dispatchMode: 'scheduled_utc', scheduledDate: '2026-11-02', targetSendWindowHour: 9 });

    const expected = Date.UTC(2026, 10, 2, 9) / 1000;
    expect(batchTimes(h, id)).toEqual([
      { timezone: 'America/New_York', t: expected },
      { timezone: 'Asia/Tokyo', t: expected },
    ]);
  });

  it('timezone_window uses the UTC offset in effect on the scheduled date (DST-aware)', async () => {
    const h = harness();
    seedContacts(h, 1, 'America/New_York');

    // After the November fall-back New York is UTC-5; after the March spring-forward it is UTC-4.
    const winter = await createCampaign(h, { scheduledDate: '2026-11-02', targetSendWindowHour: 8 });
    const summer = await createCampaign(h, { scheduledDate: '2027-03-15', targetSendWindowHour: 8 });

    expect(batchTimes(h, winter)[0]?.t).toBe(Date.UTC(2026, 10, 2, 13) / 1000);
    expect(batchTimes(h, summer)[0]?.t).toBe(Date.UTC(2027, 2, 15, 12) / 1000);
  });

  it('immediate campaigns are dispatched in background work instead of waiting for the cron', async () => {
    const h = harness();
    seedContacts(h, 2, 'Asia/Kolkata');
    const waitUntil = vi.fn();

    const res = await worker.fetch(
      signedJsonRequest('/api/campaigns', 'POST', h.secretKey, { newsletterId: 'nl_1', name: 'Breaking', dispatchMode: 'immediate' }),
      h.env,
      { waitUntil } as any
    );
    expect(res.status).toBe(200);
    const campaignId = ((await res.json()) as any).data.campaign.id as string;

    expect(waitUntil).toHaveBeenCalledOnce();
    await waitUntil.mock.calls[0]![0];
    expect(h.env.EMAIL_QUEUE.sendBatch).toHaveBeenCalledOnce();
    expect(rows(h.d1, 'SELECT status FROM campaign_batches WHERE campaign_id = ?', campaignId)).toEqual([{ status: 'queued' }]);
  });

  it('scheduled campaigns are not dispatched early from the request', async () => {
    const h = harness();
    seedContacts(h, 1, 'Asia/Kolkata');
    const waitUntil = vi.fn();

    const res = await worker.fetch(
      signedJsonRequest('/api/campaigns', 'POST', h.secretKey, { newsletterId: 'nl_1', name: 'Later', scheduledDate: '2027-01-15' }),
      h.env,
      { waitUntil } as any
    );
    expect(res.status).toBe(200);
    expect(waitUntil).not.toHaveBeenCalled();
    expect(h.env.EMAIL_QUEUE.sendBatch).not.toHaveBeenCalled();
  });

  it('rejects invalid dispatch modes, hours, and dates before charging', async () => {
    const h = harness();
    seedContacts(h, 1);
    for (const extra of [
      { dispatchMode: 'whenever' },
      { targetSendWindowHour: 24 },
      { targetSendWindowHour: 7.5 },
      { scheduledDate: '2026-02-30' },
      { scheduledDate: 'tomorrow' },
    ]) {
      const { res } = await post(h, '/api/campaigns', { newsletterId: 'nl_1', name: 'Bad', ...extra });
      expect(res.status).toBe(400);
    }
    expect(balanceOf(h.d1, h.userId)).toBe(1000);
    expect(rows(h.d1, 'SELECT id FROM campaigns')).toHaveLength(0);
  });
});

describe('Security: campaign template scoping (T27)', () => {
  function seedPrivateTemplate(h: Harness, ownerId: string, id: string) {
    insertRow(h.d1, 'templates', {
      id,
      user_id: ownerId,
      slug: id,
      name: id,
      is_system: 0,
      html_layout: '{{CONTENT}}',
      css_styles: '',
      created_at: 1700000000,
      updated_at: 1700000000,
    });
  }

  it("Security: the fallback template never selects another creator's private template", async () => {
    const h = harness(1000, false);
    seedUser(h.d1, { id: 'other_user' });
    seedPrivateTemplate(h, 'other_user', 'tpl_foreign');
    seedContacts(h, 1);

    const id = await createCampaign(h);

    const [campaign] = rows<{ template_id: string }>(h.d1, 'SELECT template_id FROM campaigns WHERE id = ?', id);
    expect(campaign?.template_id).not.toBe('tpl_foreign');
  });

  it("Security: an explicit templateId owned by another creator returns 404 without charging", async () => {
    const h = harness();
    seedUser(h.d1, { id: 'other_user' });
    seedPrivateTemplate(h, 'other_user', 'tpl_foreign');
    seedContacts(h, 1);

    const { res } = await post(h, '/api/campaigns', { newsletterId: 'nl_1', name: 'Issue', templateId: 'tpl_foreign' });

    expect(res.status).toBe(404);
    expect(balanceOf(h.d1, h.userId)).toBe(1000);
  });

  it("allows the creator's own private template", async () => {
    const h = harness();
    seedPrivateTemplate(h, h.userId, 'tpl_mine');
    seedContacts(h, 1);

    const id = await createCampaign(h, { templateId: 'tpl_mine' });

    expect(rows(h.d1, 'SELECT template_id FROM campaigns WHERE id = ?', id)).toEqual([{ template_id: 'tpl_mine' }]);
  });
});
