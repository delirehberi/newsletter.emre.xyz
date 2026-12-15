import { describe, expect, it } from 'vitest';
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools';
import { acceptOwnedKind0Event } from '../src/nostr/parsers/profile';

function signedKind0(secretKey: Uint8Array, content: Record<string, unknown>) {
  return finalizeEvent(
    {
      kind: 0,
      created_at: 1_700_000_000,
      tags: [],
      content: JSON.stringify(content),
    },
    secretKey
  );
}

describe('Security: owned kind 0 profile events', () => {
  it('Security: accepts a kind 0 event signed by the account', () => {
    const secretKey = generateSecretKey();
    const pubkey = getPublicKey(secretKey);
    const event = signedKind0(secretKey, { name: 'alice', nip05: 'alice@example.com' });

    const accepted = acceptOwnedKind0Event(event, pubkey);
    expect(accepted.ok).toBe(true);
    if (accepted.ok) {
      expect(accepted.profile.pubkey).toBe(pubkey);
      expect(accepted.profile.name).toBe('alice');
      expect(accepted.profile.nip05).toBe('alice@example.com');
    }
  });

  it('Security: rejects a kind 0 event signed by someone else', () => {
    const owner = getPublicKey(generateSecretKey());
    const event = signedKind0(generateSecretKey(), { name: 'alice' });

    const accepted = acceptOwnedKind0Event(event, owner);
    expect(accepted.ok).toBe(false);
    if (!accepted.ok) expect(accepted.error).toMatch(/signed by this account/i);
  });

  it('Security: rejects a kind 0 event whose signature does not match its content', () => {
    const secretKey = generateSecretKey();
    const pubkey = getPublicKey(secretKey);
    const event = signedKind0(secretKey, { name: 'alice' });
    const tampered = { ...event, content: JSON.stringify({ name: 'support' }) };

    const accepted = acceptOwnedKind0Event(tampered, pubkey);
    expect(accepted.ok).toBe(false);
    if (!accepted.ok) expect(accepted.error).toMatch(/signature/i);
  });

  it('Security: rejects a signed event that is not kind 0', () => {
    const secretKey = generateSecretKey();
    const pubkey = getPublicKey(secretKey);
    const note = finalizeEvent(
      { kind: 1, created_at: 1_700_000_000, tags: [], content: 'hello' },
      secretKey
    );

    const accepted = acceptOwnedKind0Event(note, pubkey);
    expect(accepted.ok).toBe(false);
    if (!accepted.ok) expect(accepted.error).toMatch(/kind 0/i);
  });
});
