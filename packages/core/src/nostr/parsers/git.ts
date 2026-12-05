/**
 * Kind 30617 (NIP-34 Git Repositories) & Kind 1617 (Patches/Releases) Parser
 * Extracts open source repository announcements, code patches, maintainers, and clone URLs.
 */

import type { NostrEvent } from 'nostr-tools';
import { pubkeyToNpub, addressToNaddr } from '../nip19';

export interface ParsedGitRepo {
  id: string;
  naddr: string;
  pubkey: string;
  npub: string;
  identifier: string;
  name: string;
  description: string;
  cloneUrls: string[];
  webUrls: string[];
  maintainers: string[];
  createdAt: number;
}

export interface ParsedGitPatch {
  id: string;
  pubkey: string;
  npub: string;
  commitHash?: string;
  repoAddress?: string;
  content: string;
  createdAt: number;
}

export function parseGitRepoEvent(event: NostrEvent): ParsedGitRepo {
  if (event.kind !== 30617) {
    throw new Error(`Expected Kind 30617 git repo event, got Kind ${event.kind}`);
  }

  const npub = pubkeyToNpub(event.pubkey);
  let identifier = '';
  let name = 'Untitled Repository';
  let description = (event.content || '').trim();
  const cloneUrls: string[] = [];
  const webUrls: string[] = [];
  const maintainers: string[] = [];

  for (const tag of event.tags) {
    const [tagKey, val] = tag;
    if (!val) continue;

    if (tagKey === 'd') {
      identifier = val;
    } else if (tagKey === 'name') {
      name = val.trim();
    } else if (tagKey === 'description') {
      description = val.trim();
    } else if (tagKey === 'clone') {
      cloneUrls.push(val.trim());
    } else if (tagKey === 'web') {
      webUrls.push(val.trim());
    } else if (tagKey === 'maintainers') {
      maintainers.push(val.trim());
    }
  }

  const naddr = addressToNaddr(event.kind, event.pubkey, identifier);

  return {
    id: event.id,
    naddr,
    pubkey: event.pubkey,
    npub,
    identifier,
    name,
    description,
    cloneUrls,
    webUrls,
    maintainers,
    createdAt: event.created_at,
  };
}

export function parseGitPatchEvent(event: NostrEvent): ParsedGitPatch {
  if (event.kind !== 1617) {
    throw new Error(`Expected Kind 1617 git patch event, got Kind ${event.kind}`);
  }

  const npub = pubkeyToNpub(event.pubkey);
  let commitHash: string | undefined;
  let repoAddress: string | undefined;

  for (const tag of event.tags) {
    const [tagKey, val] = tag;
    if (!val) continue;

    if (tagKey === 'commit') {
      commitHash = val.trim();
    } else if (tagKey === 'a') {
      repoAddress = val.trim();
    }
  }

  return {
    id: event.id,
    pubkey: event.pubkey,
    npub,
    commitHash,
    repoAddress,
    content: (event.content || '').trim(),
    createdAt: event.created_at,
  };
}
