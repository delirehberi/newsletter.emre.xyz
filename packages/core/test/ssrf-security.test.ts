import { describe, it, expect } from 'vitest';
import { validateWebhookUrl, validateRelayUrl, checkPublicHost, MAX_RELAY_URL_LENGTH } from '../src/webhooks/ssrf';

describe('SSRF Protection & Webhook Security Audit', () => {
  describe('Loopback & Internal Address Blocking', () => {
    it('blocks localhost domain and variations', () => {
      expect(validateWebhookUrl('https://localhost/webhook').allowed).toBe(false);
      expect(validateWebhookUrl('https://foo.localhost/webhook').allowed).toBe(false);
      expect(validateWebhookUrl('http://localhost:8080/hook', true).allowed).toBe(false);
      expect(validateWebhookUrl('https://app.local/webhook').allowed).toBe(false);
      expect(validateWebhookUrl('https://server.internal/webhook').allowed).toBe(false);
      expect(validateWebhookUrl('https://infra.lan/webhook').allowed).toBe(false);
    });

    it('blocks IPv4 loopback (127.0.0.1, 127.x.x.x)', () => {
      expect(validateWebhookUrl('https://127.0.0.1/hook').allowed).toBe(false);
      expect(validateWebhookUrl('https://127.0.0.254/hook').allowed).toBe(false);
      expect(validateWebhookUrl('https://127.1.2.3:3000/hook').allowed).toBe(false);
    });

    it('blocks IPv6 loopback (::1)', () => {
      expect(validateWebhookUrl('https://[::1]/hook').allowed).toBe(false);
      expect(validateWebhookUrl('https://[::ffff:127.0.0.1]/hook').allowed).toBe(false);
    });
  });

  describe('RFC 1918 Private Subnet Blocking', () => {
    it('blocks 10.0.0.0/8 private network', () => {
      expect(validateWebhookUrl('https://10.0.0.1/webhook').allowed).toBe(false);
      expect(validateWebhookUrl('https://10.255.255.254/webhook').allowed).toBe(false);
    });

    it('blocks 172.16.0.0/12 private network', () => {
      expect(validateWebhookUrl('https://172.16.0.1/webhook').allowed).toBe(false);
      expect(validateWebhookUrl('https://172.31.255.255/webhook').allowed).toBe(false);
    });

    it('blocks 192.168.0.0/16 private network', () => {
      expect(validateWebhookUrl('https://192.168.1.1/webhook').allowed).toBe(false);
      expect(validateWebhookUrl('https://192.168.100.254/webhook').allowed).toBe(false);
    });
  });

  describe('Cloud Metadata & Link-Local IP Blocking', () => {
    it('blocks AWS/GCP/Azure link-local metadata IP (169.254.169.254)', () => {
      const result = validateWebhookUrl('https://169.254.169.254/latest/meta-data/');
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('private or reserved');
    });

    it('blocks IPv6 link-local and unique local addresses', () => {
      expect(validateWebhookUrl('https://[fe80::1]/webhook').allowed).toBe(false);
      expect(validateWebhookUrl('https://[fc00::1]/webhook').allowed).toBe(false);
      expect(validateWebhookUrl('https://[fd12:3456:789a::1]/webhook').allowed).toBe(false);
    });
  });

  describe('Protocol & Obfuscation Defense', () => {
    it('rejects file:, gopher:, dict:, ftp:, data: schemes', () => {
      expect(validateWebhookUrl('file:///etc/passwd').allowed).toBe(false);
      expect(validateWebhookUrl('gopher://127.0.0.1:70/').allowed).toBe(false);
      expect(validateWebhookUrl('data:text/plain,hello').allowed).toBe(false);
    });

    it('rejects embedded user credentials in URL', () => {
      expect(validateWebhookUrl('https://admin:password@api.example.com/webhook').allowed).toBe(false);
    });

    it('rejects decimal/hex IP representations (e.g. 2130706433 = 127.0.0.1)', () => {
      expect(validateWebhookUrl('https://2130706433/hook').allowed).toBe(false);
      expect(validateWebhookUrl('https://0x7f000001/hook').allowed).toBe(false);
    });
  });

  describe('Legitimate Public Webhook URLs', () => {
    it('allows valid public HTTPS endpoints', () => {
      expect(validateWebhookUrl('https://hooks.slack.com/services/T00/B00/X00').allowed).toBe(true);
      expect(validateWebhookUrl('https://discord.com/api/webhooks/123/abc').allowed).toBe(true);
      expect(validateWebhookUrl('https://api.my-domain.com/v1/nostr-events').allowed).toBe(true);
    });
  });

  describe('SSRF: URL-parser normalized and transition address forms', () => {
    it('blocks IPv4-mapped IPv6 after WHATWG normalization (::ffff:7f00:1, ::ffff:a9fe:a9fe)', () => {
      expect(new URL('https://[::ffff:169.254.169.254]/').hostname).toBe('[::ffff:a9fe:a9fe]');
      expect(validateWebhookUrl('https://[::ffff:169.254.169.254]/hook').allowed).toBe(false);
      expect(validateWebhookUrl('https://[0:0:0:0:0:ffff:7f00:1]/hook').allowed).toBe(false);
      expect(validateWebhookUrl('https://[::ffff:10.0.0.1]/hook').allowed).toBe(false);
    });

    it('allows IPv4-mapped IPv6 that embeds a public address', () => {
      expect(validateWebhookUrl('https://[::ffff:8.8.8.8]/hook').allowed).toBe(true);
    });

    it('blocks IPv4-compatible, NAT64, 6to4, Teredo, multicast, and documentation ranges', () => {
      expect(validateWebhookUrl('https://[::7f00:1]/hook').allowed).toBe(false);
      expect(validateWebhookUrl('https://[::]/hook').allowed).toBe(false);
      expect(validateWebhookUrl('https://[64:ff9b::127.0.0.1]/hook').allowed).toBe(false);
      expect(validateWebhookUrl('https://[64:ff9b::a9fe:a9fe]/hook').allowed).toBe(false);
      expect(validateWebhookUrl('https://[2002:c0a8:0101::1]/hook').allowed).toBe(false);
      expect(validateWebhookUrl('https://[2001:0:4136:e378::1]/hook').allowed).toBe(false);
      expect(validateWebhookUrl('https://[ff02::1]/hook').allowed).toBe(false);
      expect(validateWebhookUrl('https://[2001:db8::1]/hook').allowed).toBe(false);
      expect(validateWebhookUrl('https://[fec0::1]/hook').allowed).toBe(false);
    });

    it('allows public IPv6 literals', () => {
      expect(validateWebhookUrl('https://[2606:4700:4700::1111]/hook').allowed).toBe(true);
    });

    it('blocks obfuscated IPv4 that the URL parser normalizes (0x7f.1, 127.1, 0)', () => {
      expect(validateWebhookUrl('https://0x7f.1/hook').allowed).toBe(false);
      expect(validateWebhookUrl('https://127.1/hook').allowed).toBe(false);
      expect(validateWebhookUrl('https://0/hook').allowed).toBe(false);
    });

    it('blocks trailing-dot forms of internal names', () => {
      expect(checkPublicHost('localhost.').allowed).toBe(false);
      expect(validateWebhookUrl('https://localhost./hook').allowed).toBe(false);
      expect(validateWebhookUrl('https://metadata.internal./hook').allowed).toBe(false);
    });
  });

  describe('SSRF: relay URL validation', () => {
    it('accepts public wss:// relays and normalizes them', () => {
      expect(validateRelayUrl('wss://relay.damus.io/')).toEqual({ allowed: true, url: 'wss://relay.damus.io' });
      expect(validateRelayUrl('WSS://Nos.Lol').url).toBe('wss://nos.lol');
    });

    it('rejects non-wss schemes outside local development', () => {
      expect(validateRelayUrl('ws://relay.example.com').allowed).toBe(false);
      expect(validateRelayUrl('https://relay.example.com').allowed).toBe(false);
      expect(validateRelayUrl('relay.example.com').allowed).toBe(false);
      expect(validateRelayUrl('ws://relay.example.com', { allowInsecure: true }).allowed).toBe(true);
    });

    it('rejects private, loopback, link-local, and internal relay hosts even in development', () => {
      for (const url of [
        'wss://127.0.0.1:7777',
        'wss://localhost',
        'wss://169.254.169.254',
        'wss://10.1.2.3',
        'wss://[::1]',
        'wss://[::ffff:127.0.0.1]',
        'wss://relay.internal',
      ]) {
        expect(validateRelayUrl(url).allowed).toBe(false);
        expect(validateRelayUrl(url.replace('wss:', 'ws:'), { allowInsecure: true }).allowed).toBe(false);
      }
    });

    it('rejects credentials, overlong URLs, and non-string input', () => {
      expect(validateRelayUrl('wss://user:pass@relay.example.com').allowed).toBe(false);
      expect(validateRelayUrl(`wss://relay.example.com/${'a'.repeat(MAX_RELAY_URL_LENGTH)}`).allowed).toBe(false);
      expect(validateRelayUrl(42).allowed).toBe(false);
      expect(validateRelayUrl('').allowed).toBe(false);
    });
  });
});
