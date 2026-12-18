import { describe, it, expect } from 'vitest';
import { normalizeRelayUrl, parseNip65Tags } from '../nip65';

describe('normalizeRelayUrl', () => {
  it('defaults bare hosts to wss://', () => {
    expect(normalizeRelayUrl('relay.damus.io')).toBe('wss://relay.damus.io');
  });

  it('maps https:// and http:// inputs to wss:// and ws://', () => {
    expect(normalizeRelayUrl('https://relay.damus.io')).toBe('wss://relay.damus.io');
    expect(normalizeRelayUrl('http://localhost:7777')).toBe('ws://localhost:7777');
  });

  it('keeps the path case and lowercases only the scheme and host', () => {
    expect(normalizeRelayUrl('WSS://Relay.Example.COM/NostrPath/V1')).toBe('wss://relay.example.com/NostrPath/V1');
  });

  it('strips a trailing slash and trims whitespace', () => {
    expect(normalizeRelayUrl('  wss://nos.lol/  ')).toBe('wss://nos.lol');
    expect(normalizeRelayUrl('wss://relay.example.com/nostr/')).toBe('wss://relay.example.com/nostr');
  });

  it('throws on input that is not a valid relay URL', () => {
    expect(() => normalizeRelayUrl('wss://')).toThrow();
    expect(() => normalizeRelayUrl('ftp://relay.example.com')).toThrow('Unsupported relay URL scheme');
  });
});

describe('parseNip65Tags', () => {
  it('skips relay tags that cannot be normalized and keeps the valid ones', () => {
    const relays = parseNip65Tags([
      ['r', 'ftp://broken.example.com'],
      ['r', 'https://relay.damus.io', 'write'],
    ]);

    expect(relays).toEqual([{ url: 'wss://relay.damus.io', read: false, write: true }]);
  });
});
