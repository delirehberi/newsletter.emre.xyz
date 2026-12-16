import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateSecretKey, getPublicKey } from '@nostr-newsletter/core';
import { NostrNewsletterClient } from '../lib/api';
import { SessionSigner } from '../lib/session-signer';

const NO_RETRY_DELAY = { retryDelayMs: 0 };

function sessionResponse(pubkey: string): Response {
  return Response.json({
    success: true,
    data: { user: { id: `user-${pubkey.slice(0, 8)}`, pubkey }, profile: null, balanceCredits: 0 },
    timestamp: Date.now(),
  });
}

function errorResponse(status: number): Response {
  return Response.json({ success: false, error: `status ${status}`, timestamp: Date.now() }, { status });
}

function stubFetch(...responses: Array<Response | Error>) {
  const fetchMock = vi.fn<typeof fetch>();
  for (const response of responses) {
    if (response instanceof Error) {
      fetchMock.mockRejectedValueOnce(response);
    } else {
      fetchMock.mockResolvedValueOnce(response);
    }
  }
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** Pubkey of the NIP-98 event that signed the most recent request. */
function lastSignerPubkey(fetchMock: ReturnType<typeof stubFetch>): string {
  const init = fetchMock.mock.lastCall?.[1];
  const authorization = (init?.headers as Record<string, string> | undefined)?.Authorization;
  if (!authorization) {
    throw new Error('Request was not signed');
  }
  const event = JSON.parse(atob(authorization.slice('Nostr '.length))) as { pubkey: string };
  return event.pubkey;
}

function isZeroed(bytes: Uint8Array): boolean {
  return bytes.every((byte) => byte === 0);
}

describe('Security: SessionSigner login', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps signing with the active key when a new nsec login is rejected, and zeroes the rejected key', async () => {
    const client = new NostrNewsletterClient();
    const signer = new SessionSigner(client, NO_RETRY_DELAY);
    const activeKey = generateSecretKey();
    const activePubkey = getPublicKey(activeKey);
    const rejectedKey = generateSecretKey();

    stubFetch(sessionResponse(activePubkey));
    await signer.login({ kind: 'local', secretKey: activeKey }, { expectedPubkey: activePubkey, fallbackError: 'x' });

    stubFetch(errorResponse(401));
    await expect(
      signer.login(
        { kind: 'local', secretKey: rejectedKey },
        { expectedPubkey: getPublicKey(rejectedKey), fallbackError: 'x' }
      )
    ).rejects.toThrow('status 401');
    expect(isZeroed(rejectedKey)).toBe(true);

    const fetchMock = stubFetch(Response.json({ success: true, data: { balanceCredits: 5 }, timestamp: 0 }));
    await client.getBalance();
    expect(lastSignerPubkey(fetchMock)).toBe(activePubkey);
  });

  it('rejects a login the server attributes to a different pubkey', async () => {
    const client = new NostrNewsletterClient();
    const signer = new SessionSigner(client, NO_RETRY_DELAY);
    const candidateKey = generateSecretKey();

    stubFetch(sessionResponse(getPublicKey(generateSecretKey())));
    await expect(
      signer.login(
        { kind: 'local', secretKey: candidateKey },
        { expectedPubkey: getPublicKey(candidateKey), fallbackError: 'x' }
      )
    ).rejects.toThrow('unexpected public key');
    expect(isZeroed(candidateKey)).toBe(true);
    await expect(client.getBalance()).rejects.toThrow('no secret key or signer');
  });
});

describe('Security: SessionSigner restore', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports a network failure followed by a 5xx as unavailable, not unauthorized', async () => {
    const signer = new SessionSigner(new NostrNewsletterClient(), NO_RETRY_DELAY);
    const secretKey = generateSecretKey();

    stubFetch(new TypeError('Failed to fetch'), errorResponse(503));
    const outcome = await signer.restore({ kind: 'local', secretKey }, getPublicKey(secretKey));

    expect(outcome.status).toBe('unavailable');
  });

  it('retries a single 401 and restores the session', async () => {
    const client = new NostrNewsletterClient();
    const signer = new SessionSigner(client, NO_RETRY_DELAY);
    const secretKey = generateSecretKey();
    const pubkey = getPublicKey(secretKey);

    stubFetch(errorResponse(401), sessionResponse(pubkey));
    const outcome = await signer.restore({ kind: 'local', secretKey }, pubkey);

    expect(outcome.status).toBe('authenticated');
    const fetchMock = stubFetch(Response.json({ success: true, data: { balanceCredits: 5 }, timestamp: 0 }));
    await client.getBalance();
    expect(lastSignerPubkey(fetchMock)).toBe(pubkey);
  });

  it('reports unauthorized only after the retry is rejected too, and zeroes the key', async () => {
    const signer = new SessionSigner(new NostrNewsletterClient(), NO_RETRY_DELAY);
    const secretKey = generateSecretKey();

    const fetchMock = stubFetch(errorResponse(401), errorResponse(403));
    const outcome = await signer.restore({ kind: 'local', secretKey }, getPublicKey(secretKey));

    expect(outcome.status).toBe('unauthorized');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(isZeroed(secretKey)).toBe(true);
  });
});
