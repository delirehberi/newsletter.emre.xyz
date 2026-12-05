import { describe, it, expect } from 'vitest';
import { generateSecretKey, getPublicKey, finalizeEvent, nip04, type NostrEvent } from 'nostr-tools';
import { parseNwcUri, sendNwcRequest, payInvoiceViaNwc, type NwcWebSocketLike } from '../src/billing/nwc';
import {
  resolveCreditPurchase,
  CREDIT_PACKAGES,
  MIN_CUSTOM_CREDITS,
  MAX_CUSTOM_CREDITS,
  CUSTOM_CREDIT_PRICE_SATS,
} from '../src/billing/ledger';

const toHex = (bytes: Uint8Array) => Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');

type Listener = (event: any) => void;

/**
 * In-memory relay socket. `onPublish` receives the client's request event and may reply.
 */
class FakeRelaySocket implements NwcWebSocketLike {
  readyState = 0;
  sent: unknown[] = [];
  private listeners: Record<string, Listener[]> = {};
  private subscriptionId = '';

  constructor(private onPublish: (request: NostrEvent, socket: FakeRelaySocket) => void) {
    queueMicrotask(() => {
      this.readyState = 1;
      this.emit('open', {});
    });
  }

  addEventListener(type: string, listener: Listener) {
    (this.listeners[type] ||= []).push(listener);
  }

  emit(type: string, event: unknown) {
    for (const listener of this.listeners[type] || []) listener(event);
  }

  send(data: string) {
    const message = JSON.parse(data);
    this.sent.push(message);
    if (message[0] === 'REQ') this.subscriptionId = message[1];
    if (message[0] === 'EVENT') this.onPublish(message[1], this);
  }

  deliver(event: NostrEvent) {
    this.emit('message', { data: JSON.stringify(['EVENT', this.subscriptionId, event]) });
  }

  close() {
    this.readyState = 3;
  }
}

