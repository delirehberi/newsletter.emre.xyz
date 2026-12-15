import { describe, it, expect, vi } from 'vitest';
import { finalizeEvent, generateSecretKey, getPublicKey, nip44, type NostrEvent } from 'nostr-tools';
import {
  NIP46_EVENT_KIND,
  createBunkerRemoteSigner,
  parseAuthUrlChallenge,
  type Nip46Request,
  type Nip46WebSocketLike,
  type Nip46WebSocketMessageEvent,
} from '../nip46';

const LIVE_RELAY = 'wss://relay.damus.io';
const DEAD_RELAY = 'wss://nos.lol';
const APPROVAL_URL = 'https://nsec.app/approve?request=abc';

type Listener = (event: Nip46WebSocketMessageEvent) => void;

interface BunkerSocketScenario {
  bunkerSecretKey: Uint8Array;
  userPubkey: string;
  deadRelays?: ReadonlySet<string>;
  authUrlBeforeResult?: string;
}

/**
 * Relay double that behaves like a real bunker on live relays and emits `error` followed by
 * `close` (the way browsers report a refused connection) on dead relays.
 */
function createBunkerSocketFactory(scenario: BunkerSocketScenario) {
  return (relayUrl: string): Nip46WebSocketLike => {
    const listeners: Record<'open' | 'message' | 'error' | 'close', Listener[]> = {
      open: [],
      message: [],
      error: [],
      close: [],
    };
    let readyState = 0;
    let subscriptionId = '';

    const emit = (type: keyof typeof listeners, event: Nip46WebSocketMessageEvent) => {
      for (const listener of listeners[type]) listener(event);
    };

    const respond = (clientPubkey: string, rpc: { id: string; result?: string; error?: string }) => {
      const convKey = nip44.v2.utils.getConversationKey(scenario.bunkerSecretKey, clientPubkey);
      const responseEvent = finalizeEvent(
        {
          kind: NIP46_EVENT_KIND,
          created_at: Math.floor(Date.now() / 1000),
          tags: [['p', clientPubkey]],
          content: nip44.v2.encrypt(JSON.stringify(rpc), convKey),
        },
        scenario.bunkerSecretKey
      );
      emit('message', { data: JSON.stringify(['EVENT', subscriptionId, responseEvent]) });
    };

    if (scenario.deadRelays?.has(relayUrl)) {
      queueMicrotask(() => {
        emit('error', { data: undefined });
        emit('close', { data: undefined });
      });
    } else {
      queueMicrotask(() => {
        readyState = 1;
        emit('open', { data: undefined });
      });
    }

    return {
      get readyState() {
        return readyState;
      },
      addEventListener(type, listener) {
        listeners[type].push(listener);
      },
      send(raw: string) {
        const frame = JSON.parse(raw) as unknown[];
        if (frame[0] === 'REQ' && typeof frame[1] === 'string') {
          subscriptionId = frame[1];
          return;
        }
        if (frame[0] !== 'EVENT') return;

        const requestEvent = frame[1] as NostrEvent;
        const clientPubkey = requestEvent.pubkey.toLowerCase();
        const convKey = nip44.v2.utils.getConversationKey(scenario.bunkerSecretKey, clientPubkey);
        const request = JSON.parse(nip44.v2.decrypt(requestEvent.content, convKey)) as Nip46Request;

        queueMicrotask(() => {
          if (scenario.authUrlBeforeResult) {
            respond(clientPubkey, { id: request.id, result: 'auth_url', error: scenario.authUrlBeforeResult });
          }
          respond(clientPubkey, { id: request.id, result: scenario.userPubkey });
        });
      },
      close() {
        readyState = 3;
      },
    };
  };
}

function createTestSigner(
  scenario: BunkerSocketScenario,
  relays: string[],
  onAuthUrl?: (authUrl: string) => void
) {
  const clientSecretKey = generateSecretKey();
  return createBunkerRemoteSigner(
    {
      bunkerPubkey: getPublicKey(scenario.bunkerSecretKey),
      relays,
      clientSecretKey,
    },
    {
      webSocketFactory: createBunkerSocketFactory(scenario),
      timeoutMs: 1_000,
      onAuthUrl,
    }
  );
}

describe('NIP-46 relay failure handling', () => {
  it('keeps waiting for a live relay when a dead relay emits both error and close', async () => {
    const bunkerSecretKey = generateSecretKey();
    const userPubkey = getPublicKey(generateSecretKey());
    const signer = createTestSigner(
      {
        bunkerSecretKey,
        userPubkey,
        deadRelays: new Set([DEAD_RELAY]),
      },
      [DEAD_RELAY, LIVE_RELAY]
    );

    await expect(signer.getPublicKey()).resolves.toBe(userPubkey);
  });

  it('rejects once every relay has failed, even when each one reports error and close', async () => {
    const bunkerSecretKey = generateSecretKey();
    const signer = createTestSigner(
      {
        bunkerSecretKey,
        userPubkey: getPublicKey(generateSecretKey()),
        deadRelays: new Set([LIVE_RELAY, DEAD_RELAY]),
      },
      [LIVE_RELAY, DEAD_RELAY]
    );

    await expect(signer.getPublicKey()).rejects.toThrow(/^NIP-46 relay connection /);
  });
});

describe('NIP-46 auth_url challenges', () => {
  it('forwards an https auth_url to onAuthUrl and still resolves the final response', async () => {
    const bunkerSecretKey = generateSecretKey();
    const userPubkey = getPublicKey(generateSecretKey());
    const onAuthUrl = vi.fn();
    const signer = createTestSigner(
      { bunkerSecretKey, userPubkey, authUrlBeforeResult: APPROVAL_URL },
      [LIVE_RELAY],
      onAuthUrl
    );

    await expect(signer.getPublicKey()).resolves.toBe(userPubkey);
    expect(onAuthUrl).toHaveBeenCalledTimes(1);
    expect(onAuthUrl).toHaveBeenCalledWith(APPROVAL_URL);
  });

  it('does not forward an auth_url that is not https', async () => {
    const bunkerSecretKey = generateSecretKey();
    const userPubkey = getPublicKey(generateSecretKey());
    const onAuthUrl = vi.fn();
    const signer = createTestSigner(
      { bunkerSecretKey, userPubkey, authUrlBeforeResult: 'http://nsec.app/approve' },
      [LIVE_RELAY],
      onAuthUrl
    );

    await expect(signer.getPublicKey()).resolves.toBe(userPubkey);
    expect(onAuthUrl).not.toHaveBeenCalled();
  });
});

describe('parseAuthUrlChallenge', () => {
  it('accepts absolute https URLs', () => {
    expect(parseAuthUrlChallenge(APPROVAL_URL)).toBe(APPROVAL_URL);
  });

  it.each([
    ['javascript scheme', 'javascript:alert(1)'],
    ['data scheme', 'data:text/html,<script>alert(1)</script>'],
    ['plain http', 'http://nsec.app/approve'],
    ['relative path', '/approve'],
    ['malformed string', 'not a url'],
    ['empty string', ''],
    ['non-string payload', 42],
    ['missing value', undefined],
  ])('rejects %s', (_label, value) => {
    expect(parseAuthUrlChallenge(value)).toBeNull();
  });
});
