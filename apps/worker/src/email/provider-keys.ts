import { providerKeys, eq, and } from '@nostr-newsletter/db';
import type { Database, ProviderKey } from '@nostr-newsletter/db';

export type ProviderKeyResolution = { ok: true; providerKey: ProviderKey | null } | { ok: false };

/**
 * Resolves the provider key to send with, restricted to keys owned by `userId`.
 * An explicit `providerKeyId` that is not owned by the user yields `{ ok: false }`.
 * Without an explicit id, the user's default key is used, then any of their keys,
 * then `null` (the platform's built-in sender).
 */
export async function resolveOwnedProviderKey(
  db: Database,
  userId: string,
  providerKeyId?: string
): Promise<ProviderKeyResolution> {
  if (providerKeyId) {
    const owned = await db.query.providerKeys.findFirst({
      where: and(eq(providerKeys.id, providerKeyId), eq(providerKeys.userId, userId)),
    });
    return owned ? { ok: true, providerKey: owned } : { ok: false };
  }

  const defaultKey = await db.query.providerKeys.findFirst({
    where: and(eq(providerKeys.userId, userId), eq(providerKeys.isDefault, true)),
  });
  if (defaultKey) {
    return { ok: true, providerKey: defaultKey };
  }

  const anyKey = await db.query.providerKeys.findFirst({
    where: eq(providerKeys.userId, userId),
  });
  return { ok: true, providerKey: anyKey ?? null };
}
