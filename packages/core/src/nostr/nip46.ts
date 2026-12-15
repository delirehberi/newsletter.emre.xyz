/**
 * NIP-46 (Nostr Connect / Bunker) Protocol Client & Remote Signer
 * Implements NIP-46 connect handshake, get_public_key, and sign_event over Kind 24133 events.
 */

import {
  finalizeEvent,
  getPublicKey,
  nip04,
  nip44,
  verifyEvent,
  type EventTemplate,
  type NostrEvent,
} from 'nostr-tools';
import { validateRelayUrl } from '../webhooks/ssrf';

export const NIP46_EVENT_KIND = 24133;
export const MAX_BUNKER_RELAYS = 5;

const NIP46_DEFAULT_TIMEOUT_MS = 30_000;
const WEBSOCKET_OPEN = 1;
const PUBKEY_HEX_REGEX = /^[0-9a-f]{64}$/i;
const DEFAULT_BUNKER_RELAY = 'wss://relay.damus.io';

export type Nip46Method =
  | 'connect'
  | 'get_public_key'
  | 'sign_event'
  | 'ping'
  | 'nip04_encrypt'
  | 'nip04_decrypt'
  | 'nip44_encrypt'
  | 'nip44_decrypt';

export interface Nip46Request<T = string> {
  id: string;
  method: Nip46Method;
  params: T[];
}

export interface Nip46Response<T = string> {
  id: string;
  result?: T;
  error?: string;
}

export interface BunkerConnectionURI {
  bunkerPubkey: string;
  relays: string[];
  secret?: string;
}

export interface Nip46WebSocketMessageEvent {
  readonly data: unknown;
}

export interface Nip46WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(
    type: 'open' | 'message' | 'error' | 'close',
    listener: (event: Nip46WebSocketMessageEvent) => void
  ): void;
}

export interface Nip46RequestOptions {
  /** Milliseconds to wait for the bunker's response event. Defaults to 30 seconds. */
  timeoutMs?: number;
  /** Creates the relay socket. Defaults to the global WebSocket constructor. */
  webSocketFactory?: (relayUrl: string) => Nip46WebSocketLike;
  /** Allows plain ws:// relay URLs when set (local development only). */
  allowInsecureRelay?: boolean;
  /** Optional callback invoked when the remote signer requests an out-of-band auth_url challenge. */
  onAuthUrl?: (authUrl: string) => void;
}

export interface BunkerRemoteSignerConfig {
  bunkerPubkey: string;
  relays: string[];
  clientSecretKey: Uint8Array;
  userPubkey?: string;
}

export interface BunkerRemoteSigner {
  bunkerPubkey: string;
  relays: string[];
  getPublicKey: () => Promise<string>;
  signEvent: (template: EventTemplate) => Promise<NostrEvent>;
}

export interface ConnectedBunkerSession extends BunkerRemoteSigner {
  userPubkey: string;
  resumableBunkerUri: string;
}

function defaultWebSocketFactory(relayUrl: string): Nip46WebSocketLike {
  const WS = (globalThis as { WebSocket?: new (url: string) => Nip46WebSocketLike }).WebSocket;
  if (typeof WS === 'undefined') {
    throw new Error('No WebSocket implementation available for NIP-46 bunker connection');
  }
  return new WS(relayUrl);
}

/**
 * Returns the auth_url challenge only when it is an absolute https: URL. Anything else is
 * dropped so a malicious bunker cannot make the UI open javascript:, data: or plain http links.
 */
export function parseAuthUrlChallenge(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  return parsed.protocol === 'https:' ? parsed.toString() : null;
}

/**
 * Parses a bunker:// connection URI and validates all relay URLs against SSRF.
 * e.g. bunker://<pubkey>?relay=wss://relay.example.com&secret=secret123
 */
