import { Hono } from 'hono';
import { nip98AuthMiddleware } from '../middleware/auth';
import {
  contacts,
  tags,
  contactTags,
  unsubscribes,
  eq,
  and,
  desc,
  inArray,
  like,
  count,
} from '@nostr-newsletter/db';
import { isValidTimezone } from '@nostr-newsletter/core';
import { enqueueWebhookEvent } from '../webhooks/dispatcher';
import { findSuppressedEmails, isEmailSuppressed, recordSuppression } from '../email/suppressions';
import { chunk, rowsPerInsert } from '../db/batch-insert';
import type { Database } from '@nostr-newsletter/db';
import type { Bindings, Variables, ApiResponse } from '../types';

export const contactsRouter = new Hono<{ Bindings: Bindings; Variables: Variables }>();

contactsRouter.use('*', nip98AuthMiddleware);

/** Stays under D1's limit of 100 bound parameters per query (userId + 90 emails). */
const UNSUBSCRIBE_LOOKUP_CHUNK = 90;

/**
 * Returns the subset of `emails` (lowercased) that are on the creator's unsubscribe list.
 * Unsubscribes outlive contact rows, so deleting and re-importing a contact cannot re-subscribe it.
 */
async function findUnsubscribedEmails(db: Database, userId: string, emails: string[]): Promise<Set<string>> {
  const unique = Array.from(new Set(emails));
  const suppressed = new Set<string>();
  for (let i = 0; i < unique.length; i += UNSUBSCRIBE_LOOKUP_CHUNK) {
    const chunk = unique.slice(i, i + UNSUBSCRIBE_LOOKUP_CHUNK);
    const rows = await db
      .select({ email: unsubscribes.email })
      .from(unsubscribes)
      .where(and(eq(unsubscribes.userId, userId), inArray(unsubscribes.email, chunk)));
    for (const row of rows) suppressed.add(row.email.toLowerCase());
  }
  return suppressed;
}

/**
 * Contacts accepted per `POST /api/contacts/batch` request. With MAX_TAGS_PER_IMPORTED_CONTACT this
 * keeps the import (lookups plus one batch of multi-row inserts) under D1's 1,000 queries per
 * Worker invocation.
 */
export const MAX_CONTACTS_PER_IMPORT = 1_000;
/** Tags that may be attached to one imported contact. */
export const MAX_TAGS_PER_IMPORTED_CONTACT = 20;
/** Lookup chunk for id/email `IN (...)` lists: userId + 90 values stays under D1's 100 parameters. */
const LOOKUP_CHUNK = 90;

interface ImportContact {
  email?: unknown;
  name?: unknown;
  timezone?: unknown;
  tagIds?: unknown;
  metadata?: unknown;
}

function isValidImportEmail(value: unknown): value is string {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

/** Returns the de-duplicated tag ids of an imported contact, or null when the value is malformed. */
function parseImportTagIds(value: unknown): string[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > MAX_TAGS_PER_IMPORTED_CONTACT) return null;
  if (!value.every((id) => typeof id === 'string' && id.trim() !== '')) return null;
  return Array.from(new Set(value.map((id: string) => id.trim())));
}

/** Returns the subset of `tagIds` owned by `userId`. */
async function findOwnedTagIds(db: Database, userId: string, tagIds: string[]): Promise<Set<string>> {
  const owned = new Set<string>();
  for (let i = 0; i < tagIds.length; i += LOOKUP_CHUNK) {
    const rows = await db
      .select({ id: tags.id })
      .from(tags)
      .where(and(eq(tags.userId, userId), inArray(tags.id, tagIds.slice(i, i + LOOKUP_CHUNK))));
    for (const row of rows) owned.add(row.id);
  }
  return owned;
}

/** Returns the subset of `emails` (lowercased) that already exist as contacts of `userId`. */
async function findExistingContactEmails(db: Database, userId: string, emails: string[]): Promise<Set<string>> {
  const existing = new Set<string>();
  for (let i = 0; i < emails.length; i += LOOKUP_CHUNK) {
    const rows = await db
      .select({ email: contacts.email })
      .from(contacts)
      .where(and(eq(contacts.userId, userId), inArray(contacts.email, emails.slice(i, i + LOOKUP_CHUNK))));
    for (const row of rows) existing.add(row.email.toLowerCase());
  }
  return existing;
}

