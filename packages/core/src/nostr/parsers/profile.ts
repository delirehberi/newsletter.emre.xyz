/**
 * Kind 0 (Metadata) Parser
 * Extracts author profile details: name, display_name, about, picture, banner, nip05, lud16, website.
 */

import { verifyEvent, type NostrEvent } from 'nostr-tools';
import { pubkeyToNpub } from '../nip19';

export interface ParsedProfile {
  pubkey: string;
  npub: string;
  name?: string;
  displayName?: string;
  about?: string;
  picture?: string;
  banner?: string;
  nip05?: string;
  lud16?: string;
  website?: string;
  updatedAt: number;
}

export function parseProfileEvent(event: NostrEvent): ParsedProfile {
  if (event.kind !== 0) {
    throw new Error(`Expected Kind 0 event, got Kind ${event.kind}`);
  }

  let contentObj: Record<string, any> = {};
  try {
    contentObj = JSON.parse(event.content);
  } catch {
    // If invalid JSON, fallback to empty
    contentObj = {};
  }

  const npub = /^[0-9a-fA-F]{64}$/.test(event.pubkey) ? pubkeyToNpub(event.pubkey) : event.pubkey;

  return {
    pubkey: event.pubkey,
    npub,
    name: typeof contentObj.name === 'string' ? contentObj.name.trim() : undefined,
    displayName:
      typeof contentObj.display_name === 'string'
        ? contentObj.display_name.trim()
        : typeof contentObj.displayName === 'string'
          ? contentObj.displayName.trim()
          : undefined,
    about: typeof contentObj.about === 'string' ? contentObj.about.trim() : undefined,
    picture: typeof contentObj.picture === 'string' ? contentObj.picture.trim() : undefined,
    banner: typeof contentObj.banner === 'string' ? contentObj.banner.trim() : undefined,
    nip05: typeof contentObj.nip05 === 'string' ? contentObj.nip05.trim() : undefined,
    lud16: typeof contentObj.lud16 === 'string' ? contentObj.lud16.trim() : undefined,
    website: typeof contentObj.website === 'string' ? contentObj.website.trim() : undefined,
    updatedAt: event.created_at,
  };
}

export type OwnedKind0Result =
  | { ok: true; profile: ParsedProfile }
  | { ok: false; error: string };

/**
 * Accepts a kind 0 profile only when it is signed by `ownerPubkey`.
 * The event is copied field by field before `verifyEvent`: nostr-tools caches a verified flag on the
 * object, and a spread copy would keep that flag and skip the signature check.
 */
export function acceptOwnedKind0Event(event: unknown, ownerPubkey: string): OwnedKind0Result {
  if (!ownerPubkey || typeof ownerPubkey !== 'string') {
    return { ok: false, error: 'Profile event must be signed by this account' };
  }
  if (!event || typeof event !== 'object') {
    return { ok: false, error: 'Profile event must be a kind 0 event signed by this account' };
  }

  const raw = event as Partial<NostrEvent>;
  if (raw.kind !== 0) {
    return { ok: false, error: 'Profile event must be a kind 0 event signed by this account' };
  }
  if (typeof raw.pubkey !== 'string' || raw.pubkey.toLowerCase() !== ownerPubkey.toLowerCase()) {
    return { ok: false, error: 'Profile event must be signed by this account' };
  }
  if (
    typeof raw.id !== 'string' ||
    typeof raw.sig !== 'string' ||
    typeof raw.content !== 'string' ||
    typeof raw.created_at !== 'number' ||
    !Array.isArray(raw.tags)
  ) {
    return { ok: false, error: 'Profile event must be a kind 0 event signed by this account' };
  }

  const candidate: NostrEvent = {
    id: raw.id,
    pubkey: raw.pubkey,
    sig: raw.sig,
    kind: 0,
    created_at: raw.created_at,
    content: raw.content,
    tags: raw.tags.map((tag) => (Array.isArray(tag) ? tag.map((value) => String(value)) : [])),
  };

  try {
    if (!verifyEvent(candidate)) {
      return { ok: false, error: 'Profile event signature is invalid' };
    }
  } catch {
    return { ok: false, error: 'Profile event signature is invalid' };
  }

  return { ok: true, profile: parseProfileEvent(candidate) };
}

export interface AuthorProfileInput {
  pubkey?: string | null;
  npub?: string | null;
  name?: string | null;
  displayName?: string | null;
  about?: string | null;
  picture?: string | null;
  banner?: string | null;
  nip05?: string | null;
  lud16?: string | null;
  website?: string | null;
  updatedAt?: number | null;
}

/**
 * Resolves the best human-readable display name for an author.
 * Priority: displayName -> name -> nip05 -> fallback.
 */
export function getAuthorDisplayName(
  profile?: AuthorProfileInput | null,
  fallbackNpub?: string
): string {
  const cleanDisplayName = profile?.displayName?.trim();
  if (cleanDisplayName && !cleanDisplayName.startsWith('npub1') && !cleanDisplayName.startsWith('nprofile1')) {
    return cleanDisplayName;
  }

  const cleanName = profile?.name?.trim();
  if (cleanName && !cleanName.startsWith('npub1') && !cleanName.startsWith('nprofile1')) {
    return cleanName;
  }

  const cleanNip05 = profile?.nip05?.trim();
  if (cleanNip05) {
    return cleanNip05;
  }

  // If displayName was set to a shorthand npub, check fallback
  if (cleanDisplayName) {
    return cleanDisplayName;
  }
  if (cleanName) {
    return cleanName;
  }

  if (fallbackNpub && !fallbackNpub.startsWith('npub1') && !fallbackNpub.startsWith('nprofile1')) {
    return fallbackNpub;
  }

  return 'Nostr Creator';
}

/**
 * Resolves the primary handle or NIP-05 address for an author.
 * Priority: nip05 -> name -> displayName -> fallback.
 */
export function getAuthorHandleOrNip05(
  profile?: AuthorProfileInput | null,
  fallbackNpub?: string
): string {
  if (profile?.nip05 && profile.nip05.trim().length > 0) {
    return profile.nip05.trim();
  }
  const cleanName = profile?.name?.trim();
  if (cleanName && !cleanName.startsWith('npub1') && !cleanName.startsWith('nprofile1')) {
    return `@${cleanName.replace(/^@/, '')}`;
  }
  const cleanDisplayName = profile?.displayName?.trim();
  if (cleanDisplayName && !cleanDisplayName.startsWith('npub1') && !cleanDisplayName.startsWith('nprofile1')) {
    return cleanDisplayName;
  }
  if (fallbackNpub && !fallbackNpub.startsWith('npub1') && !fallbackNpub.startsWith('nprofile1')) {
    return fallbackNpub;
  }
  return '';
}


/**
 * Comprehensive identity descriptor for UI panels and emails.
 */
export function formatNostrIdentity(
  profile?: AuthorProfileInput | null,
  fallbackNpub?: string
): {
  displayName: string;
  handle: string;
  nip05?: string;
  hasNip05: boolean;
  npub?: string;
} {
  const npub = profile?.npub || fallbackNpub;
  const nip05 = profile?.nip05 && profile.nip05.trim().length > 0 ? profile.nip05.trim() : undefined;
  const displayName = getAuthorDisplayName(profile, fallbackNpub);
  const handle = getAuthorHandleOrNip05(profile, fallbackNpub);

  return {
    displayName,
    handle,
    nip05,
    hasNip05: Boolean(nip05),
    npub: npub || undefined,
  };
}

