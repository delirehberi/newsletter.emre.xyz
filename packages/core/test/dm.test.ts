import { describe, it, expect } from 'vitest';
import { generateSecretKey, getPublicKey, nip04, nip44, finalizeEvent } from 'nostr-tools';
import {
  buildGiftWrappedDm,
  buildLegacyDm,
  unwrapGiftWrappedDm,
  createNip07DmSigner,
  createSecretKeyDmSigner,
  DM_GIFT_WRAP_KIND,
  DM_LEGACY_KIND,
  MAX_TIMESTAMP_JITTER_SECONDS,
  parseDmInboxRelays,
  resolveDmRelays,
  DEFAULT_BOOTSTRAP_RELAYS,
  planRelayDeliveries,
} from '../src';

const NOW = 1_800_000_000;

describe('NIP-17 gift-wrapped newsletter DMs', () => {
  const senderKey = generateSecretKey();
  const recipientKey = generateSecretKey();
  const recipient = getPublicKey(recipientKey);
  const signer = createSecretKeyDmSigner(senderKey);

  it('produces a wrap the recipient can open with nostr-tools and that hides the sender', async () => {
    const wrap = await buildGiftWrappedDm(signer, recipient, '# Issue 1\n\nHello **world**', { now: NOW });
    expect(wrap.kind).toBe(DM_GIFT_WRAP_KIND);
    expect(wrap.pubkey).not.toBe(signer.pubkey);
    expect(wrap.tags).toEqual([['p', recipient]]);

    const rumor = unwrapGiftWrappedDm(wrap, recipientKey);
    expect(rumor.kind).toBe(14);
    expect(rumor.pubkey).toBe(signer.pubkey);
    expect(rumor.content).toBe('# Issue 1\n\nHello **world**');
    expect(rumor.tags).toContainEqual(['p', recipient]);
  });

  it('randomizes wrap timestamps into the past and uses a fresh wrap key each time', async () => {
    const wraps = await Promise.all(
      [0, 1].map(() => buildGiftWrappedDm(signer, recipient, 'x', { now: NOW, random: () => 0.5 }))
    );
    for (const wrap of wraps) {
      expect(wrap.created_at).toBe(NOW - MAX_TIMESTAMP_JITTER_SECONDS / 2);
    }
    expect(wraps[0].pubkey).not.toBe(wraps[1].pubkey);
  });

  it('builds the same structure through NIP-07 style callbacks', async () => {
    const extensionSigner = await createNip07DmSigner({
      getPublicKey: async () => signer.pubkey,
      signEvent: async (event) => finalizeEvent(event, senderKey),
      nip44: { encrypt: async (pubkey, text) => nip44.encrypt(text, nip44.getConversationKey(senderKey, pubkey)) },
    });
    const wrap = await buildGiftWrappedDm(extensionSigner, recipient, 'via extension', { now: NOW, subject: 'Weekly' });
    const rumor = unwrapGiftWrappedDm(wrap, recipientKey);
    expect(rumor.content).toBe('via extension');
    expect(rumor.tags).toContainEqual(['subject', 'Weekly']);
  });

  it('refuses extension signers without NIP-44', async () => {
    await expect(
      createNip07DmSigner({ getPublicKey: async () => signer.pubkey, signEvent: async (event) => finalizeEvent(event, senderKey) })
    ).rejects.toThrow(/NIP-44/);
  });
});

describe('NIP-04 fallback DMs', () => {
  const senderKey = generateSecretKey();
  const recipientKey = generateSecretKey();
  const recipient = getPublicKey(recipientKey);

  it('builds a kind 4 event decryptable by the recipient', async () => {
    const event = await buildLegacyDm(createSecretKeyDmSigner(senderKey), recipient, 'legacy body', { now: NOW });
    expect(event.kind).toBe(DM_LEGACY_KIND);
    expect(event.tags).toEqual([['p', recipient]]);
    expect(nip04.decrypt(recipientKey, getPublicKey(senderKey), event.content)).toBe('legacy body');
  });

  it('rejects signers that cannot encrypt with NIP-04', async () => {
    const signer = { ...createSecretKeyDmSigner(senderKey), nip04Encrypt: undefined };
    await expect(buildLegacyDm(signer, recipient, 'x')).rejects.toThrow(/NIP-04/);
  });
});

describe('DM inbox relay resolution', () => {
  const pubkey = 'a'.repeat(64);

  it('prefers kind 10050 relays and skips malformed URLs', () => {
    const tags = [['relay', 'wss://Inbox.example.com/'], ['relay', 'not a url ::'], ['relay', 'wss://inbox.example.com'], ['r', 'wss://ignored.example']];
    expect(parseDmInboxRelays(tags)).toEqual(['wss://inbox.example.com']);
    expect(resolveDmRelays(pubkey, { dmRelayTags: tags })).toEqual({ relays: ['wss://inbox.example.com'], source: 'dm-inbox' });
  });

  it('falls back to NIP-65 read relays, then bootstrap relays', () => {
    const nip65Tags = [['r', 'wss://read.example.com', 'read'], ['r', 'wss://write.example.com', 'write']];
    expect(resolveDmRelays(pubkey, { nip65Tags })).toEqual({ relays: ['wss://read.example.com'], source: 'nip65' });
    const bootstrap = resolveDmRelays(pubkey, {});
    expect(bootstrap.source).toBe('bootstrap');
    expect(bootstrap.relays.every((relay) => DEFAULT_BOOTSTRAP_RELAYS.includes(relay))).toBe(true);
  });
});

describe('relay delivery pacing', () => {
  it('spaces events per relay while other relays proceed independently', () => {
    const plan = planRelayDeliveries(
      [
        { id: 'a', relays: ['wss://one', 'wss://two'] },
        { id: 'b', relays: ['wss://one'] },
        { id: 'c', relays: ['wss://one', 'wss://one'] },
      ],
      1000
    );
    expect(plan).toEqual([
      { id: 'a', relay: 'wss://one', delayMs: 0 },
      { id: 'a', relay: 'wss://two', delayMs: 0 },
      { id: 'b', relay: 'wss://one', delayMs: 1000 },
      { id: 'c', relay: 'wss://one', delayMs: 2000 },
    ]);
  });

  it('rejects negative intervals', () => {
    expect(() => planRelayDeliveries([], -1)).toThrow();
  });
});
