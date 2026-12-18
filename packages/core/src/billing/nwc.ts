/**
 * NIP-47 (Nostr Wallet Connect / NWC) Protocol Client
 * Handles 1-click Lightning payments and balance queries over Nostr relays.
 */

import { nip04, finalizeEvent, verifyEvent, type EventTemplate, type NostrEvent } from 'nostr-tools';
import { validateRelayUrl } from '../webhooks/ssrf';

export interface NwcConnectionConfig {
  walletPubkey: string;
  relayUrl: string;
  secret: string; // Hex client private key
  lud16?: string;
}

export interface NwcPayInvoiceResult {
  preimage: string;
  paymentHash?: string;
}

export interface NwcMakeInvoiceResult {
  invoice: string; // BOLT-11
  paymentHash: string;
  amountSats: number;
}

export interface NwcLookupInvoiceResult {
  /** True only when the wallet reports the invoice settled and returned its preimage. */
  settled: boolean;
  preimage?: string;
}

/**
 * The request was published to the relay, but no wallet reply arrived (timeout, or the relay
 * connection dropped). The wallet may still have acted on it, so for `pay_invoice` the payment
 * outcome is unknown and must be reconciled (e.g. with `lookup_invoice`) before treating it as failed.
 */
export class NwcNoReplyError extends Error {
  override readonly name = 'NwcNoReplyError';
}

export interface NwcGetBalanceResult {
  balanceSats: number;
  currency: string;
}

export interface NwcRequestEnvelope {
  method: 'pay_invoice' | 'make_invoice' | 'lookup_invoice' | 'get_balance' | 'get_info';
  params: Record<string, any>;
}

export interface NwcResponseEnvelope {
  result_type: string;
  error?: {
    code: string;
    message: string;
  };
  result?: Record<string, any>;
}

/**
 * Parses a nostr+walletconnect:// connection URI string and validates the relay URL against SSRF.
 */
export function parseNwcUri(
  uri: string,
  options: { allowInsecureRelay?: boolean } = {}
): NwcConnectionConfig {
  if (!uri.startsWith('nostr+walletconnect://') && !uri.startsWith('nostrwalletconnect://')) {
    throw new Error('Invalid NWC connection URI scheme (expected nostr+walletconnect://...)');
  }

  const clean = uri.replace(/^nostr(\+)?walletconnect:\/\//, '');
  const [walletPubkey, queryPart] = clean.split('?');

  if (!walletPubkey || !/^[0-9a-fA-F]{64}$/.test(walletPubkey)) {
    throw new Error(`Invalid wallet pubkey in NWC URI: ${walletPubkey}`);
  }

  if (!queryPart) {
    throw new Error('NWC URI is missing query parameters (relay and secret are required)');
  }

  const params = new URLSearchParams(queryPart);
  const relayUrl = params.get('relay');
  const secret = params.get('secret');
  const lud16 = params.get('lud16') || undefined;

  if (!relayUrl) {
    throw new Error('NWC URI is missing "relay" parameter');
  }
  const relayCheck = validateRelayUrl(relayUrl, { allowInsecure: options.allowInsecureRelay });
  if (!relayCheck.allowed || !relayCheck.url) {
    throw new Error(`Invalid NWC relay URL: ${relayCheck.reason ?? 'disallowed relay'}`);
  }
  if (!secret || !/^[0-9a-fA-F]{64}$/.test(secret)) {
    throw new Error('NWC URI is missing valid 32-byte hex "secret" parameter');
  }

  return {
    walletPubkey: walletPubkey.toLowerCase(),
    relayUrl: relayCheck.url,
    secret: secret.toLowerCase(),
    lud16,
  };
}

/**
 * Creates an encrypted Kind 23194 Nostr event for an NWC command.
 */
export async function createNwcRequestEvent(
  config: NwcConnectionConfig,
  request: NwcRequestEnvelope
): Promise<NostrEvent> {
  const secretKeyBytes = new Uint8Array(
    (config.secret.match(/.{1,2}/g) || []).map((byte) => parseInt(byte, 16))
  );

  const payloadJson = JSON.stringify(request);
  const encryptedContent = await nip04.encrypt(config.secret, config.walletPubkey, payloadJson);

  const template: EventTemplate = {
    kind: 23194,
    created_at: Math.floor(Date.now() / 1000),
    tags: [['p', config.walletPubkey]],
    content: encryptedContent,
  };

  return finalizeEvent(template, secretKeyBytes);
}

/**
 * Decrypts and parses a Kind 23195 NWC response event.
 */
export async function parseNwcResponseEvent(
  config: NwcConnectionConfig,
  responseEvent: NostrEvent
): Promise<NwcResponseEnvelope> {
  if (responseEvent.kind !== 23195) {
    throw new Error(`Expected Kind 23195 NWC response event, got Kind ${responseEvent.kind}`);
  }

  const decryptedJson = await nip04.decrypt(
    config.secret,
    config.walletPubkey,
    responseEvent.content
  );

  const parsed = JSON.parse(decryptedJson) as NwcResponseEnvelope;

  if (parsed.error) {
    throw new Error(`NWC Wallet Error [${parsed.error.code}]: ${parsed.error.message}`);
  }

  return parsed;
}

/**
 * Minimal WebSocket surface used by the NWC client (Workers, browsers and Node 22 all provide it).
 */
export interface NwcWebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: 'open' | 'message' | 'error' | 'close', listener: (event: any) => void): void;
}

