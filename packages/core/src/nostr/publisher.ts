/**
 * Publishes a signed event to Nostr relays over WebSocket (browser or Node 22).
 * Request paths of a Cloudflare Worker must not call this; only the DM queue consumer publishes from the Worker.
 */

import type { SignedNostrEvent } from '../ai/schemas';

export interface RelayPublishResult {
  relay: string;
  accepted: boolean;
  message: string;
}

export interface PublishOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

const DEFAULT_PUBLISH_TIMEOUT_MS = 8_000;

/** The subset of the WebSocket API shared by browsers and Node 22 (core is compiled without DOM libs). */
interface RelaySocket {
  onopen: (() => void) | null;
  onerror: (() => void) | null;
  onclose: (() => void) | null;
  onmessage: ((message: { data: unknown }) => void) | null;
  send(data: string): void;
  close(): void;
}

type RelaySocketConstructor = new (url: string) => RelaySocket;

function publishToRelay(
  relay: string,
  event: SignedNostrEvent,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<RelayPublishResult> {
  return new Promise((resolve) => {
    let settled = false;
    let socket: RelaySocket | null = null;
    const finish = (accepted: boolean, message: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      try {
        socket?.close();
      } catch (error) {
        console.warn(`[Publisher] Failed closing ${relay}:`, error);
      }
      resolve({ relay, accepted, message });
    };
    const onAbort = () => finish(false, 'aborted');
    const timer = setTimeout(() => finish(false, 'timeout'), timeoutMs);

    if (signal?.aborted) return finish(false, 'aborted');
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const SocketImpl = (globalThis as unknown as { WebSocket?: RelaySocketConstructor }).WebSocket;
      if (!SocketImpl) return finish(false, 'WebSocket is not available in this runtime');
      socket = new SocketImpl(relay);
    } catch (error) {
      return finish(false, error instanceof Error ? error.message : 'connection failed');
    }
    socket.onopen = () => socket?.send(JSON.stringify(['EVENT', event]));
    socket.onerror = () => finish(false, 'connection error');
    socket.onclose = () => finish(false, 'closed before acknowledgement');
    socket.onmessage = (message) => {
      try {
        const frame: unknown = JSON.parse(String(message.data));
        if (Array.isArray(frame) && frame[0] === 'OK' && frame[1] === event.id) {
          finish(frame[2] === true, typeof frame[3] === 'string' ? frame[3] : '');
        }
      } catch (error) {
        console.warn(`[Publisher] Ignoring malformed frame from ${relay}:`, error);
      }
    };
  });
}

/** Sends `event` to every relay in parallel and reports each relay's acknowledgement. */
export async function publishEventToRelays(
  relays: string[],
  event: SignedNostrEvent,
  options: PublishOptions = {}
): Promise<RelayPublishResult[]> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_PUBLISH_TIMEOUT_MS;
  return Promise.all(relays.map((relay) => publishToRelay(relay, event, timeoutMs, options.signal)));
}