export function parseBunkerURI(
  uri: string,
  options: { allowInsecureRelay?: boolean } = {}
): BunkerConnectionURI {
  if (typeof uri !== 'string' || !uri.startsWith('bunker://')) {
    throw new Error('Invalid bunker URI protocol (expected bunker://...)');
  }

  const clean = uri.replace(/^bunker:\/\//, '');
  const [pubkeyPart, queryPart] = clean.split('?');

  if (!pubkeyPart || !PUBKEY_HEX_REGEX.test(pubkeyPart)) {
    throw new Error(`Invalid bunker pubkey in URI: ${pubkeyPart}`);
  }

  const relays: string[] = [];
  const seenRelays = new Set<string>();
  let secret: string | undefined;

  if (queryPart) {
    const params = new URLSearchParams(queryPart);
    const relayParams = params.getAll('relay');
    if (relayParams.length > MAX_BUNKER_RELAYS) {
      throw new Error(`At most ${MAX_BUNKER_RELAYS} bunker relays are supported`);
    }
    for (const rawRelay of relayParams) {
      const check = validateRelayUrl(rawRelay, { allowInsecure: options.allowInsecureRelay });
      if (!check.allowed || !check.url) {
        throw new Error(`Invalid bunker relay URL: ${check.reason ?? 'disallowed relay'}`);
      }
      if (!seenRelays.has(check.url)) {
        seenRelays.add(check.url);
        relays.push(check.url);
      }
    }
    const sec = params.get('secret');
    if (sec) secret = sec;
  }

  return {
    bunkerPubkey: pubkeyPart.toLowerCase(),
    relays: relays.length > 0 ? relays : [DEFAULT_BUNKER_RELAY],
    secret,
  };
}

/**
 * Serializes a bunker connection without its one-time `secret` query parameter so that
 * session storage only retains the remote signer pubkey and validated relay endpoints.
 */
export function toResumableBunkerURI(
  input: string | BunkerConnectionURI,
  options: { allowInsecureRelay?: boolean } = {}
): string {
  const parsed =
    typeof input === 'string'
      ? parseBunkerURI(input, options)
      : parseBunkerURI(
          `bunker://${input.bunkerPubkey}?${input.relays.map((r) => `relay=${encodeURIComponent(r)}`).join('&')}`,
          options
        );

  const query = parsed.relays.map((r) => `relay=${encodeURIComponent(r)}`).join('&');
  return query ? `bunker://${parsed.bunkerPubkey}?${query}` : `bunker://${parsed.bunkerPubkey}`;
}

/**
 * Encrypts a NIP-46 request payload using NIP-44 v2.
 */
export function encryptNip46Payload(
  clientSecretKey: Uint8Array,
  bunkerPubkey: string,
  request: Nip46Request
): string {
  const conversationKey = nip44.v2.utils.getConversationKey(clientSecretKey, bunkerPubkey.toLowerCase());
  return nip44.v2.encrypt(JSON.stringify(request), conversationKey);
}

/**
 * Decrypts a NIP-46 response payload using NIP-44 v2 (with NIP-04 fallback for legacy signers).
 */
export async function decryptNip46Payload(
  clientSecretKey: Uint8Array,
  bunkerPubkey: string,
  ciphertext: string
): Promise<Nip46Response> {
  const normalizedPubkey = bunkerPubkey.toLowerCase();
  let decryptedJson: string;
  if (ciphertext.includes('?iv=')) {
    decryptedJson = await nip04.decrypt(clientSecretKey, normalizedPubkey, ciphertext);
  } else {
    const conversationKey = nip44.v2.utils.getConversationKey(clientSecretKey, normalizedPubkey);
    decryptedJson = nip44.v2.decrypt(ciphertext, conversationKey);
  }

  const parsed = JSON.parse(decryptedJson) as unknown;
  if (!parsed || typeof parsed !== 'object' || typeof (parsed as Nip46Response).id !== 'string') {
    throw new Error('Malformed NIP-46 response payload');
  }
  return parsed as Nip46Response;
}

/**
 * Sends a Kind 24133 NIP-46 RPC request to the bunker across its configured relays
 * and resolves with the matching decrypted response result.
 */
export async function sendNip46Request(
  config: {
    bunkerPubkey: string;
    relays: string[];
    clientSecretKey: Uint8Array;
  },
  request: {
    id?: string;
    method: Nip46Method;
    params: string[];
  },
  options: Nip46RequestOptions = {}
): Promise<string> {
  const bunkerPubkey = config.bunkerPubkey.trim().toLowerCase();
  if (!PUBKEY_HEX_REGEX.test(bunkerPubkey)) {
    throw new Error(`Invalid bunker pubkey: ${config.bunkerPubkey}`);
  }
  if (!Array.isArray(config.relays) || config.relays.length === 0) {
    throw new Error('At least one bunker relay URL is required');
  }
  if (config.relays.length > MAX_BUNKER_RELAYS) {
    throw new Error(`At most ${MAX_BUNKER_RELAYS} bunker relays are supported`);
  }

  const validatedRelays: string[] = [];
  for (const rawRelay of config.relays) {
    const check = validateRelayUrl(rawRelay, { allowInsecure: options.allowInsecureRelay });
    if (!check.allowed || !check.url) {
      throw new Error(`Invalid bunker relay URL: ${check.reason ?? 'disallowed relay'}`);
    }
    if (!validatedRelays.includes(check.url)) {
      validatedRelays.push(check.url);
    }
  }

  const clientPubkey = getPublicKey(config.clientSecretKey).toLowerCase();
  const requestId =
    request.id ??
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`);

  const rpcPayload: Nip46Request = {
    id: requestId,
    method: request.method,
    params: request.params,
  };

  const encryptedContent = encryptNip46Payload(config.clientSecretKey, bunkerPubkey, rpcPayload);
  const requestEvent = finalizeEvent(
    {
      kind: NIP46_EVENT_KIND,
      created_at: Math.floor(Date.now() / 1000),
      tags: [['p', bunkerPubkey]],
      content: encryptedContent,
    },
    config.clientSecretKey
  );

  const subscriptionId = `nip46_${requestEvent.id.slice(0, 16)}`;
  const timeoutMs = options.timeoutMs ?? NIP46_DEFAULT_TIMEOUT_MS;
  const factory = options.webSocketFactory ?? defaultWebSocketFactory;

  return new Promise<string>((resolve, reject) => {
    const sockets: Nip46WebSocketLike[] = [];
    let finished = false;

    const finish = (error: Error | null, result?: string) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      for (const ws of sockets) {
        try {
          if (ws.readyState === WEBSOCKET_OPEN) {
            ws.send(JSON.stringify(['CLOSE', subscriptionId]));
          }
          ws.close();
        } catch {
          // Socket already closed.
        }
      }
      if (error) {
        reject(error);
      } else {
        resolve(result ?? '');
      }
    };

    const timer = setTimeout(
      () => finish(new Error(`NIP-46 bunker did not respond within ${timeoutMs}ms`)),
      timeoutMs
    );

    // A single socket can emit both `error` and `close`; count each relay's failure once.
    const failedRelayIndexes = new Set<number>();
    const recordSocketFailure = (relayIndex: number, err: Error) => {
      if (finished || failedRelayIndexes.has(relayIndex)) return;
      failedRelayIndexes.add(relayIndex);
      if (failedRelayIndexes.size >= validatedRelays.length) {
        finish(err);
      }
    };

    validatedRelays.forEach((relayUrl, relayIndex) => {
      let ws: Nip46WebSocketLike;
      try {
        ws = factory(relayUrl);
        sockets.push(ws);
      } catch (err) {
        recordSocketFailure(relayIndex, err instanceof Error ? err : new Error(String(err)));
        return;
      }

      ws.addEventListener('open', () => {
        ws.send(
          JSON.stringify([
            'REQ',
            subscriptionId,
            { kinds: [NIP46_EVENT_KIND], authors: [bunkerPubkey], '#p': [clientPubkey] },
          ])
        );
        ws.send(JSON.stringify(['EVENT', requestEvent]));
      });

      ws.addEventListener('message', (event: { data: unknown }) => {
        let message: unknown;
        try {
          message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data));
        } catch {
          return;
        }
        if (!Array.isArray(message)) return;

        if (message[0] === 'OK' && message[1] === requestEvent.id && message[2] === false) {
          recordSocketFailure(
            relayIndex,
            new Error(`Relay rejected NIP-46 request: ${String(message[3] || 'unknown reason')}`)
          );
          return;
        }

        if (message[0] !== 'EVENT' || message[1] !== subscriptionId) return;
        const responseEvent = message[2] as NostrEvent | undefined;
        if (
          !responseEvent ||
          responseEvent.kind !== NIP46_EVENT_KIND ||
          responseEvent.pubkey.toLowerCase() !== bunkerPubkey ||
          !responseEvent.tags?.some((tag) => tag[0] === 'p' && tag[1]?.toLowerCase() === clientPubkey) ||
          !verifyEvent(responseEvent)
        ) {
          return;
        }

        decryptNip46Payload(config.clientSecretKey, bunkerPubkey, responseEvent.content).then(
          (response) => {
            if (response.id !== requestId) return;
            if (response.result === 'auth_url') {
              const authUrl = parseAuthUrlChallenge(response.error);
              if (authUrl) {
                options.onAuthUrl?.(authUrl);
              }
              return;
            }
            if (response.error) {
              finish(new Error(`NIP-46 bunker error: ${response.error}`));
              return;
            }
            if (typeof response.result !== 'string') {
              finish(new Error('NIP-46 bunker response did not include a string result'));
              return;
            }
            finish(null, response.result);
          },
          (err) => {
            finish(err instanceof Error ? err : new Error(String(err)));
          }
        );
      });

      ws.addEventListener('error', () => {
        recordSocketFailure(relayIndex, new Error('NIP-46 relay connection error'));
      });
      ws.addEventListener('close', () => {
        recordSocketFailure(relayIndex, new Error('NIP-46 relay connection closed before bunker responded'));
      });
    });
  });
}

/**
 * Creates a NIP-46 remote signer for `NostrNewsletterClient` that signs events over relays.
 */
export function createBunkerRemoteSigner(
  config: BunkerRemoteSignerConfig,
  options: Nip46RequestOptions = {}
): BunkerRemoteSigner {
  const bunkerPubkey = config.bunkerPubkey.trim().toLowerCase();
  if (!PUBKEY_HEX_REGEX.test(bunkerPubkey)) {
    throw new Error(`Invalid bunker pubkey: ${config.bunkerPubkey}`);
  }
  const relays = [...config.relays];
  let cachedUserPubkey = config.userPubkey?.trim().toLowerCase();

  return {
    bunkerPubkey,
    relays,
    async getPublicKey(): Promise<string> {
      const result = await sendNip46Request(
        { bunkerPubkey, relays, clientSecretKey: config.clientSecretKey },
        { method: 'get_public_key', params: [] },
        options
      );
      const normalized = result.trim().toLowerCase();
      if (!PUBKEY_HEX_REGEX.test(normalized)) {
        throw new Error('NIP-46 bunker returned an invalid public key');
      }
      cachedUserPubkey = normalized;
      return normalized;
    },

    async signEvent(template: EventTemplate): Promise<NostrEvent> {
      const result = await sendNip46Request(
        { bunkerPubkey, relays, clientSecretKey: config.clientSecretKey },
        { method: 'sign_event', params: [JSON.stringify(template)] },
        options
      );

      let signed: NostrEvent;
      try {
        signed = JSON.parse(result) as NostrEvent;
      } catch {
        throw new Error('NIP-46 bunker returned malformed signed event JSON');
      }

      if (
        !signed ||
        typeof signed !== 'object' ||
        signed.kind !== template.kind ||
        !verifyEvent(signed)
      ) {
        throw new Error('NIP-46 bunker returned an invalid signed event');
      }

      if (cachedUserPubkey && signed.pubkey.toLowerCase() !== cachedUserPubkey) {
        throw new Error('NIP-46 bunker signed event pubkey does not match authenticated user pubkey');
      }

      return signed;
    },
  };
}

/**
 * Performs the NIP-46 `connect` + `get_public_key` handshake and returns a remote signer bound
 * to the remote user's public key.
 */
export async function connectBunker(
  bunkerUriOrConfig: string | BunkerConnectionURI,
  clientSecretKey: Uint8Array,
  options: Nip46RequestOptions & { perms?: string } = {}
): Promise<ConnectedBunkerSession> {
  const parsed =
    typeof bunkerUriOrConfig === 'string'
      ? parseBunkerURI(bunkerUriOrConfig, { allowInsecureRelay: options.allowInsecureRelay })
      : {
          ...parseBunkerURI(
            toResumableBunkerURI(bunkerUriOrConfig, { allowInsecureRelay: options.allowInsecureRelay }),
            { allowInsecureRelay: options.allowInsecureRelay }
          ),
          secret: bunkerUriOrConfig.secret,
        };

  const connectParams: string[] = [parsed.bunkerPubkey, parsed.secret ?? ''];
  if (options.perms) {
    connectParams.push(options.perms);
  }

  const connectResult = await sendNip46Request(
    {
      bunkerPubkey: parsed.bunkerPubkey,
      relays: parsed.relays,
      clientSecretKey,
    },
    {
      method: 'connect',
      params: connectParams,
    },
    options
  );

  if (connectResult !== 'ack' && (!parsed.secret || connectResult !== parsed.secret)) {
    throw new Error('Unexpected NIP-46 connect acknowledgment from bunker');
  }

  const signer = createBunkerRemoteSigner(
    {
      bunkerPubkey: parsed.bunkerPubkey,
      relays: parsed.relays,
      clientSecretKey,
    },
    options
  );

  const userPubkey = await signer.getPublicKey();
  const resumableBunkerUri = toResumableBunkerURI(parsed, {
    allowInsecureRelay: options.allowInsecureRelay,
  });

  return {
    userPubkey,
    bunkerPubkey: parsed.bunkerPubkey,
    relays: parsed.relays,
    resumableBunkerUri,
    getPublicKey: signer.getPublicKey,
    signEvent: signer.signEvent,
  };
}