export interface NwcRequestOptions {
  /** Milliseconds to wait for the wallet's response event. Defaults to 30 seconds. */
  timeoutMs?: number;
  /** Creates the relay socket. Defaults to the global WebSocket constructor. */
  webSocketFactory?: (relayUrl: string) => NwcWebSocketLike;
  /** Allows plain ws:// relay URLs when set (local development only). */
  allowInsecureRelay?: boolean;
}

const NWC_DEFAULT_TIMEOUT_MS = 30_000;
const WEBSOCKET_OPEN = 1;

function defaultWebSocketFactory(relayUrl: string): NwcWebSocketLike {
  const WS = (globalThis as any).WebSocket;
  if (typeof WS === 'undefined') {
    throw new Error('No WebSocket implementation available for NWC relay connection');
  }
  return new WS(relayUrl) as NwcWebSocketLike;
}

/**
 * Sends a NIP-47 request to the wallet over its relay and resolves with the decrypted response.
 * Subscribes for the wallet's kind 23195 reply (tagged with the request id) before publishing.
 * Rejects on timeout, relay rejection, connection failure, or a wallet error response. A timeout or
 * a connection lost after publishing rejects with `NwcNoReplyError`.
 */
export async function sendNwcRequest(
  config: NwcConnectionConfig,
  request: NwcRequestEnvelope,
  options: NwcRequestOptions = {}
): Promise<NwcResponseEnvelope> {
  const relayCheck = validateRelayUrl(config.relayUrl, { allowInsecure: options.allowInsecureRelay });
  if (!relayCheck.allowed || !relayCheck.url) {
    throw new Error(`Invalid NWC relay URL: ${relayCheck.reason ?? 'disallowed relay'}`);
  }
  const validatedRelayUrl = relayCheck.url;

  const timeoutMs = options.timeoutMs ?? NWC_DEFAULT_TIMEOUT_MS;
  const factory = options.webSocketFactory ?? defaultWebSocketFactory;
  const requestEvent = await createNwcRequestEvent(config, request);
  const subscriptionId = `nwc_${requestEvent.id.slice(0, 16)}`;

  return new Promise<NwcResponseEnvelope>((resolve, reject) => {
    let ws: NwcWebSocketLike | null = null;
    let finished = false;
    let published = false;

    const finish = (error: Error | null, response?: NwcResponseEnvelope) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try {
        if (ws && ws.readyState === WEBSOCKET_OPEN) {
          ws.send(JSON.stringify(['CLOSE', subscriptionId]));
        }
        ws?.close();
      } catch {
        // Socket already closed; nothing further to release.
      }
      if (error) {
        reject(error);
      } else {
        resolve(response!);
      }
    };

    const timer = setTimeout(
      () => finish(new NwcNoReplyError(`NWC wallet did not respond within ${timeoutMs}ms`)),
      timeoutMs
    );
    // Once the request is published the wallet may act on it, so a lost connection no longer
    // means the request failed.
    const connectionLost = (message: string) =>
      finish(published ? new NwcNoReplyError(message) : new Error(message));

    try {
      ws = factory(validatedRelayUrl);
    } catch (err) {
      finish(err instanceof Error ? err : new Error(String(err)));
      return;
    }

    ws.addEventListener('open', () => {
      ws!.send(
        JSON.stringify([
          'REQ',
          subscriptionId,
          { kinds: [23195], authors: [config.walletPubkey], '#e': [requestEvent.id] },
        ])
      );
      published = true;
      ws!.send(JSON.stringify(['EVENT', requestEvent]));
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
        finish(new Error(`Relay rejected NWC request: ${String(message[3] || 'unknown reason')}`));
        return;
      }

      if (message[0] !== 'EVENT' || message[1] !== subscriptionId) return;
      const responseEvent = message[2] as NostrEvent | undefined;
      if (
        !responseEvent ||
        responseEvent.kind !== 23195 ||
        responseEvent.pubkey !== config.walletPubkey ||
        !responseEvent.tags?.some((tag) => tag[0] === 'e' && tag[1] === requestEvent.id) ||
        !verifyEvent(responseEvent)
      ) {
        return;
      }

      parseNwcResponseEvent(config, responseEvent).then(
        (response) => finish(null, response),
        (err) => finish(err instanceof Error ? err : new Error(String(err)))
      );
    });

    ws.addEventListener('error', () => connectionLost('NWC relay connection error'));
    ws.addEventListener('close', () => connectionLost('NWC relay connection closed before the wallet responded'));
  });
}