/**
 * GET /api/contacts
 * Returns paginated audience contacts with search, tag, status, and timezone filters.
 */
contactsRouter.get('/', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');

  const page = Math.max(1, parseInt(c.req.query('page') || '1', 10));
  const limit = Math.min(100, Math.max(1, parseInt(c.req.query('limit') || '50', 10)));
  const offset = (page - 1) * limit;

  const search = c.req.query('search')?.trim();
  const status = c.req.query('status');
  const timezone = c.req.query('timezone');
  const tagId = c.req.query('tagId');

  const conditions = [eq(contacts.userId, user.id)];

  if (status && ['subscribed', 'unsubscribed', 'bounced'].includes(status)) {
    conditions.push(eq(contacts.status, status as any));
  }

  if (timezone) {
    conditions.push(eq(contacts.timezone, timezone));
  }

  if (search) {
    conditions.push(like(contacts.email, `%${search}%`));
  }

  if (tagId) {
    const taggedContactIds = await db
      .select({ contactId: contactTags.contactId })
      .from(contactTags)
      .where(eq(contactTags.tagId, tagId));
    
    const ids = taggedContactIds.map((t) => t.contactId);
    if (ids.length === 0) {
      return c.json<ApiResponse>({
        success: true,
        data: { items: [], total: 0, page, limit },
        timestamp: Date.now(),
      });
    }
    conditions.push(inArray(contacts.id, ids));
  }

  const where = and(...conditions);

  const [totalResult, items] = await Promise.all([
    db.select({ count: count() }).from(contacts).where(where),
    db.query.contacts.findMany({
      where,
      orderBy: [desc(contacts.createdAt)],
      limit,
      offset,
      with: {
        contactTags: {
          with: {
            tag: true,
          },
        },
      },
    }),
  ]);

  const total = totalResult[0]?.count ?? 0;

  return c.json<ApiResponse>({
    success: true,
    data: {
      items,
      total,
      page,
      limit,
    },
    timestamp: Date.now(),
  });
});

/**
 * POST /api/contacts
 * Creates a single subscriber contact.
 */
contactsRouter.post('/', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    email?: string;
    name?: string;
    firstName?: string;
    lastName?: string;
    timezone?: string;
    tagIds?: unknown;
    metadata?: Record<string, unknown>;
  };

  if (!body.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Invalid or missing email address',
        timestamp: Date.now(),
      },
      400
    );
  }

  const tagIds = parseImportTagIds(body.tagIds);
  if (!tagIds) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: `tagIds must be an array of at most ${MAX_TAGS_PER_IMPORTED_CONTACT} tag ids`,
        timestamp: Date.now(),
      },
      400
    );
  }

  if (tagIds.length > 0) {
    const ownedTagIds = await findOwnedTagIds(db, user.id, tagIds);
    if (ownedTagIds.size !== tagIds.length) {
      return c.json<ApiResponse>(
        {
          success: false,
          error: 'One or more tags were not found',
          timestamp: Date.now(),
        },
        400
      );
    }
  }

  const email = body.email.toLowerCase().trim();
  const timezone = body.timezone && isValidTimezone(body.timezone) ? body.timezone : 'UTC';
  const now = Math.floor(Date.now() / 1000);

  // Check duplicate
  const existing = await db.query.contacts.findFirst({
    where: and(eq(contacts.userId, user.id), eq(contacts.email, email)),
  });

  if (existing) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Contact already exists with this email address',
        timestamp: Date.now(),
      },
      409
    );
  }

  const suppressed = await findUnsubscribedEmails(db, user.id, [email]);
  if (suppressed.has(email)) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'This address unsubscribed from your newsletter and cannot be re-added',
        timestamp: Date.now(),
      },
      409
    );
  }

  if (await isEmailSuppressed(db, user.id, email)) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'This address bounced or reported your newsletter as spam and cannot be re-added',
        timestamp: Date.now(),
      },
      409
    );
  }

  const resolvedName =
    (typeof body.name === 'string' && body.name.trim()) ||
    [
      typeof body.firstName === 'string' ? body.firstName.trim() : '',
      typeof body.lastName === 'string' ? body.lastName.trim() : '',
    ]
      .filter(Boolean)
      .join(' ')
      .trim() ||
    null;

  const contactId = crypto.randomUUID();
  const newContact = {
    id: contactId,
    userId: user.id,
    email,
    name: resolvedName,
    timezone,
    status: 'subscribed' as const,
    metadata: body.metadata ? JSON.stringify(body.metadata) : null,
    createdAt: now,
    updatedAt: now,
  };

  await db.insert(contacts).values(newContact);

  if (tagIds.length > 0) {
    await db
      .insert(contactTags)
      .values(tagIds.map((tagId) => ({ contactId, tagId, createdAt: now })))
      .onConflictDoNothing();
  }

  await enqueueWebhookEvent(
    db,
    c.env,
    user.id,
    'subscriber.created',
    {
      contactId,
      email,
      name: newContact.name,
      timezone,
      source: 'api',
    },
    now
  );

  return c.json<ApiResponse>({
    success: true,
    data: newContact,
    timestamp: Date.now(),
  });
});

