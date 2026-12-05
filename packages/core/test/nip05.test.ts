import { describe, it, expect, vi } from 'vitest';
import { parseNip05Identifier, verifyNip05 } from '../src/nostr/nip05';

const PUBKEY = 'ab'.repeat(32);

function respond(body: unknown, status = 200) {
  return vi.fn().mockResolvedValue(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
}

describe('parseNip05Identifier', () => {
  it('normalizes identifiers and reads a bare domain as _@domain', () => {
    expect(parseNip05Identifier(' Alice@Example.COM ')).toEqual({
      name: 'alice',
      domain: 'example.com',
      normalized: 'alice@example.com',
    });
    expect(parseNip05Identifier('example.com')?.normalized).toBe('_@example.com');
  });

  it('rejects malformed identifiers, IP literals and non-strings', () => {
    for (const raw of ['', 'alice@', '@example.com', 'a b@example.com', 'alice@127.0.0.1', 'alice@exa_mple.com', 42, null]) {
      expect(parseNip05Identifier(raw)).toBeNull();
    }
  });
});

describe('SSRF: NIP-05 verification', () => {
  it('accepts a nostr.json that maps the name to the pubkey', async () => {
    const fetchFn = respond({ names: { alice: PUBKEY.toUpperCase() } });
    const result = await verifyNip05('alice@example.com', PUBKEY, fetchFn);

    expect(result.valid).toBe(true);
    expect(fetchFn).toHaveBeenCalledWith(
      'https://example.com/.well-known/nostr.json?name=alice',
      expect.objectContaining({ redirect: 'manual' })
    );
  });

  it('SSRF: does not follow redirects (NIP-05 requires fetchers to ignore them)', async () => {
    const result = await verifyNip05('alice@example.com', PUBKEY, respond('', 301));
    expect(result).toEqual({ valid: false, error: 'NIP-05 lookup returned HTTP 301' });
  });

  it('SSRF: refuses internal hosts without fetching', async () => {
    const fetchFn = respond({ names: { alice: PUBKEY } });
    const result = await verifyNip05('alice@metadata.google.internal', PUBKEY, fetchFn);
    expect(result.valid).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('rejects mismatched pubkeys, invalid JSON and oversized responses', async () => {
    expect((await verifyNip05('alice@example.com', PUBKEY, respond({ names: { alice: 'cd'.repeat(32) } }))).valid).toBe(false);
    expect((await verifyNip05('alice@example.com', PUBKEY, respond({ names: { bob: PUBKEY } }))).valid).toBe(false);
    expect((await verifyNip05('alice@example.com', PUBKEY, respond('not json'))).valid).toBe(false);
    expect((await verifyNip05('alice@example.com', PUBKEY, respond('x'.repeat(70_000)))).valid).toBe(false);
  });

  it('fails closed on network errors', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error('timeout'));
    const result = await verifyNip05('alice@example.com', PUBKEY, fetchFn);
    expect(result).toEqual({ valid: false, error: 'NIP-05 lookup failed: timeout' });
  });
});