describe('NIP-47 relay client', () => {
  const clientSecret = generateSecretKey();
  const clientSecretHex = toHex(clientSecret);
  const clientPubkey = getPublicKey(clientSecret);
  const walletSecret = generateSecretKey();
  const walletPubkey = getPublicKey(walletSecret);
  const config = { walletPubkey, relayUrl: 'wss://relay.example.com', secret: clientSecretHex };

  async function walletResponse(request: NostrEvent, payload: unknown, signer = walletSecret): Promise<NostrEvent> {
    const content = await nip04.encrypt(toHex(signer), clientPubkey, JSON.stringify(payload));
    return finalizeEvent(
      { kind: 23195, created_at: Math.floor(Date.now() / 1000), tags: [['p', clientPubkey], ['e', request.id]], content },
      signer
    );
  }

  it('subscribes before publishing and resolves with the matching wallet response', async () => {
    let socket: FakeRelaySocket | undefined;
    const result = await payInvoiceViaNwc(config, 'lnbc1invoice', {
      timeoutMs: 1000,
      webSocketFactory: () =>
        (socket = new FakeRelaySocket(async (request, s) => {
          s.deliver(await walletResponse(request, { result_type: 'pay_invoice', result: { preimage: 'AB'.repeat(32) } }));
        })),
    });

    expect(result.preimage).toBe('ab'.repeat(32));
    expect((socket!.sent[0] as any[])[0]).toBe('REQ');
    expect((socket!.sent[1] as any[])[0]).toBe('EVENT');
    expect((socket!.sent[0] as any[])[2]).toMatchObject({ kinds: [23195], authors: [walletPubkey] });
  });

  it('Security: ignores responses signed by a key other than the wallet', async () => {
    const impostor = generateSecretKey();
    await expect(
      sendNwcRequest(config, { method: 'pay_invoice', params: { invoice: 'lnbc1invoice' } }, {
        timeoutMs: 100,
        webSocketFactory: () =>
          new FakeRelaySocket(async (request, s) => {
            const forged = await walletResponse(request, { result_type: 'pay_invoice', result: { preimage: '00'.repeat(32) } }, impostor);
            s.deliver(forged);
          }),
      })
    ).rejects.toThrow(/did not respond/);
  });

  it('rejects with the wallet error and on timeout', async () => {
    await expect(
      sendNwcRequest(config, { method: 'pay_invoice', params: { invoice: 'lnbc1invoice' } }, {
        timeoutMs: 1000,
        webSocketFactory: () =>
          new FakeRelaySocket(async (request, s) => {
            s.deliver(await walletResponse(request, { result_type: 'pay_invoice', error: { code: 'QUOTA_EXCEEDED', message: 'budget' } }));
          }),
      })
    ).rejects.toThrow(/QUOTA_EXCEEDED/);

    await expect(
      sendNwcRequest(config, { method: 'get_balance', params: {} }, {
        timeoutMs: 50,
        webSocketFactory: () => new FakeRelaySocket(() => {}),
      })
    ).rejects.toThrow(/did not respond within 50ms/);
  });

  it('rejects when the relay refuses the request event', async () => {
    await expect(
      sendNwcRequest(config, { method: 'get_balance', params: {} }, {
        timeoutMs: 1000,
        webSocketFactory: () =>
          new FakeRelaySocket((request, s) => {
            s.emit('message', { data: JSON.stringify(['OK', request.id, false, 'blocked: rate limited']) });
          }),
      })
    ).rejects.toThrow(/Relay rejected NWC request: blocked/);
  });

  it('SSRF Security: parseNwcUri and sendNwcRequest reject private, loopback, and non-wss relays', async () => {
    const disallowedRelays = [
      'ws://relay.example.com',
      'wss://127.0.0.1:7777',
      'wss://localhost:8080',
      'wss://169.254.169.254',
      'wss://10.0.0.1',
      'wss://192.168.1.1',
      'wss://[::1]:7777',
      'wss://wallet.internal',
      'https://relay.example.com',
      'relay.example.com',
    ];

    for (const relay of disallowedRelays) {
      const uri = `nostr+walletconnect://${walletPubkey}?relay=${encodeURIComponent(relay)}&secret=${clientSecretHex}`;
      expect(() => parseNwcUri(uri)).toThrow(/Invalid NWC relay URL/);

      let socketOpened = false;
      await expect(
        sendNwcRequest(
          { walletPubkey, relayUrl: relay, secret: clientSecretHex },
          { method: 'get_balance', params: {} },
          {
            webSocketFactory: () => {
              socketOpened = true;
              return new FakeRelaySocket(() => {});
            },
          }
        )
      ).rejects.toThrow(/Invalid NWC relay URL/);
      expect(socketOpened).toBe(false);
    }

    // Plain ws:// to a public host is allowed only when allowInsecureRelay is true
    const devUri = `nostr+walletconnect://${walletPubkey}?relay=${encodeURIComponent('ws://relay.example.com/')}&secret=${clientSecretHex}`;
    expect(parseNwcUri(devUri, { allowInsecureRelay: true }).relayUrl).toBe('ws://relay.example.com');
  });
});

describe('Security: credit purchase amount validation', () => {
  it('resolves packages by id and by matching credit amount', () => {
    const pro = CREDIT_PACKAGES.find((p) => p.id === 'pro')!;
    expect(resolveCreditPurchase({ packageId: 'pro' })).toEqual({ credits: pro.credits, priceSats: pro.priceSats, packageId: 'pro' });
    expect(resolveCreditPurchase({ credits: pro.credits }).priceSats).toBe(pro.priceSats);
    expect(resolveCreditPurchase({}).packageId).toBe(CREDIT_PACKAGES[0]!.id);
  });

  it('prices custom integer amounts within bounds', () => {
    expect(resolveCreditPurchase({ credits: 250 })).toEqual({ credits: 250, priceSats: 250 * CUSTOM_CREDIT_PRICE_SATS });
  });

  it('Security: rejects unknown packages, fractional, non-numeric and out-of-range amounts', () => {
    expect(() => resolveCreditPurchase({ packageId: 'creator' })).toThrow(/Unknown packageId/);
    expect(() => resolveCreditPurchase({ credits: 12.5 })).toThrow(/integer/);
    expect(() => resolveCreditPurchase({ credits: '100' })).toThrow(/integer/);
    expect(() => resolveCreditPurchase({ credits: MIN_CUSTOM_CREDITS - 1 })).toThrow(/between/);
    expect(() => resolveCreditPurchase({ credits: MAX_CUSTOM_CREDITS + 1 })).toThrow(/between/);
  });
});