/**
 * POST /api/contacts/batch
 * Batch imports contacts (e.g., from CSV uploads).
 */
contactsRouter.post('/batch', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    contacts?: unknown;
  };

  if (!body.contacts || !Array.isArray(body.contacts) || body.contacts.length === 0) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Contacts array is empty or invalid',
        timestamp: Date.now(),
      },
      400
    );
  }

  if (body.contacts.length > MAX_CONTACTS_PER_IMPORT) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: `At most ${MAX_CONTACTS_PER_IMPORT} contacts can be imported per request`,
        timestamp: Date.now(),
      },
      413
    );
  }

  const items = body.contacts as unknown[];
  const now = Math.floor(Date.now() / 1000);
  let skippedCount = 0;
  let suppressedCount = 0;

  // 1. Normalize, validate, and de-duplicate the request itself
  const candidates: Array<{ email: string; item: ImportContact; tagIds: string[] }> = [];
  const seenEmails = new Set<string>();
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') {
      skippedCount++;
      continue;
    }
    const item = raw as ImportContact;
    if (!isValidImportEmail(item.email)) {
      skippedCount++;
      continue;
    }
    const tagIds = parseImportTagIds(item.tagIds);
    if (!tagIds) {
      return c.json<ApiResponse>(
        {
          success: false,
          error: `tagIds must be an array of at most ${MAX_TAGS_PER_IMPORTED_CONTACT} tag ids`,
          timestamp: Date.now(),
        },
        400
      );
    }
    const email = item.email.toLowerCase().trim();
    if (seenEmails.has(email)) {
      skippedCount++;
      continue;
    }
    seenEmails.add(email);
    candidates.push({ email, item, tagIds });
  }

  // 2. Every referenced tag must belong to the creator
  const requestedTagIds = Array.from(new Set(candidates.flatMap((candidate) => candidate.tagIds)));
  const ownedTagIds = await findOwnedTagIds(db, user.id, requestedTagIds);
  if (ownedTagIds.size !== requestedTagIds.length) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'One or more tags were not found',
        timestamp: Date.now(),
      },
      400
    );
  }

  // 3. Skip addresses that unsubscribed, bounced, complained or already exist
  const candidateEmails = candidates.map((candidate) => candidate.email);
  const [unsubscribed, bounced, existing] = await Promise.all([
    findUnsubscribedEmails(db, user.id, candidateEmails),
    findSuppressedEmails(db, user.id, candidateEmails),
    findExistingContactEmails(db, user.id, candidateEmails),
  ]);
  const suppressed = new Set([...unsubscribed, ...bounced]);

  const contactRows: Array<typeof contacts.$inferInsert> = [];
  const contactTagRows: Array<typeof contactTags.$inferInsert> = [];
  for (const { email, item, tagIds } of candidates) {
    if (suppressed.has(email)) {
      skippedCount++;
      suppressedCount++;
      continue;
    }
    if (existing.has(email)) {
      skippedCount++;
      continue;
    }
    const contactId = crypto.randomUUID();
    contactRows.push({
      id: contactId,
      userId: user.id,
      email,
      name: typeof item.name === 'string' && item.name ? item.name : null,
      timezone: typeof item.timezone === 'string' && isValidTimezone(item.timezone) ? item.timezone : 'UTC',
      status: 'subscribed' as const,
      metadata: item.metadata ? JSON.stringify(item.metadata) : null,
      createdAt: now,
      updatedAt: now,
    });
    for (const tagId of tagIds) {
      contactTagRows.push({ contactId, tagId, createdAt: now });
    }
  }

  // 4. Write contacts and their tags in one transaction of chunked multi-row inserts.
  //    `onConflictDoNothing` makes a contact added concurrently with this import a no-op; the
  //    returned ids give the exact number inserted.
  let importedCount = 0;
  if (contactRows.length > 0) {
    const contactStatements = chunk(contactRows, rowsPerInsert(contacts)).map((rowsChunk) =>
      db.insert(contacts).values(rowsChunk).onConflictDoNothing().returning({ id: contacts.id })
    );
    const tagStatements = chunk(contactTagRows, rowsPerInsert(contactTags)).map((rowsChunk) =>
      db.insert(contactTags).values(rowsChunk).onConflictDoNothing()
    );
    const [firstStatement, ...otherStatements] = [...contactStatements, ...tagStatements];
    try {
      const results = await db.batch([firstStatement!, ...otherStatements]);
      for (let i = 0; i < contactStatements.length; i++) {
        importedCount += (results[i] as Array<{ id: string }>).length;
      }
    } catch (error) {
      // The batch is one transaction, so on any failure (for example a tag row whose contact a
      // concurrent import created first, violating its foreign key) nothing was written and a
      // retry is safe.
      console.error(
        `[Contacts] requestId=${c.get('requestId')} batch import for user ${user.id} failed:`,
        (error as Error).message
      );
      return c.json<ApiResponse>(
        {
          success: false,
          error: 'The import could not be saved. No contacts were imported; please retry.',
          timestamp: Date.now(),
        },
        500
      );
    }
  }
  skippedCount += contactRows.length - importedCount;

  return c.json<ApiResponse>({
    success: true,
    data: {
      importedCount,
      skippedCount,
      suppressedCount,
      totalProcessed: items.length,
    },
    timestamp: Date.now(),
  });
});

