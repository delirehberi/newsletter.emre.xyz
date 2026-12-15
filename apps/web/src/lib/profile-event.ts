import {
  DEFAULT_BOOTSTRAP_RELAYS,
  fetchEventsFromRelays,
  verifyEvent,
  type SignedNostrEvent,
} from '@nostr-newsletter/core';

const PROFILE_KIND = 0;

/**
 * Picks the author's current kind-0 profile: signed by `pubkey`, valid signature, newest
 * `created_at` (ties broken by lowest id, as NIP-01 does for replaceable events).
 */
export function selectLatestProfileEvent(
  pubkey: string,
  events: readonly SignedNostrEvent[]
): SignedNostrEvent | null {
  const author = pubkey.toLowerCase();
  let latest: SignedNostrEvent | null = null;
  for (const event of events) {
    if (event.kind !== PROFILE_KIND || event.pubkey.toLowerCase() !== author || !verifyEvent(event)) {
      continue;
    }
    const isNewer =
      !latest ||
      event.created_at > latest.created_at ||
      (event.created_at === latest.created_at && event.id < latest.id);
    if (isNewer) {
      latest = event;
    }
  }
  return latest;
}

/** Fetches the newest verified kind-0 profile of `pubkey` from the bootstrap relays. */
export async function fetchLatestProfileEvent(
  pubkey: string,
  timeoutMs: number
): Promise<SignedNostrEvent | null> {
  const events = await fetchEventsFromRelays(
    DEFAULT_BOOTSTRAP_RELAYS,
    [{ kinds: [PROFILE_KIND], authors: [pubkey], limit: 1 }],
    { timeoutMs }
  );
  return selectLatestProfileEvent(pubkey, events);
}
