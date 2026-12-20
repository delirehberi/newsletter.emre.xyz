import { and, contacts, eq, inArray, unsubscribes, type Database } from '@nostr-newsletter/db';
import { activePaidSubscription, MAX_CAMPAIGN_TIER_FILTERS } from '../billing/subscription-audience';
import { chunk } from '../db/batch-insert';
import { findSuppressedEmails } from './suppressions';

const PAID_CONTACTS_PER_QUERY = 90 - MAX_CAMPAIGN_TIER_FILTERS;

interface Recipient {
  id: string;
  contactId: string;
  email: string;
  contact: { email: string; status: string } | null;
}

interface DeliveryAudience {
  userId: string;
  paidTierIds: string[] | null;
  now: number;
}

async function findEligiblePaidContacts(db: Database, recipients: Recipient[], audience: DeliveryAudience) {
  const tierIds = audience.paidTierIds;
  if (!tierIds) return null;
  const ids = Array.from(new Set(recipients.map((recipient) => recipient.contactId)));
  const eligible = await Promise.all(chunk(ids, PAID_CONTACTS_PER_QUERY).map((contactIds) =>
    db.select({ id: contacts.id }).from(contacts).where(and(
      eq(contacts.userId, audience.userId),
      inArray(contacts.id, contactIds),
      activePaidSubscription(db, { userId: audience.userId, tierIds, now: audience.now }),
    ))));
  return new Set(eligible.flat().map(({ id }) => id));
}

function skipReasonFor(
  recipient: Recipient, unsubscribed: Set<string>, suppressed: Set<string>, paidContacts: Set<string> | null,
): string | null {
  const contact = recipient.contact;
  if (!contact || contact.status !== 'subscribed') return `Contact is ${contact?.status ?? 'deleted'}`;
  const email = recipient.email.toLowerCase();
  if (unsubscribed.has(email)) return 'Contact unsubscribed';
  if (suppressed.has(email)) return 'Address is suppressed after a bounce or complaint';
  if (paidContacts && (!paidContacts.has(recipient.contactId) || contact.email.toLowerCase() !== email)) {
    return 'Contact is no longer eligible for this paid campaign';
  }
  return null;
}

/** Rechecks the scheduled audience at delivery, including subscriptions that expired while queued. */
export async function partitionCampaignRecipients<T extends Recipient>(db: Database, recipients: T[], audience: DeliveryAudience) {
  const addresses = Array.from(new Set(recipients.map((recipient) => recipient.email.toLowerCase())));
  const [unsubscribed, suppressed, paidContacts] = await Promise.all([
    addresses.length > 0
      ? db.select({ email: unsubscribes.email }).from(unsubscribes)
          .where(and(eq(unsubscribes.userId, audience.userId), inArray(unsubscribes.email, addresses)))
          .then((rows) => new Set(rows.map(({ email }) => email.toLowerCase())))
      : new Set<string>(),
    findSuppressedEmails(db, audience.userId, addresses),
    findEligiblePaidContacts(db, recipients, audience),
  ]);

  const skipGroups = new Map<string, string[]>();
  const sendable: T[] = [];
  for (const recipient of recipients) {
    const reason = skipReasonFor(recipient, unsubscribed, suppressed, paidContacts);
    if (reason) skipGroups.set(reason, [...(skipGroups.get(reason) ?? []), recipient.id]);
    else sendable.push(recipient);
  }
  return { sendable, skipGroups };
}