/**
 * PUT /api/contacts/:id
 * Updates contact name, timezone, status, or metadata.
 */
contactsRouter.put('/:id', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    name?: string;
    timezone?: string;
    status?: 'subscribed' | 'unsubscribed' | 'bounced';
    metadata?: unknown;
    tagIds?: unknown;
  };
  const now = Math.floor(Date.now() / 1000);

  const existing = await db.query.contacts.findFirst({
    where: and(eq(contacts.id, id), eq(contacts.userId, user.id)),
  });

  if (!existing) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Contact not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  let validatedTagIds: string[] | null = null;
  if (body.tagIds !== undefined) {
    validatedTagIds = parseImportTagIds(body.tagIds);
    if (!validatedTagIds) {
      return c.json<ApiResponse>(
        {
          success: false,
          error: `tagIds must be an array of at most ${MAX_TAGS_PER_IMPORTED_CONTACT} tag ids`,
          timestamp: Date.now(),
        },
        400
      );
    }
    if (validatedTagIds.length > 0) {
      const ownedTagIds = await findOwnedTagIds(db, user.id, validatedTagIds);
      if (ownedTagIds.size !== validatedTagIds.length) {
        return c.json<ApiResponse>(
          {
            success: false,
            error: 'One or more tags were not found',
            timestamp: Date.now(),
          },
          400
        );
      }
    }
  }

  const updates: Partial<typeof existing> = {
    updatedAt: now,
  };

  if (body.name !== undefined) updates.name = body.name;
  if (body.timezone && isValidTimezone(body.timezone)) updates.timezone = body.timezone;
  if (body.status && ['subscribed', 'unsubscribed', 'bounced'].includes(body.status)) {
    if (body.status === 'subscribed' && existing.status !== 'subscribed') {
      // Only the recipient can opt back in (through the double opt-in form); a creator cannot
      // re-subscribe an address that unsubscribed, and nobody can re-subscribe one that bounced
      // or complained.
      const email = existing.email.toLowerCase();
      const [unsubscribed, bounced] = await Promise.all([
        findUnsubscribedEmails(db, user.id, [email]),
        isEmailSuppressed(db, user.id, email),
      ]);
      if (existing.status === 'bounced' || bounced) {
        return c.json<ApiResponse>(
          {
            success: false,
            error: 'This address bounced or reported your newsletter as spam and cannot be re-subscribed',
            timestamp: Date.now(),
          },
          409
        );
      }
      if (existing.status === 'unsubscribed' || unsubscribed.size > 0) {
        return c.json<ApiResponse>(
          {
            success: false,
            error: 'This contact is unsubscribed and cannot be re-subscribed by the creator',
            timestamp: Date.now(),
          },
          409
        );
      }
    }
    updates.status = body.status;
  }
  if (body.metadata) {
    updates.metadata = typeof body.metadata === 'string' ? body.metadata : JSON.stringify(body.metadata);
  }

  await db.update(contacts).set(updates).where(eq(contacts.id, id));

  if (body.status === 'bounced') {
    // Survives deleting and re-adding the contact.
    await recordSuppression(db, {
      userId: user.id,
      email: existing.email,
      reason: 'bounce',
      detail: 'Contact marked as bounced by the creator',
      now,
    });
  }

  if (body.status === 'bounced' && existing.status !== 'bounced') {
    await enqueueWebhookEvent(
      db,
      c.env,
      user.id,
      'email.bounced',
      {
        contactId: id,
        email: existing.email,
        reason: 'Contact marked as bounced',
      },
      now
    );
  }

  if (validatedTagIds !== null) {
    await db.delete(contactTags).where(eq(contactTags.contactId, id));
    if (validatedTagIds.length > 0) {
      await db
        .insert(contactTags)
        .values(validatedTagIds.map((tagId) => ({ contactId: id, tagId, createdAt: now })))
        .onConflictDoNothing();
    }
  }

  const updated = await db.query.contacts.findFirst({
    where: eq(contacts.id, id),
  });

  return c.json<ApiResponse>({
    success: true,
    data: updated,
    timestamp: Date.now(),
  });
});

