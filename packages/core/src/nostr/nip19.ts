/**
 * NIP-19 Entity Decoder and Encoder
 * Handles bech32 encoded entities: npub, nsec, note, nprofile, nevent, naddr.
 */

import { nip19 } from 'nostr-tools';

export interface DecodedEntity {
  type: 'npub' | 'nsec' | 'note' | 'nprofile' | 'nevent' | 'naddr';
  data: any;
}

/**
 * Decodes any NIP-19 bech32 Nostr string into its typed representation.
 * Never echoes raw input or upstream decoder messages, which can leak secret keys.
 */
export function decodeNip19(bech32String: string): DecodedEntity {
  if (!bech32String || typeof bech32String !== 'string') {
    throw new Error('Input must be a non-empty string');
  }

  const cleanInput = bech32String.trim().replace(/^nostr:/i, '');
  if (!cleanInput) {
    throw new Error('Input must be a non-empty string');
  }

  try {
    const decoded = nip19.decode(cleanInput);
    return {
      type: decoded.type as DecodedEntity['type'],
      data: decoded.data,
    };
  } catch {
    if (/^nsec/i.test(cleanInput)) {
      throw new Error('Invalid nsec');
    }
    throw new Error('Invalid NIP-19 string');
  }
}

/**
 * Safely extracts a 32-byte hex public key from either an npub, nprofile, or hex string.
 */
export function normalizeToHexPubkey(input: string): string {
  if (!input || typeof input !== 'string') {
    throw new Error('Invalid public key input');
  }

  const clean = input.trim().replace(/^nostr:/i, '');

  // If already 64-char hex
  if (/^[0-9a-fA-F]{64}$/.test(clean)) {
    return clean.toLowerCase();
  }

  // If npub or nprofile
  const decoded = decodeNip19(clean);
  if (decoded.type === 'npub') {
    return decoded.data as string;
  }
  if (decoded.type === 'nprofile') {
    return (decoded.data as { pubkey: string }).pubkey;
  }

  throw new Error('Input is not a valid public key identifier (expected npub, nprofile, or 64-char hex)');
}

/**
 * Encodes a 32-byte hex public key to an npub.
 */
export function pubkeyToNpub(hexPubkey: string): string {
  if (!hexPubkey || typeof hexPubkey !== 'string') {
    throw new Error('Invalid hex public key length');
  }
  const cleanHex = hexPubkey.trim().toLowerCase();
  if (!/^[0-9a-fA-F]{64}$/.test(cleanHex)) {
    throw new Error('Invalid hex public key length');
  }
  return nip19.npubEncode(cleanHex);
}

/**
 * Encodes a hex event ID to a note.
 */
export function noteIdToNote(hexEventId: string): string {
  if (!hexEventId || typeof hexEventId !== 'string') {
    throw new Error('Invalid hex event ID length');
  }
  const cleanHex = hexEventId.trim().toLowerCase();
  if (!/^[0-9a-fA-F]{64}$/.test(cleanHex)) {
    throw new Error('Invalid hex event ID length');
  }
  return nip19.noteEncode(cleanHex);
}

/**
 * Encodes a profile with optional relays to an nprofile.
 */
export function profileToNprofile(pubkey: string, relays: string[] = []): string {
  const cleanHex = normalizeToHexPubkey(pubkey);
  return nip19.nprofileEncode({
    pubkey: cleanHex,
    relays: relays.filter((r) => r.startsWith('wss://') || r.startsWith('ws://')),
  });
}

/**
 * Encodes an event reference with author and relays to an nevent.
 */
export function eventToNevent(eventId: string, author?: string, relays: string[] = []): string {
  return nip19.neventEncode({
    id: eventId,
    author: author ? normalizeToHexPubkey(author) : undefined,
    relays: relays.filter((r) => r.startsWith('wss://') || r.startsWith('ws://')),
  });
}

/**
 * Encodes a 32-byte secret key Uint8Array to an nsec.
 */
export function secretKeyToNsec(secretKey: Uint8Array): string {
  return nip19.nsecEncode(secretKey);
}

/**
 * Decodes an nsec or 64-character hex private key into a Uint8Array secret key.
 * Always throws a fixed "Invalid nsec" error without echoing user input.
 */
