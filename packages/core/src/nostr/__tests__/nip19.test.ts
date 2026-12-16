import { describe, it, expect } from 'vitest';
import { generateSecretKey, getPublicKey } from 'nostr-tools';
import {
  decodeNip19,
  nsecToSecretKey,
  secretKeyToNsec,
  normalizeToHexPubkey,
  pubkeyToNpub,
  noteIdToNote,
} from '../nip19';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function flipLastChar(value: string): string {
  const last = value.at(-1);
  const replacement = last === 'q' ? 'p' : 'q';
  return `${value.slice(0, -1)}${replacement}`;
}

function captureErrorMessage(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  throw new Error('Expected function to throw');
}

describe('Security: NIP-19 secret input redaction', () => {
  const secretKey = generateSecretKey();
  const secretHex = bytesToHex(secretKey);
  const validNsec = secretKeyToNsec(secretKey);
  const secretPayloadFragment = validNsec.slice(5, 35);
  const validPubkey = getPublicKey(secretKey);
  const validNpub = pubkeyToNpub(validPubkey);

  it('decodes valid nsec and 64-character hex secret keys', () => {
    expect(nsecToSecretKey(validNsec)).toEqual(secretKey);
    expect(nsecToSecretKey(`  nostr:${validNsec}  `)).toEqual(secretKey);
    expect(nsecToSecretKey(secretHex)).toEqual(secretKey);
    expect(nsecToSecretKey(`nostr:${secretHex.toUpperCase()}`)).toEqual(secretKey);

    const decoded = decodeNip19(validNsec);
    expect(decoded.type).toBe('nsec');
    expect(decoded.data).toEqual(secretKey);
  });

  it('throws fixed "Invalid nsec" from nsecToSecretKey and never echoes raw secret input', () => {
    const badChecksumNsec = flipLastChar(validNsec);
    const prefixedBadChecksum = `nostr:${badChecksumNsec}`;
    const invalidAlphabetNsec = `${validNsec.slice(0, 10)}b${validNsec.slice(11)}`;
    const shortNsec = 'nsec1!';
    const mixedCaseNsec = `NSEC1${validNsec.slice(5)}`;
    const transposedPrefixNsec = `nsce1${validNsec.slice(5)}`;
    const truncatedHexSecret = secretHex.slice(0, 63);
    const nonHexSecret = `${secretHex.slice(0, 63)}g`;

    const secretInputs = [
      badChecksumNsec,
      prefixedBadChecksum,
      invalidAlphabetNsec,
      shortNsec,
      mixedCaseNsec,
      transposedPrefixNsec,
      truncatedHexSecret,
      nonHexSecret,
      validNpub,
    ];

    for (const candidate of secretInputs) {
      const message = captureErrorMessage(() => nsecToSecretKey(candidate));
      expect(message).toBe('Invalid nsec');
      expect(message).not.toContain(candidate);
      expect(message).not.toContain(secretPayloadFragment);
      expect(message).not.toContain(secretHex.slice(0, 16));
    }

    expect(captureErrorMessage(() => nsecToSecretKey(''))).toBe('Invalid nsec');
    expect(captureErrorMessage(() => nsecToSecretKey('   '))).toBe('Invalid nsec');
  });

  it('never echoes raw input or upstream bech32 checksum hints from decodeNip19', () => {
    const badChecksumNsec = flipLastChar(validNsec);
    const prefixedBadChecksum = `nostr:${badChecksumNsec}`;
    const shortNsec = 'nsec1!';
    const transposedPrefixNsec = `nsce1${validNsec.slice(5)}`;
    const truncatedHexSecret = secretHex.slice(0, 63);

    for (const nsecCandidate of [badChecksumNsec, prefixedBadChecksum, shortNsec]) {
      const message = captureErrorMessage(() => decodeNip19(nsecCandidate));
      expect(message).toBe('Invalid nsec');
      expect(message).not.toContain(nsecCandidate);
      expect(message).not.toContain(badChecksumNsec);
      expect(message).not.toContain(secretPayloadFragment);
      expect(message).not.toMatch(/expected/i);
    }

    for (const otherSecretCandidate of [transposedPrefixNsec, truncatedHexSecret]) {
      const message = captureErrorMessage(() => decodeNip19(otherSecretCandidate));
      expect(message).toBe('Invalid NIP-19 string');
      expect(message).not.toContain(otherSecretCandidate);
      expect(message).not.toContain(secretPayloadFragment);
      expect(message).not.toContain(secretHex.slice(0, 16));
    }
  });

  it('never leaks an accidentally pasted nsec or secret hex in public NIP-19 helpers', () => {
    const badChecksumNsec = flipLastChar(validNsec);
    const truncatedHexSecret = secretHex.slice(0, 63);

    for (const fn of [
      () => normalizeToHexPubkey(validNsec),
      () => normalizeToHexPubkey(badChecksumNsec),
      () => normalizeToHexPubkey(truncatedHexSecret),
      () => pubkeyToNpub(validNsec),
      () => pubkeyToNpub(truncatedHexSecret),
      () => noteIdToNote(validNsec),
      () => noteIdToNote(truncatedHexSecret),
    ]) {
      const message = captureErrorMessage(fn);
      expect(message).not.toContain(validNsec);
      expect(message).not.toContain(badChecksumNsec);
      expect(message).not.toContain(secretPayloadFragment);
      expect(message).not.toContain(truncatedHexSecret);
    }
  });
});