/**
 * DELETE /api/contacts/:id
 * Deletes a contact record.
 */
contactsRouter.delete('/:id', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');

  const existing = await db.query.contacts.findFirst({
    where: and(eq(contacts.id, id), eq(contacts.userId, user.id)),
  });

  if (!existing) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Contact not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  await db.delete(contacts).where(eq(contacts.id, id));

  return c.json<ApiResponse>({
    success: true,
    message: 'Contact deleted successfully',
    timestamp: Date.now(),
  });
});

/**
 * GET /api/contacts/unsubscribes
 * Lists unsubscription records.
 */
contactsRouter.get('/unsubscribes', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');

  const items = await db.query.unsubscribes.findMany({
    where: eq(unsubscribes.userId, user.id),
    orderBy: [desc(unsubscribes.unsubscribedAt)],
    limit: 100,
  });

  return c.json<ApiResponse>({
    success: true,
    data: items,
    timestamp: Date.now(),
  });
});

/**
 * GET /api/tags
 * Lists creator's tags.
 */
contactsRouter.get('/tags/all', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');

  const items = await db.query.tags.findMany({
    where: eq(tags.userId, user.id),
  });

  return c.json<ApiResponse>({
    success: true,
    data: items,
    timestamp: Date.now(),
  });
});

/**
 * POST /api/tags
 * Creates an audience tag.
 */
contactsRouter.post('/tags', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    name?: string;
    color?: string;
  };

  if (!body.name) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Tag name is required',
        timestamp: Date.now(),
      },
      400
    );
  }

  const now = Math.floor(Date.now() / 1000);
  const newTag = {
    id: crypto.randomUUID(),
    userId: user.id,
    name: body.name.trim(),
    color: body.color || '#6366f1',
    createdAt: now,
  };

  await db.insert(tags).values(newTag);

  return c.json<ApiResponse>({
    success: true,
    data: newTag,
    timestamp: Date.now(),
  });
});

/**
 * DELETE /api/tags/:id
 * Deletes an audience tag.
 */
contactsRouter.delete('/tags/:id', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');

  const existing = await db.query.tags.findFirst({
    where: and(eq(tags.id, id), eq(tags.userId, user.id)),
  });

  if (!existing) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Tag not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  await db.delete(tags).where(eq(tags.id, id));

  return c.json<ApiResponse>({
    success: true,
    message: 'Tag deleted successfully',
    timestamp: Date.now(),
  });
});
