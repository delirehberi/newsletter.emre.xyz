import type { NostrEvent } from 'nostr-tools';

const HEX_32_BYTES = /^[0-9a-f]{64}$/;
const HEX_64_BYTES = /^[0-9a-f]{128}$/;

function isStringTag(tag: unknown): tag is string[] {
  return Array.isArray(tag) && tag.every((item) => typeof item === 'string');
}

/** Checks the wire format of a NIP-01 event before any signature verification. */
export function isNostrEventShape(value: unknown): value is NostrEvent {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const event = value as Record<string, unknown>;
  return (
    Number.isInteger(event.kind) &&
    Number.isInteger(event.created_at) &&
    Array.isArray(event.tags) &&
    event.tags.every(isStringTag) &&
    typeof event.content === 'string' &&
    typeof event.id === 'string' && HEX_32_BYTES.test(event.id) &&
    typeof event.pubkey === 'string' && HEX_32_BYTES.test(event.pubkey) &&
    typeof event.sig === 'string' && HEX_64_BYTES.test(event.sig)
  );
}
