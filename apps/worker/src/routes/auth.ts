import { Hono } from 'hono';
import { SimplePool, type NostrEvent } from 'nostr-tools';
import { nip98AuthMiddleware } from '../middleware/auth';
import { nostrProfiles, creditLedger, users, eq } from '@nostr-newsletter/db';
import {
  acceptOwnedKind0Event,
  extractAuthorRelays,
  DEFAULT_BOOTSTRAP_RELAYS,
  parseAllowedOrigins,
  normalizeOrigin,
} from '@nostr-newsletter/core';
import { filterDiscoveredRelays } from './nostr';
import type { Bindings, Variables, ApiResponse } from '../types';

export const authRouter = new Hono<{ Bindings: Bindings; Variables: Variables }>();

// All auth routes require verified NIP-98 credentials
authRouter.use('*', nip98AuthMiddleware);

/**
 * POST /api/auth/login
 * Verifies NIP-98 signature, auto-provisions or retrieves user profile & balance.
 */
authRouter.post('/login', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');

  const profile = await db.query.nostrProfiles.findFirst({
    where: eq(nostrProfiles.userId, user.id),
  });

  const ledger = await db.query.creditLedger.findFirst({
    where: eq(creditLedger.userId, user.id),
  });

  return c.json<ApiResponse>({
    success: true,
    data: {
      user,
      profile: profile || null,
      balanceCredits: ledger?.balanceCredits ?? 0,
    },
    timestamp: Date.now(),
  });
});

/**
 * GET /api/auth/me
 * Returns current authenticated user, profile, and credit balance.
 */
authRouter.get('/me', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');

  const profile = await db.query.nostrProfiles.findFirst({
    where: eq(nostrProfiles.userId, user.id),
  });

  const ledger = await db.query.creditLedger.findFirst({
    where: eq(creditLedger.userId, user.id),
  });

  return c.json<ApiResponse>({
    success: true,
    data: {
      user,
      profile: profile || null,
      balanceCredits: ledger?.balanceCredits ?? 0,
    },
    timestamp: Date.now(),
  });
});

/**
 * POST /api/auth/profile/sync
 * Syncs creator profile from Nostr relays or accepts updated client metadata.
 */
authRouter.post('/profile/sync', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const now = Math.floor(Date.now() / 1000);

  try {
    let parsedProfile = null;
    let writeRelays = DEFAULT_BOOTSTRAP_RELAYS;

    // A client-supplied profile is stored only after the signature and author check.
    // Omitting the event still loads kind 0 from relays, and that copy is checked the same way.
    const body = ((await c.req.json().catch(() => ({}))) || {}) as { profileEvent?: NostrEvent };
    if (body.profileEvent) {
      const accepted = acceptOwnedKind0Event(body.profileEvent, user.pubkey);
      if (!accepted.ok) {
        return c.json<ApiResponse>(
          {
            success: false,
            error: accepted.error,
            timestamp: Date.now(),
          },
          400
        );
      }
      parsedProfile = accepted.profile;
    } else {
      // Discover NIP-65 relays and fetch Kind 0 metadata via WebSocket pool
      const pool = new SimplePool();
      try {
        const nip65Events = await pool.querySync(DEFAULT_BOOTSTRAP_RELAYS, {
          kinds: [10002],
          authors: [user.pubkey],
          limit: 1,
        });

        if (nip65Events.length > 0 && nip65Events[0]) {
          const relaySet = extractAuthorRelays(user.pubkey, nip65Events[0].tags);
          const discovered = filterDiscoveredRelays(relaySet.writeRelays, [], c.env);
          if (discovered.length > 0) writeRelays = discovered;
        }

        const profileEvents = await pool.querySync(writeRelays, {
          kinds: [0],
          authors: [user.pubkey],
          limit: 1,
        });

        if (profileEvents.length > 0 && profileEvents[0]) {
          const accepted = acceptOwnedKind0Event(profileEvents[0], user.pubkey);
          if (accepted.ok) parsedProfile = accepted.profile;
        }
      } finally {
        // Close every socket opened above: the bootstrap relays and any discovered write relays.
        pool.close([...new Set([...DEFAULT_BOOTSTRAP_RELAYS, ...writeRelays])]);
      }
    }

    if (!parsedProfile) {
      return c.json<ApiResponse>(
        {
          success: false,
          error: 'No Kind 0 profile event found on discovered relays',
          timestamp: Date.now(),
        },
        404
      );
    }

    const existing = await db.query.nostrProfiles.findFirst({
      where: eq(nostrProfiles.userId, user.id),
    });

    const profileData = {
      pubkey: user.pubkey,
      name: parsedProfile.name || null,
      displayName: parsedProfile.displayName || null,
      about: parsedProfile.about || null,
      picture: parsedProfile.picture || null,
      banner: parsedProfile.banner || null,
      nip05: parsedProfile.nip05 || null,
      lud16: parsedProfile.lud16 || null,
      relays: JSON.stringify(writeRelays),
      syncedAt: now,
    };

    if (existing) {
      await db.update(nostrProfiles).set(profileData).where(eq(nostrProfiles.id, existing.id));
    } else {
      await db.insert(nostrProfiles).values({
        id: crypto.randomUUID(),
        userId: user.id,
        ...profileData,
      });
    }

    const updatedProfile = await db.query.nostrProfiles.findFirst({
      where: eq(nostrProfiles.userId, user.id),
    });

    return c.json<ApiResponse>({
      success: true,
      data: updatedProfile,
      timestamp: Date.now(),
    });
  } catch (error) {
    console.error(`[Auth /profile/sync] requestId=${c.get('requestId')} failed:`, error);
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Profile sync failed',
        timestamp: Date.now(),
      },
      500
    );
  }
});

/**
 * GET /api/auth/allowed-origins
 * Returns the creator's configured allowed domains for form embedding.
 */
authRouter.get('/allowed-origins', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');

  const currentUser = await db.query.users.findFirst({
    where: eq(users.id, user.id),
  });

  const rawOrigins = currentUser?.allowedOrigins || user.allowedOrigins || null;
  const origins = parseAllowedOrigins(rawOrigins);

  return c.json<ApiResponse<{ allowedOrigins: string[] }>>({
    success: true,
    data: {
      allowedOrigins: origins,
    },
    timestamp: Date.now(),
  });
});

/**
 * PUT /api/auth/allowed-origins
 * Updates creator's allowed domains for CORS & form embedding authorization.
 */
authRouter.put('/allowed-origins', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const now = Math.floor(Date.now() / 1000);

  const body = (await c.req.json().catch(() => ({}))) as { allowedOrigins?: string[] | string };
  const parsedList = parseAllowedOrigins(body.allowedOrigins);

  const normalizedList = parsedList
    .map((origin) => (origin === '*' ? '*' : normalizeOrigin(origin) || origin.trim().toLowerCase()))
    .filter(Boolean);

  const jsonValue = normalizedList.length > 0 ? JSON.stringify(normalizedList) : null;

  await db
    .update(users)
    .set({
      allowedOrigins: jsonValue,
      updatedAt: now,
    })
    .where(eq(users.id, user.id));

  return c.json<ApiResponse<{ allowedOrigins: string[] }>>({
    success: true,
    data: {
      allowedOrigins: normalizedList,
    },
    message: 'Allowed origin domains updated successfully.',
    timestamp: Date.now(),
  });
});
