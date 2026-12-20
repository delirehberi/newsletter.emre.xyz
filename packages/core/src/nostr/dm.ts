/**
 * Nostr direct-message construction for newsletter broadcasts.
 * - NIP-17: kind 14 rumor -> NIP-59 kind 13 seal -> kind 1059 gift wrap (NIP-44 v2 encryption).
 * - NIP-04: legacy kind 4 fallback for recipients that do not publish a NIP-17 inbox.
 *
 * The creator's key never has to leave the client: all signing and encryption goes through `DmSigner`,
 * which wraps either a raw secret key or NIP-07 / NIP-46 callbacks.
 */

import { finalizeEvent, generateSecretKey, getEventHash, getPublicKey, nip04, nip17, nip44 } from 'nostr-tools';
import type { NostrEvent, UnsignedEvent } from 'nostr-tools';

export const DM_RUMOR_KIND = 14;
export const DM_SEAL_KIND = 13;
export const DM_GIFT_WRAP_KIND = 1059;
export const DM_LEGACY_KIND = 4;
/** NIP-59 asks for wrap/seal timestamps randomized up to two days into the past. */
export const MAX_TIMESTAMP_JITTER_SECONDS = 2 * 24 * 60 * 60;
const SECONDS_PER_MILLISECOND = 1_000;

/** Signing and encryption primitives needed to build DMs; implemented by key, NIP-07 or NIP-46 signers. */
export interface DmSigner {
  pubkey: string;
  signEvent(event: UnsignedEvent): Promise<NostrEvent>;
  nip44Encrypt(peerPubkey: string, plaintext: string): Promise<string>;
  /** Only needed for the NIP-04 fallback. */
  nip04Encrypt?(peerPubkey: string, plaintext: string): Promise<string>;
}

/** A signer backed by an in-memory secret key (local session keys, tests). */
export function createSecretKeyDmSigner(secretKey: Uint8Array): DmSigner {
  return {
    pubkey: getPublicKey(secretKey),
    signEvent: async (event) => finalizeEvent(event, secretKey),
    nip44Encrypt: async (peerPubkey, plaintext) =>
      nip44.encrypt(plaintext, nip44.getConversationKey(secretKey, peerPubkey)),
    nip04Encrypt: async (peerPubkey, plaintext) => nip04.encrypt(secretKey, peerPubkey, plaintext),
  };
}

/** A signer driven by NIP-07 (`window.nostr`) style callbacks. */
export interface Nip07LikeSigner {
  getPublicKey(): Promise<string>;
  signEvent(event: UnsignedEvent): Promise<NostrEvent>;
  nip44?: { encrypt(pubkey: string, plaintext: string): Promise<string> };
  nip04?: { encrypt(pubkey: string, plaintext: string): Promise<string> };
}

export async function createNip07DmSigner(extension: Nip07LikeSigner): Promise<DmSigner> {
  const nip44Api = extension.nip44;
  if (!nip44Api) throw new Error('This signer does not support NIP-44 encryption, which NIP-17 requires');
  const nip04Api = extension.nip04;
  return {
    pubkey: await extension.getPublicKey(),
    signEvent: (event) => extension.signEvent(event),
    nip44Encrypt: (peerPubkey, plaintext) => nip44Api.encrypt(peerPubkey, plaintext),
    nip04Encrypt: nip04Api ? (peerPubkey, plaintext) => nip04Api.encrypt(peerPubkey, plaintext) : undefined,
  };
}

export interface BuildDmOptions {
  /** Unix seconds; defaults to now. */
  now?: number;
  /** Returns a value in [0, 1); injectable for deterministic tests. */
  random?: () => number;
  /** Optional NIP-17 conversation title (`subject` tag). */
  subject?: string;
}

function nowSeconds(options: BuildDmOptions): number {
  return options.now ?? Math.floor(Date.now() / SECONDS_PER_MILLISECOND);
}

function randomizedPast(now: number, random: () => number): number {
  return now - Math.floor(random() * MAX_TIMESTAMP_JITTER_SECONDS);
}

/**
 * Builds the NIP-17 gift wrap carrying `markdown` for one recipient. Only the wrap is meant to be
 * published: it is signed by a throwaway key and hides sender, content and true timestamp.
 */
export async function buildGiftWrappedDm(
  signer: DmSigner,
  recipientPubkey: string,
  markdown: string,
  options: BuildDmOptions = {}
): Promise<NostrEvent> {
  const now = nowSeconds(options);
  const random = options.random ?? Math.random;

  const rumorBase: UnsignedEvent = {
    kind: DM_RUMOR_KIND,
    pubkey: signer.pubkey,
    created_at: now,
    tags: [['p', recipientPubkey], ...(options.subject ? [['subject', options.subject]] : [])],
    content: markdown,
  };
  // The rumor is deliberately unsigned (NIP-59) so a leaked copy is deniable.
  const rumor = { ...rumorBase, id: getEventHash(rumorBase) };

  const seal = await signer.signEvent({
    kind: DM_SEAL_KIND,
    pubkey: signer.pubkey,
    created_at: randomizedPast(now, random),
    tags: [],
    content: await signer.nip44Encrypt(recipientPubkey, JSON.stringify(rumor)),
  });

  const wrapKey = generateSecretKey();
  const wrapConversationKey = nip44.getConversationKey(wrapKey, recipientPubkey);
  return finalizeEvent(
    {
      kind: DM_GIFT_WRAP_KIND,
      created_at: randomizedPast(now, random),
      tags: [['p', recipientPubkey]],
      content: nip44.encrypt(JSON.stringify(seal), wrapConversationKey),
    },
    wrapKey
  );
}

/** Builds a legacy NIP-04 kind 4 DM. Leaks sender, recipient and timing, so use only as a fallback. */
export async function buildLegacyDm(
  signer: DmSigner,
  recipientPubkey: string,
  markdown: string,
  options: BuildDmOptions = {}
): Promise<NostrEvent> {
  if (!signer.nip04Encrypt) throw new Error('This signer does not support NIP-04 encryption');
  return signer.signEvent({
    kind: DM_LEGACY_KIND,
    pubkey: signer.pubkey,
    created_at: nowSeconds(options),
    tags: [['p', recipientPubkey]],
    content: await signer.nip04Encrypt(recipientPubkey, markdown),
  });
}

export type DmProtocol = 'nip17' | 'nip04';

/** Builds a DM with the requested protocol. */
export function buildDm(
  protocol: DmProtocol,
  signer: DmSigner,
  recipientPubkey: string,
  markdown: string,
  options: BuildDmOptions = {}
): Promise<NostrEvent> {
  return protocol === 'nip17'
    ? buildGiftWrappedDm(signer, recipientPubkey, markdown, options)
    : buildLegacyDm(signer, recipientPubkey, markdown, options);
}

/** Opens a NIP-17 gift wrap addressed to `recipientSecretKey` and returns the inner kind 14 message. */
export function unwrapGiftWrappedDm(wrap: NostrEvent, recipientSecretKey: Uint8Array): { kind: number; pubkey: string; content: string; tags: string[][] } {
  const rumor = nip17.unwrapEvent(wrap, recipientSecretKey);
  return { kind: rumor.kind, pubkey: rumor.pubkey, content: rumor.content, tags: rumor.tags };
}
