import { describe, it, expect } from 'vitest';
import { finalizeEvent, generateSecretKey, getPublicKey, nip04, nip44, type NostrEvent } from 'nostr-tools';
import {
  decodeNip19,
  pubkeyToNpub,
  noteIdToNote,
  normalizeToHexPubkey,
  profileToNprofile,
  eventToNevent,
  addressToNaddr,
  getNostrClientEventUrl,
  getNostrClientProfileUrl,
  NOSTR_LINK_PROVIDERS,
} from '../src/nostr/nip19';
import { extractAuthorRelays, parseNip65Tags } from '../src/nostr/nip65';
import { createNip98Header, verifyNip98Header } from '../src/nostr/nip98';
import {
  NIP46_EVENT_KIND,
  connectBunker,
  createBunkerRemoteSigner,
  parseBunkerURI,
  toResumableBunkerURI,
  type Nip46Request,
  type Nip46Response,
  type Nip46WebSocketLike,
  type Nip46WebSocketMessageEvent,
} from '../src/nostr/nip46';
import {
  parseProfileEvent,
  getAuthorDisplayName,
  getAuthorHandleOrNip05,
  formatNostrIdentity,
} from '../src/nostr/parsers/profile';
import { parseNoteEvent } from '../src/nostr/parsers/note';
import { parseArticleEvent } from '../src/nostr/parsers/article';
import { parseVideoEvent, isValidMediaHighlight } from '../src/nostr/parsers/video';
import { parseZapEvent, aggregateZapLeaderboard, extractSatsFromBolt11 } from '../src/nostr/parsers/zaps';
import { processNostrAuthorEvents } from '../src/nostr/ingestion';

