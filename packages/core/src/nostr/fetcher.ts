/**
 * Resilient Native WebSocket Nostr Relay Event Fetcher
 * Optimized for Cloudflare Workers & Modern Edge runtimes.
 */

import type { NostrEvent } from 'nostr-tools';
import { normalizeRelayUrl } from './nip65';

export interface RelayQueryOptions {
  timeoutMs?: number;
  onProgress?: (collected: number, relay: string) => void;
}

/**
 * Creates an outbound WebSocket connection compatible with Cloudflare Workers, Node.js 22, and Browsers.
 */
function createRelayWebSocket(relayUrl: string): any {
  const normalized = normalizeRelayUrl(relayUrl);
  console.log(`[RelayFetcher] Creating WebSocket for: ${normalized}`);

  const WS = (globalThis as any).WebSocket;
  if (typeof WS !== 'undefined') {
    return new WS(normalized);
  }

  throw new Error(`No compatible WebSocket implementation found for relay: ${relayUrl}`);
}

/**
 * Fetches Nostr events directly from a single WebSocket relay.
 */
export async function fetchEventsFromSingleRelay(
  relayUrl: string,
  filters: any[],
  timeoutMs: number = 6000
): Promise<NostrEvent[]> {
  const normalizedUrl = normalizeRelayUrl(relayUrl);
  console.log(`[RelayFetcher] Querying single relay ${normalizedUrl} with timeout ${timeoutMs}ms`);

  return new Promise((resolve) => {
    let ws: any = null;
    let isSettled = false;
    const events: NostrEvent[] = [];
    const subId = `sub_${Math.random().toString(36).substring(2, 9)}`;

    const cleanup = (reason: string) => {
      if (isSettled) return;
      isSettled = true;
      console.log(`[RelayFetcher] Cleaning up connection to ${normalizedUrl} (reason: ${reason}, collected: ${events.length} events)`);
      try {
        if (ws) {
          if (ws.readyState === 1) { // OPEN
            ws.send(JSON.stringify(['CLOSE', subId]));
          }
          ws.close();
        }
      } catch (err) {
        console.warn(`[RelayFetcher] Error during ws close: ${(err as Error).message}`);
      }
      resolve(events);
    };

    const timer = setTimeout(() => cleanup('TIMEOUT'), timeoutMs);

    try {
      ws = createRelayWebSocket(relayUrl);

      let reqSent = false;
      const sendReq = () => {
        if (reqSent) return;
        reqSent = true;
        const reqPayload = JSON.stringify(['REQ', subId, ...filters]);
        console.log(`[RelayFetcher] -> SENDING REQ to ${normalizedUrl}:`, reqPayload);
        try {
          ws.send(reqPayload);
        } catch (err) {
          console.error(`[RelayFetcher] Failed to send REQ to ${normalizedUrl}:`, err);
          clearTimeout(timer);
          cleanup('SEND_ERROR');
        }
      };

      const onMessage = (event: any) => {
        try {
          const raw = typeof event.data === 'string' ? event.data : event.data?.toString?.() || '';
          const data = JSON.parse(raw);
          const type = data[0];

          if (type === 'EVENT' && data[2] && data[2].id) {
            console.log(`[RelayFetcher] <- EVENT from ${normalizedUrl}: kind=${data[2].kind} id=${data[2].id.slice(0, 10)}...`);
            events.push(data[2]);
          } else if (type === 'EOSE') {
            console.log(`[RelayFetcher] <- EOSE from ${normalizedUrl}, total events received: ${events.length}`);
            clearTimeout(timer);
            cleanup('EOSE');
          } else if (type === 'CLOSED') {
            console.log(`[RelayFetcher] <- CLOSED from ${normalizedUrl}:`, data[1]);
            clearTimeout(timer);
            cleanup('CLOSED');
          } else if (type === 'NOTICE') {
            console.log(`[RelayFetcher] <- NOTICE from ${normalizedUrl}:`, data[1]);
          }
        } catch (err) {
          console.warn(`[RelayFetcher] Error parsing message from ${normalizedUrl}:`, err);
        }
      };

      const onError = (err: any) => {
        console.error(`[RelayFetcher] WebSocket error on ${normalizedUrl}:`, err);
        clearTimeout(timer);
        cleanup('SOCKET_ERROR');
      };

      const onClose = (evt: any) => {
        console.log(`[RelayFetcher] WebSocket closed on ${normalizedUrl}: code=${evt?.code}, reason=${evt?.reason}`);
        clearTimeout(timer);
        cleanup('SOCKET_CLOSED');
      };

      if (typeof ws.addEventListener === 'function') {
        ws.addEventListener('open', sendReq);
        ws.addEventListener('message', onMessage);
        ws.addEventListener('error', onError);
        ws.addEventListener('close', onClose);
      } else {
        ws.onopen = sendReq;
        ws.onmessage = onMessage;
        ws.onerror = onError;
        ws.onclose = onClose;
      }

      // If already connected, send REQ immediately
      if (ws.readyState === 1) {
        console.log(`[RelayFetcher] Connection to ${normalizedUrl} already open, sending REQ immediately`);
        sendReq();
      }
    } catch (err) {
      console.error(`[RelayFetcher] Exception in fetchEventsFromSingleRelay for ${normalizedUrl}:`, err);
      clearTimeout(timer);
      cleanup('EXCEPTION');
    }
  });
}

/**
 * Concurrently queries multiple relays and merges deduplicated Nostr events.
 */
export async function fetchEventsFromRelays(
  relays: string[],
  filters: any[],
  options: RelayQueryOptions = {}
): Promise<NostrEvent[]> {
  const timeoutMs = options.timeoutMs ?? 6000;
  const uniqueRelays = Array.from(new Set(relays.map(normalizeRelayUrl)));
  console.log(`[RelayFetcher] fetchEventsFromRelays starting with relays:`, uniqueRelays, 'filters:', JSON.stringify(filters));

  if (uniqueRelays.length === 0 || filters.length === 0) {
    console.warn(`[RelayFetcher] Empty relays or filters provided`);
    return [];
  }

  const eventMap = new Map<string, NostrEvent>();

  await Promise.all(
    uniqueRelays.map(async (relay) => {
      try {
        const batch = await fetchEventsFromSingleRelay(relay, filters, timeoutMs);
        for (const ev of batch) {
          if (ev && ev.id && !eventMap.has(ev.id)) {
            eventMap.set(ev.id, ev);
          }
        }
        options.onProgress?.(eventMap.size, relay);
        return batch;
      } catch (err) {
        console.error(`[RelayFetcher] Error querying ${relay}:`, err);
        return [];
      }
    })
  );

  console.log(`[RelayFetcher] Total merged unique events: ${eventMap.size}`);
  return Array.from(eventMap.values());
}