export function nsecToSecretKey(nsecOrHex: string): Uint8Array {
  if (!nsecOrHex || typeof nsecOrHex !== 'string') {
    throw new Error('Invalid nsec');
  }

  const clean = nsecOrHex.trim().replace(/^nostr:/i, '');
  if (!clean) {
    throw new Error('Invalid nsec');
  }

  if (/^[0-9a-fA-F]{64}$/.test(clean)) {
    const bytes = new Uint8Array(32);
    for (let i = 0; i < 32; i++) {
      bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return bytes;
  }

  let decoded: DecodedEntity;
  try {
    decoded = decodeNip19(clean);
  } catch {
    throw new Error('Invalid nsec');
  }

  if (decoded.type !== 'nsec' || !(decoded.data instanceof Uint8Array)) {
    throw new Error('Invalid nsec');
  }
  return decoded.data;
}

/**
 * Encodes a replaceable parameterized entity (e.g. Kind 30023 article) to an naddr.
 */
export function addressToNaddr(kind: number, pubkey: string, identifier: string, relays: string[] = []): string {
  return nip19.naddrEncode({
    kind,
    pubkey: normalizeToHexPubkey(pubkey),
    identifier,
    relays: relays.filter((r) => r.startsWith('wss://') || r.startsWith('ws://')),
  });
}

export type NostrWebClientProvider =
  | 'primal'
  | 'jemre'
  | 'njump'
  | 'nostrat'
  | 'ditto'
  | 'poster'
  | 'coracle';

export const NOSTR_LINK_PROVIDERS: { id: NostrWebClientProvider; name: string; domain: string }[] = [
  { id: 'primal', name: 'Primal', domain: 'primal.net' },
  { id: 'jemre', name: 'j.emre.xyz', domain: 'j.emre.xyz' },
  { id: 'njump', name: 'njump.me', domain: 'njump.me' },
  { id: 'nostrat', name: 'nostr.at', domain: 'nostr.at' },
  { id: 'ditto', name: 'Ditto', domain: 'ditto.pub' },
  { id: 'poster', name: 'Poster.place', domain: 'poster.place' },
  { id: 'coracle', name: 'Coracle', domain: 'coracle.social' },
];

/**
 * Builds the canonical web URL for a Nostr event/note/article given a chosen client provider.
 */
export function getNostrClientEventUrl(
  entity: string,
  provider: NostrWebClientProvider = 'primal'
): string {
  const clean = entity.trim().replace(/^nostr:/i, '');
  switch (provider) {
    case 'primal':
      return `https://primal.net/e/${clean}`;
    case 'jemre':
      return `https://j.emre.xyz/${clean}`;
    case 'njump':
      return `https://njump.me/${clean}`;
    case 'nostrat':
      return `https://nostr.at/${clean}`;
    case 'ditto':
      return `https://ditto.pub/notes/${clean}`;
    case 'poster':
      return `https://poster.place/${clean}`;
    case 'coracle':
      return `https://coracle.social/notes/${clean}`;
    default:
      return `https://primal.net/e/${clean}`;
  }
}

/**
 * Builds the canonical web URL for a Nostr user profile given a chosen client provider.
 */
export function getNostrClientProfileUrl(
  npubOrHex: string,
  provider: NostrWebClientProvider = 'primal'
): string {
  const clean = npubOrHex.trim().replace(/^nostr:/i, '');
  const npub = clean.startsWith('npub1') ? clean : /^[0-9a-fA-F]{64}$/.test(clean) ? pubkeyToNpub(clean) : clean;
  switch (provider) {
    case 'primal':
      return `https://primal.net/p/${npub}`;
    case 'jemre':
      return `https://j.emre.xyz/${npub}`;
    case 'njump':
      return `https://njump.me/${npub}`;
    case 'nostrat':
      return `https://nostr.at/${npub}`;
    case 'ditto':
      return `https://ditto.pub/users/${npub}`;
    case 'poster':
      return `https://poster.place/${npub}`;
    case 'coracle':
      return `https://coracle.social/people/${npub}`;
    default:
      return `https://primal.net/p/${npub}`;
  }
}