/**
 * Pays a BOLT-11 invoice through the wallet and returns the payment preimage reported by it.
 * The caller must still check the preimage against the invoice payment hash.
 */
export async function payInvoiceViaNwc(
  config: NwcConnectionConfig,
  invoice: string,
  options: NwcRequestOptions = {}
): Promise<NwcPayInvoiceResult> {
  const response = await sendNwcRequest(config, { method: 'pay_invoice', params: { invoice } }, options);
  const preimage = response.result?.preimage;
  if (response.result_type !== 'pay_invoice' || typeof preimage !== 'string' || !preimage) {
    throw new Error('NWC wallet response did not include a payment preimage');
  }
  return { preimage: preimage.toLowerCase() };
}

/**
 * Asks the wallet (NIP-47 `lookup_invoice`) whether the invoice with this payment hash was settled.
 * Used to reconcile a `pay_invoice` whose reply never arrived. The caller must still check the
 * returned preimage against the payment hash before trusting it.
 */
export async function lookupInvoiceViaNwc(
  config: NwcConnectionConfig,
  paymentHash: string,
  options: NwcRequestOptions = {}
): Promise<NwcLookupInvoiceResult> {
  const response = await sendNwcRequest(
    config,
    { method: 'lookup_invoice', params: { payment_hash: paymentHash } },
    options
  );
  if (response.result_type !== 'lookup_invoice') {
    throw new Error(`NWC wallet answered lookup_invoice with result_type "${response.result_type}"`);
  }
  // NIP-47 marks settlement with `settled_at`; some wallets also report `state: "settled"`.
  const settled = typeof response.result?.settled_at === 'number' || response.result?.state === 'settled';
  const preimage = response.result?.preimage;
  if (!settled || typeof preimage !== 'string' || !preimage) {
    return { settled: false };
  }
  return { settled: true, preimage: preimage.toLowerCase() };
}
