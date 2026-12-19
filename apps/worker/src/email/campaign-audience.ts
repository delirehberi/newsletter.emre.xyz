import { and, contacts, contactTags, count, eq, inArray, notInArray, subscriptionTiers, tags, unsubscribes } from '@nostr-newsletter/db';
import type { Contact, Database } from '@nostr-newsletter/db';
import { activePaidSubscription, MAX_CAMPAIGN_TIER_FILTERS } from '../billing/subscription-audience';

type AudienceResult =
  | { ok: true; contacts: Contact[]; total: number; tagFilterApplied: boolean; paidTierIds: string[] | null }
  | { ok: false; error: string };

interface AudienceOptions {
  includedTagIds: unknown;
  excludedTagIds: unknown;
  paidTierIds: unknown;
  maxContacts?: number;
}

function parseIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || !value.every((id) => typeof id === 'string' && id.trim() !== '')) {
    return null;
  }
  return Array.from(new Set(value.map((id: string) => id.trim())));
}

async function resolvePaidTierIds(db: Database, userId: string, value: unknown) {
  if (value === undefined) return { ok: true, ids: null } as const;
  const ids = parseIds(value);
  if (!ids || ids.length > MAX_CAMPAIGN_TIER_FILTERS) {
    return { ok: false, error: `Paid tier filters must be an array of up to ${MAX_CAMPAIGN_TIER_FILTERS} tier ids` } as const;
  }
  if (ids.length > 0) {
    const owned = await db.select({ id: subscriptionTiers.id }).from(subscriptionTiers)
      .where(and(eq(subscriptionTiers.userId, userId), inArray(subscriptionTiers.id, ids)));
    if (owned.length !== ids.length) return { ok: false, error: 'One or more selected subscription tiers were not found' } as const;
  }
  return { ok: true, ids } as const;
}

/** Tag and paid filters narrow the subscribed audience together. An empty match stays empty. */
export async function resolveCampaignAudience(db: Database, userId: string, options: AudienceOptions): Promise<AudienceResult> {
  const includedTagIds = parseIds(options.includedTagIds ?? []);
  const excludedTagIds = parseIds(options.excludedTagIds ?? []);
  if (!includedTagIds || !excludedTagIds) return { ok: false, error: 'Tag filters must be arrays of tag ids' };

  const requestedTagIds = Array.from(new Set([...includedTagIds, ...excludedTagIds]));
  if (requestedTagIds.length > 0) {
    const ownedTags = await db.select({ id: tags.id }).from(tags)
      .where(and(eq(tags.userId, userId), inArray(tags.id, requestedTagIds)));
    if (ownedTags.length !== requestedTagIds.length) return { ok: false, error: 'One or more selected tags were not found' };
  }

  const paidTiers = await resolvePaidTierIds(db, userId, options.paidTierIds);
  if (!paidTiers.ok) return paidTiers;
  const paidTierIds = paidTiers.ids;
  const where = and(
    eq(contacts.userId, userId),
    eq(contacts.status, 'subscribed'),
    notInArray(contacts.email, db.select({ email: unsubscribes.email }).from(unsubscribes).where(eq(unsubscribes.userId, userId))),
    includedTagIds.length ? inArray(contacts.id,
      db.select({ contactId: contactTags.contactId }).from(contactTags).where(inArray(contactTags.tagId, includedTagIds))) : undefined,
    excludedTagIds.length ? notInArray(contacts.id,
      db.select({ contactId: contactTags.contactId }).from(contactTags).where(inArray(contactTags.tagId, excludedTagIds))) : undefined,
    paidTierIds ? activePaidSubscription(db, { userId, tierIds: paidTierIds, now: Math.floor(Date.now() / 1_000) }) : undefined,
  );

  const filters = { tagFilterApplied: includedTagIds.length > 0, paidTierIds };
  if (options.maxContacts !== undefined) {
    const [counted] = await db.select({ total: count() }).from(contacts).where(where);
    const total = counted?.total ?? 0;
    if (total === 0 || total > options.maxContacts) return { ok: true, contacts: [], total, ...filters };
  }
  const audience = await db.query.contacts.findMany({ where });
  return { ok: true, contacts: audience, total: audience.length, ...filters };
}
