import { describe, expect, it } from 'vitest';
import { finalizeEvent, generateSecretKey, getPublicKey, type SignedNostrEvent } from '@nostr-newsletter/core';
import { selectLatestProfileEvent } from '../lib/profile-event';

/** A signed event as a relay delivers it: plain JSON, without nostr-tools' cached verification flag. */
function signedEvent(secretKey: Uint8Array, kind: number, createdAt: number, name: string): SignedNostrEvent {
  const event = finalizeEvent({ kind, created_at: createdAt, tags: [], content: JSON.stringify({ name }) }, secretKey);
  return JSON.parse(JSON.stringify(event)) as SignedNostrEvent;
}

describe('selectLatestProfileEvent', () => {
  it("picks the author's newest validly signed kind-0, ignoring zappers, forgeries and other kinds", () => {
    const authorKey = generateSecretKey();
    const author = getPublicKey(authorKey);
    const olderProfile = signedEvent(authorKey, 0, 1_000, 'old');
    const currentProfile = signedEvent(authorKey, 0, 2_000, 'current');
    const forgedNewer = { ...signedEvent(authorKey, 0, 4_000, 'real'), content: JSON.stringify({ name: 'forged' }) };
    const zapperProfile = signedEvent(generateSecretKey(), 0, 5_000, 'zapper');
    const newerNote = signedEvent(authorKey, 1, 6_000, 'note');

    const selected = selectLatestProfileEvent(author, [
      zapperProfile,
      olderProfile,
      forgedNewer,
      newerNote,
      currentProfile,
    ]);

    expect(selected?.id).toBe(currentProfile.id);
  });

  it('returns null when no event is a valid profile of the author', () => {
    const author = getPublicKey(generateSecretKey());
    const zapperProfile = signedEvent(generateSecretKey(), 0, 5_000, 'zapper');

    expect(selectLatestProfileEvent(author, [zapperProfile])).toBeNull();
  });
});