describe('Nostr Domain Logic', () => {
  const testSecretKey = generateSecretKey();
  const testPubkey = getPublicKey(testSecretKey);

  describe('NIP-19 Entity Encoding & Decoding', () => {
    it('encodes and decodes npub', () => {
      const npub = pubkeyToNpub(testPubkey);
      expect(npub.startsWith('npub1')).toBe(true);

      const decoded = decodeNip19(npub);
      expect(decoded.type).toBe('npub');
      expect(decoded.data).toBe(testPubkey);

      const normalized = normalizeToHexPubkey(npub);
      expect(normalized).toBe(testPubkey);
    });

    it('encodes and decodes note', () => {
      const hexEventId = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2';
      const note = noteIdToNote(hexEventId);
      expect(note.startsWith('note1')).toBe(true);

      const decoded = decodeNip19(note);
      expect(decoded.type).toBe('note');
      expect(decoded.data).toBe(hexEventId);
    });

    it('encodes nprofile and naddr', () => {
      const nprofile = profileToNprofile(testPubkey, ['wss://relay.damus.io']);
      expect(nprofile.startsWith('nprofile1')).toBe(true);

      const naddr = addressToNaddr(30023, testPubkey, 'my-first-article', ['wss://nos.lol']);
      expect(naddr.startsWith('naddr1')).toBe(true);
      const decodedAddr = decodeNip19(naddr);
      expect(decodedAddr.type).toBe('naddr');
      expect(decodedAddr.data.identifier).toBe('my-first-article');
    });

    it('generates canonical URLs across all supported Nostr web clients', () => {
      const npub = pubkeyToNpub(testPubkey);
      const testEventId = 'note1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq';

      expect(NOSTR_LINK_PROVIDERS).toHaveLength(7);

      expect(getNostrClientEventUrl(testEventId, 'primal')).toBe(`https://primal.net/e/${testEventId}`);
      expect(getNostrClientEventUrl(testEventId, 'jemre')).toBe(`https://j.emre.xyz/${testEventId}`);
      expect(getNostrClientEventUrl(testEventId, 'njump')).toBe(`https://njump.me/${testEventId}`);
      expect(getNostrClientEventUrl(testEventId, 'nostrat')).toBe(`https://nostr.at/${testEventId}`);
      expect(getNostrClientEventUrl(testEventId, 'ditto')).toBe(`https://ditto.pub/notes/${testEventId}`);
      expect(getNostrClientEventUrl(testEventId, 'poster')).toBe(`https://poster.place/${testEventId}`);
      expect(getNostrClientEventUrl(testEventId, 'coracle')).toBe(`https://coracle.social/notes/${testEventId}`);

      expect(getNostrClientProfileUrl(npub, 'primal')).toBe(`https://primal.net/p/${npub}`);
      expect(getNostrClientProfileUrl(npub, 'jemre')).toBe(`https://j.emre.xyz/${npub}`);
      expect(getNostrClientProfileUrl(npub, 'ditto')).toBe(`https://ditto.pub/users/${npub}`);
      expect(getNostrClientProfileUrl(npub, 'coracle')).toBe(`https://coracle.social/people/${npub}`);
    });
  });

  describe('NIP-65 Relay Discovery', () => {
    it('parses relay list tags with read/write markers', () => {
      const tags = [
        ['r', 'wss://relay.damus.io', 'read'],
        ['r', 'wss://nos.lol', 'write'],
        ['r', 'wss://purplepag.es'],
      ];

      const parsed = parseNip65Tags(tags);
      expect(parsed).toHaveLength(3);
      expect(parsed[0]).toEqual({ url: 'wss://relay.damus.io', read: true, write: false });
      expect(parsed[1]).toEqual({ url: 'wss://nos.lol', read: false, write: true });
      expect(parsed[2]).toEqual({ url: 'wss://purplepag.es', read: true, write: true });

      const authorRelays = extractAuthorRelays(testPubkey, tags);
      expect(authorRelays.writeRelays).toContain('wss://nos.lol');
      expect(authorRelays.writeRelays).toContain('wss://purplepag.es');
      expect(authorRelays.readRelays).toContain('wss://relay.damus.io');
    });
  });

  describe('NIP-98 HTTP Auth Header', () => {
    const targetUrl = 'https://api.nostrnewsletter.com/api/v1/newsletters/generate';
    const method = 'POST';

    it('creates and verifies valid NIP-98 Authorization header', async () => {
      const authHeader = createNip98Header(targetUrl, method, testSecretKey);
      expect(authHeader.startsWith('Nostr ')).toBe(true);

      const result = await verifyNip98Header(authHeader, targetUrl, method);
      expect(result.valid).toBe(true);
      expect(result.pubkey).toBe(testPubkey);
    });

    it('rejects mismatched method or URL', async () => {
      const authHeader = createNip98Header(targetUrl, method, testSecretKey);
      const invalidMethodResult = await verifyNip98Header(authHeader, targetUrl, 'GET');
      expect(invalidMethodResult.valid).toBe(false);
      expect(invalidMethodResult.error).toContain('method mismatch');

      const invalidUrlResult = await verifyNip98Header(authHeader, 'https://different-url.com', method);
      expect(invalidUrlResult.valid).toBe(false);
      expect(invalidUrlResult.error).toContain('URL mismatch');
    });
  });

  describe('NIP-46 Bunker Protocol & Security (SSRF)', () => {
    function createMockBunkerSocketFactory(
      bunkerSecretKey: Uint8Array,
      handler: (req: Nip46Request, clientPubkey: string) => Promise<Nip46Response> | Nip46Response,
      encryption: 'nip44' | 'nip04' = 'nip44'
    ): (relayUrl: string) => Nip46WebSocketLike {
      return () => {
        const listeners: Record<string, Array<(event: Nip46WebSocketMessageEvent) => void>> = {
          open: [],
          message: [],
          error: [],
          close: [],
        };
        let subscriptionId = '';
        let openState = 1;

        const ws: Nip46WebSocketLike = {
          get readyState() {
            return openState;
          },
          addEventListener(type, listener) {
            listeners[type]?.push(listener);
            if (type === 'open') {
              queueMicrotask(() => listener({ data: undefined }));
            }
          },
          send(raw: string) {
            const parsed = JSON.parse(raw) as unknown[];
            if (parsed[0] === 'REQ' && typeof parsed[1] === 'string') {
              subscriptionId = parsed[1];
              return;
            }
            if (parsed[0] === 'EVENT' && parsed[1]) {
              const reqEvent = parsed[1] as NostrEvent;
              const clientPubkey = reqEvent.pubkey.toLowerCase();
              const convKey = nip44.v2.utils.getConversationKey(bunkerSecretKey, clientPubkey);
              const decrypted = JSON.parse(nip44.v2.decrypt(reqEvent.content, convKey)) as Nip46Request;

              Promise.resolve(handler(decrypted, clientPubkey)).then(async (rpcResponse) => {
                const responseContent =
                  encryption === 'nip04'
                    ? await nip04.encrypt(bunkerSecretKey, clientPubkey, JSON.stringify(rpcResponse))
                    : nip44.v2.encrypt(JSON.stringify(rpcResponse), convKey);

                const responseEvent = finalizeEvent(
                  {
                    kind: NIP46_EVENT_KIND,
                    created_at: Math.floor(Date.now() / 1000),
                    tags: [['p', clientPubkey]],
                    content: responseContent,
                  },
                  bunkerSecretKey
                );
                const payload = JSON.stringify(['EVENT', subscriptionId, responseEvent]);
                for (const listener of listeners.message ?? []) {
                  listener({ data: payload });
                }
              });
            }
          },
          close() {
            openState = 3;
          },
        };
        return ws;
      };
    }

    it('parses bunker URI correctly and strips one-time secret in toResumableBunkerURI', () => {
      const uri = `bunker://${testPubkey}?relay=wss://relay.damus.io&relay=wss://nos.lol&secret=client_secret_123`;
      const parsed = parseBunkerURI(uri);

      expect(parsed.bunkerPubkey).toBe(testPubkey);
      expect(parsed.relays).toContain('wss://relay.damus.io');
      expect(parsed.relays).toContain('wss://nos.lol');
      expect(parsed.secret).toBe('client_secret_123');

      const resumable = toResumableBunkerURI(uri);
      expect(resumable).not.toContain('client_secret_123');
      expect(resumable).not.toContain('secret=');
      expect(parseBunkerURI(resumable).bunkerPubkey).toBe(testPubkey);
    });

    it('Security: rejects SSRF private/loopback/insecure relays in parseBunkerURI', () => {
      expect(() =>
        parseBunkerURI(`bunker://${testPubkey}?relay=wss://127.0.0.1:4848`)
      ).toThrow(/Invalid bunker relay URL/i);
      expect(() =>
        parseBunkerURI(`bunker://${testPubkey}?relay=wss://169.254.169.254/latest`)
      ).toThrow(/Invalid bunker relay URL/i);
      expect(() =>
        parseBunkerURI(`bunker://${testPubkey}?relay=ws://relay.damus.io`)
      ).toThrow(/Invalid bunker relay URL/i);
    });

    it('completes connect + get_public_key handshake when user pubkey differs from bunker signer pubkey', async () => {
      const bunkerKey = generateSecretKey();
      const bunkerPubkey = getPublicKey(bunkerKey);
      const remoteUserKey = generateSecretKey();
      const remoteUserPubkey = getPublicKey(remoteUserKey);
      const clientSecretKey = generateSecretKey();

      const seenMethods: string[] = [];
      const webSocketFactory = createMockBunkerSocketFactory(bunkerKey, (req) => {
        seenMethods.push(req.method);
        if (req.method === 'connect') {
          expect(req.params[0]).toBe(bunkerPubkey);
          expect(req.params[1]).toBe('one_time_secret');
          return { id: req.id, result: 'ack' };
        }
        if (req.method === 'get_public_key') {
          return { id: req.id, result: remoteUserPubkey };
        }
        if (req.method === 'sign_event') {
          const template = JSON.parse(req.params[0] ?? '{}');
          const signed = finalizeEvent(template, remoteUserKey);
          return { id: req.id, result: JSON.stringify(signed) };
        }
        return { id: req.id, error: 'Unsupported method' };
      });

      const session = await connectBunker(
        `bunker://${bunkerPubkey}?relay=wss://relay.damus.io&secret=one_time_secret`,
        clientSecretKey,
        { webSocketFactory }
      );

      expect(seenMethods).toEqual(['connect', 'get_public_key']);
      expect(session.bunkerPubkey).toBe(bunkerPubkey);
      expect(session.userPubkey).toBe(remoteUserPubkey);
      expect(session.resumableBunkerUri).not.toContain('one_time_secret');

      const signed = await session.signEvent({
        kind: 27235,
        created_at: Math.floor(Date.now() / 1000),
        tags: [
          ['u', 'https://api.nostrnewsletter.com/api/newsletters'],
          ['method', 'GET'],
        ],
        content: '',
      });
      expect(signed.pubkey).toBe(remoteUserPubkey);
    });

    it('supports NIP-04 encrypted response fallback and rejects impostor signed event pubkeys', async () => {
      const bunkerKey = generateSecretKey();
      const bunkerPubkey = getPublicKey(bunkerKey);
      const expectedUserKey = generateSecretKey();
      const expectedUserPubkey = getPublicKey(expectedUserKey);
      const impostorKey = generateSecretKey();
      const clientSecretKey = generateSecretKey();

      const webSocketFactory = createMockBunkerSocketFactory(
        bunkerKey,
        (req) => {
          if (req.method === 'sign_event') {
            const template = JSON.parse(req.params[0] ?? '{}');
            const signedByImpostor = finalizeEvent(template, impostorKey);
            return { id: req.id, result: JSON.stringify(signedByImpostor) };
          }
          return { id: req.id, result: expectedUserPubkey };
        },
        'nip04'
      );

      const signer = createBunkerRemoteSigner(
        {
          bunkerPubkey,
          relays: ['wss://relay.damus.io'],
          clientSecretKey,
          userPubkey: expectedUserPubkey,
        },
        { webSocketFactory }
      );

      await expect(
        signer.signEvent({
          kind: 1,
          created_at: Math.floor(Date.now() / 1000),
          tags: [],
          content: 'test',
        })
      ).rejects.toThrow(/does not match authenticated user pubkey/i);
    });
  });

  describe('Event Parsers & Ingestion', () => {
    it('parses Kind 0 Profile event', () => {
      const profileEvent = {
        id: 'prof_id_1',
        pubkey: testPubkey,
        created_at: 1700000000,
        kind: 0,
        tags: [],
        content: JSON.stringify({
          name: 'alice',
          display_name: 'Alice Nostr',
          about: 'Decentralized creator',
          lud16: 'alice@getalby.com',
          website: 'https://alice.xyz',
        }),
        sig: 'sig_dummy',
      };

      const parsed = parseProfileEvent(profileEvent);
      expect(parsed.displayName).toBe('Alice Nostr');
      expect(parsed.lud16).toBe('alice@getalby.com');
      expect(parsed.website).toBe('https://alice.xyz');
    });

    it('parses Kind 1 Note event and extracts media', () => {
      const noteEvent = {
        id: 'note_id_1',
        pubkey: testPubkey,
        created_at: 1700000100,
        kind: 1,
        tags: [['t', 'bitcoin']],
        content: 'Check out this screenshot https://images.unsplash.com/photo.png and video https://media.nostr.com/video.mp4 cool stuff!',
        sig: 'sig_dummy',
      };

      const parsed = parseNoteEvent(noteEvent);
      expect(parsed.isRoot).toBe(true);
      expect(parsed.imageUrls).toContain('https://images.unsplash.com/photo.png');
      expect(parsed.videoUrls).toContain('https://media.nostr.com/video.mp4');
      expect(parsed.hashtags).toContain('bitcoin');
    });

    it('parses Kind 30023 Long-form Article', () => {
      const articleEvent = {
        id: 'art_id_1',
        pubkey: testPubkey,
        created_at: 1700000200,
        kind: 30023,
        tags: [
          ['d', 'the-future-of-media'],
          ['title', 'The Future of Media on Nostr'],
          ['summary', 'Why open protocols win over walled gardens.'],
          ['image', 'https://banner.url/cover.jpg'],
          ['t', 'nostr'],
        ],
        content: '# The Future of Media\n\nNostr offers sovereign publishing...',
        sig: 'sig_dummy',
      };

      const parsed = parseArticleEvent(articleEvent);
      expect(parsed.title).toBe('The Future of Media on Nostr');
      expect(parsed.identifier).toBe('the-future-of-media');
      expect(parsed.image).toBe('https://banner.url/cover.jpg');
      expect(parsed.estimatedReadTimeMinutes).toBeGreaterThanOrEqual(1);
    });

    it('parses Kind 9735 Zaps and aggregates leaderboard', () => {
      expect(extractSatsFromBolt11('lnbc100u1p3xxxx')).toBe(10_000);
      expect(extractSatsFromBolt11('lnbc500n1p3xxxx')).toBe(50);

      const sender1 = '1111111111111111111111111111111111111111111111111111111111111111';
      const sender2 = '2222222222222222222222222222222222222222222222222222222222222222';

      const zap1 = {
        id: 'zap1',
        pubkey: 'relay_pubkey',
        created_at: 1700000300,
        kind: 9735,
        tags: [
          ['p', testPubkey],
          ['bolt11', 'lnbc100u1p3xxxx'],
          ['description', JSON.stringify({ pubkey: sender1, content: 'Great article!' })],
        ],
        content: '',
        sig: 'sig_dummy',
      };

      const zap2 = {
        id: 'zap2',
        pubkey: 'relay_pubkey',
        created_at: 1700000350,
        kind: 9735,
        tags: [
          ['p', testPubkey],
          ['bolt11', 'lnbc100u1p3xxxx'],
          ['description', JSON.stringify({ pubkey: sender1, content: 'Keep going!' })],
        ],
        content: '',
        sig: 'sig_dummy',
      };

      const zap3 = {
        id: 'zap3',
        pubkey: 'relay_pubkey',
        created_at: 1700000400,
        kind: 9735,
        tags: [
          ['p', testPubkey],
          ['bolt11', 'lnbc500n1p3xxxx'],
          ['description', JSON.stringify({ pubkey: sender2, content: 'Nice' })],
        ],
        content: '',
        sig: 'sig_dummy',
      };

      const parsedZap1 = parseZapEvent(zap1);
      const parsedZap2 = parseZapEvent(zap2);
      const parsedZap3 = parseZapEvent(zap3);

      expect(parsedZap1.amountSats).toBe(10_000);
      expect(parsedZap1.senderPubkey).toBe(sender1);

      const profilesMap = new Map([
        [sender1, { name: 'delirehberi', displayName: 'Emre Yılmaz', nip05: 'delirehberi@workouse.com' }],
        [sender2, { name: 'alice', nip05: 'alice@domain.org' }],
      ]);

      const leaderboard = aggregateZapLeaderboard([parsedZap1, parsedZap2, parsedZap3], 10, profilesMap);
      expect(leaderboard[0]?.pubkey).toBe(sender1);
      expect(leaderboard[0]?.name).toBe('Emre Yılmaz');
      expect(leaderboard[0]?.nip05).toBe('delirehberi@workouse.com');
      expect(leaderboard[0]?.totalSats).toBe(20_000);
      expect(leaderboard[0]?.zapCount).toBe(2);
      expect(leaderboard[1]?.pubkey).toBe(sender2);
      expect(leaderboard[1]?.name).toBe('alice');
      expect(leaderboard[1]?.nip05).toBe('alice@domain.org');
      expect(leaderboard[1]?.totalSats).toBe(50);
    });

    it('filters out bare uncaptioned image files from media highlights', () => {
      // 1. Bare Blossom image upload without title or summary (should be filtered out)
      const bareImageEvent = {
        id: 'img1',
        pubkey: testPubkey,
        created_at: 1700000500,
        kind: 1063,
        tags: [
          ['url', 'https://blossom.primal.net/3d316f26206bbf85f77b53f1c1356a48c324e6134927378a27ccc6216d0c681c.png'],
          ['m', 'image/png'],
        ],
        content: '',
        sig: 'sig',
      };
      const parsedBare = parseVideoEvent(bareImageEvent);
      expect(isValidMediaHighlight(parsedBare)).toBe(false);

      // 2. Real video highlight with title and stream URL (should be accepted)
      const validVideoEvent = {
        id: 'vid1',
        pubkey: testPubkey,
        created_at: 1700000600,
        kind: 34235,
        tags: [
          ['d', 'nostr-dev-call-42'],
          ['title', 'Nostr Developer Architecture Call #42'],
          ['summary', 'Deep dive into decentralized relay protocols and NWC specifications.'],
          ['url', 'https://cdn.nostr.build/videos/dev-call-42.mp4'],
        ],
        content: 'Deep dive into decentralized relay protocols and NWC specifications.',
        sig: 'sig',
      };
      const parsedVideo = parseVideoEvent(validVideoEvent);
      expect(isValidMediaHighlight(parsedVideo)).toBe(true);

      // Ingesting both events should only keep the valid video
      const activity = processNostrAuthorEvents(testPubkey, [bareImageEvent, validVideoEvent]);
      expect(activity.videos).toHaveLength(1);
      expect(activity.videos[0]?.id).toBe('vid1');
    });

    it('processes author activity batch comprehensively', () => {
      const events = [
        {
          id: 'note_1',
          pubkey: testPubkey,
          created_at: 1700000100,
          kind: 1,
          tags: [],
          content: 'Hello Nostr world',
          sig: 's',
        },
      ];

      const activity = processNostrAuthorEvents(testPubkey, events);
      expect(activity.pubkey).toBe(testPubkey);
      expect(activity.notes).toHaveLength(1);
      expect(activity.stats.totalNotes).toBe(1);
    });

    it('handles empty relays or filters in fetchEventsFromRelays gracefully', async () => {
      const { fetchEventsFromRelays } = await import('../src/nostr/fetcher');
      const emptyRelays = await fetchEventsFromRelays([], [{ kinds: [1] }]);
      expect(emptyRelays).toEqual([]);

      const emptyFilters = await fetchEventsFromRelays(['wss://relay.damus.io'], []);
      expect(emptyFilters).toEqual([]);
    });

    it('resolves author identity with displayName, nip05, name and npub fallbacks', () => {
      const npubSample = 'npub1delirehberi00000000000000000000000000000000000000000000000000';

      // 1. Full profile
      const fullProfile = {
        pubkey: testPubkey,
        npub: npubSample,
        displayName: 'Emre Yılmaz',
        name: 'delirehberi',
        nip05: 'delirehberi@workouse.com',
        updatedAt: 1700000000,
      };
      expect(getAuthorDisplayName(fullProfile, npubSample)).toBe('Emre Yılmaz');
      expect(getAuthorHandleOrNip05(fullProfile, npubSample)).toBe('delirehberi@workouse.com');

      const fullIdent = formatNostrIdentity(fullProfile, npubSample);
      expect(fullIdent.displayName).toBe('Emre Yılmaz');
      expect(fullIdent.handle).toBe('delirehberi@workouse.com');
      expect(fullIdent.nip05).toBe('delirehberi@workouse.com');
      expect(fullIdent.hasNip05).toBe(true);

      // 2. Profile with name and nip05 only (no displayName)
      const nameNip05Profile = {
        name: 'delirehberi',
        nip05: 'delirehberi@workouse.com',
      };
      expect(getAuthorDisplayName(nameNip05Profile, npubSample)).toBe('delirehberi');
      expect(getAuthorHandleOrNip05(nameNip05Profile, npubSample)).toBe('delirehberi@workouse.com');

      // 3. Profile with only nip05
      const onlyNip05Profile = {
        nip05: 'satoshi@bitcoin.org',
      };
      expect(getAuthorDisplayName(onlyNip05Profile, npubSample)).toBe('satoshi@bitcoin.org');
      expect(getAuthorHandleOrNip05(onlyNip05Profile, npubSample)).toBe('satoshi@bitcoin.org');

      // 4. Profile with only name
      const onlyNameProfile = {
        name: 'satoshi',
      };
      expect(getAuthorDisplayName(onlyNameProfile, npubSample)).toBe('satoshi');
      expect(getAuthorHandleOrNip05(onlyNameProfile, npubSample)).toBe('@satoshi');

      // 5. Empty profile with npub passed (ensures clean fallback to Nostr Creator)
      expect(getAuthorDisplayName(null, npubSample)).toBe('Nostr Creator');
      expect(getAuthorHandleOrNip05(null, npubSample)).toBe('');

      // 6. Custom non-npub fallback name
      expect(getAuthorDisplayName(null, 'Custom Alias')).toBe('Custom Alias');
      expect(getAuthorHandleOrNip05(null, 'Custom Alias')).toBe('Custom Alias');

      // 7. Completely empty
      expect(getAuthorDisplayName(null, undefined)).toBe('Nostr Creator');
      expect(getAuthorHandleOrNip05(null, undefined)).toBe('');
    });
  });
});

