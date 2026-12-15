import type { SignedNostrEvent } from '@nostr-newsletter/core';
import { NostrNewsletterClient, type ApiResponse, type NostrEventTemplate } from './api';

export type SessionData = NonNullable<Awaited<ReturnType<NostrNewsletterClient['getMe']>>['data']>;

export type SignerCandidate =
  /** nsec or generated key that signs requests locally. */
  | { kind: 'local'; secretKey: Uint8Array }
  /** NIP-07 extension or NIP-46 bunker; `ownedSecret` is the bunker client key to zero later. */
  | {
      kind: 'remote';
      signEvent: (template: NostrEventTemplate) => Promise<SignedNostrEvent>;
      ownedSecret?: Uint8Array;
    };

export type RestoreOutcome =
  | { status: 'authenticated'; data: SessionData }
  /** The server rejected the session twice (401/403) or it belongs to another pubkey. */
  | { status: 'unauthorized' }
  /** Network failure, 5xx or signer error: the stored session may still be valid. */
  | { status: 'unavailable'; error: string };

export interface SessionSignerOptions {
  retryDelayMs?: number;
}

const DEFAULT_RETRY_DELAY_MS = 1000;
const HTTP_UNAUTHORIZED = 401;
const HTTP_FORBIDDEN = 403;

function ownedSecretOf(candidate: SignerCandidate): Uint8Array | null {
  return candidate.kind === 'local' ? candidate.secretKey : (candidate.ownedSecret ?? null);
}

/** A throwaway client signing with the candidate, so the active client is untouched until it is accepted. */
function trialClient(candidate: SignerCandidate): NostrNewsletterClient {
  if (candidate.kind === 'local') {
    return new NostrNewsletterClient({ getSecretKey: () => candidate.secretKey });
  }
  return new NostrNewsletterClient({ getSecretKey: () => null, signEvent: candidate.signEvent });
}

function isSamePubkey(data: SessionData, expectedPubkey: string): boolean {
  return data.user.pubkey.toLowerCase() === expectedPubkey.toLowerCase();
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function classifyMeResponse(res: ApiResponse<SessionData>, expectedPubkey: string): RestoreOutcome {
  if (res.success && res.data) {
    return isSamePubkey(res.data, expectedPubkey)
      ? { status: 'authenticated', data: res.data }
      : { status: 'unauthorized' };
  }
  if (res.httpStatus === HTTP_UNAUTHORIZED || res.httpStatus === HTTP_FORBIDDEN) {
    return { status: 'unauthorized' };
  }
  return { status: 'unavailable', error: res.error || `HTTP ${res.httpStatus ?? 'error'}` };
}

async function fetchSession(client: NostrNewsletterClient, expectedPubkey: string): Promise<RestoreOutcome> {
  try {
    return classifyMeResponse(await client.getMe(), expectedPubkey);
  } catch (err) {
    return { status: 'unavailable', error: errorMessage(err) };
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Owns the secret behind the shared API client's signer. A candidate signer is checked on a
 * throwaway client and only becomes active once the server accepts it; a rejected candidate's
 * secret is zeroed and the previously active signer keeps working.
 */
export class SessionSigner {
  private ownedSecret: Uint8Array | null = null;
  private readonly retryDelayMs: number;

  constructor(
    private readonly client: NostrNewsletterClient,
    options: SessionSignerOptions = {}
  ) {
    this.retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  }

  async login(
    candidate: SignerCandidate,
    params: { expectedPubkey: string; fallbackError: string }
  ): Promise<SessionData> {
    try {
      const res = await trialClient(candidate).login();
      if (!res.success || !res.data) {
        throw new Error(res.error || params.fallbackError);
      }
      if (!isSamePubkey(res.data, params.expectedPubkey)) {
        throw new Error('Login was signed with an unexpected public key.');
      }
      this.activate(candidate);
      return res.data;
    } catch (err) {
      ownedSecretOf(candidate)?.fill(0);
      throw err;
    }
  }

  /**
   * Re-validates a stored session, retrying once so a single 401 (e.g. clock skew on the
   * NIP-98 timestamp) or a network blip does not end it.
   */
  async restore(candidate: SignerCandidate, expectedPubkey: string): Promise<RestoreOutcome> {
    const trial = trialClient(candidate);
    let outcome = await fetchSession(trial, expectedPubkey);
    if (outcome.status !== 'authenticated') {
      await delay(this.retryDelayMs);
      outcome = await fetchSession(trial, expectedPubkey);
    }
    if (outcome.status === 'authenticated') {
      this.activate(candidate);
    } else {
      ownedSecretOf(candidate)?.fill(0);
    }
    return outcome;
  }

  /** Zeroes the active secret so the client can no longer sign with it. */
  clear(): void {
    this.ownedSecret?.fill(0);
    this.ownedSecret = null;
  }

  private activate(candidate: SignerCandidate): void {
    const nextSecret = ownedSecretOf(candidate);
    if (this.ownedSecret && this.ownedSecret !== nextSecret) {
      this.ownedSecret.fill(0);
    }
    this.ownedSecret = nextSecret;
    if (candidate.kind === 'local') {
      this.client.setSigner({ getSecretKey: () => this.ownedSecret });
      return;
    }
    this.client.setSigner({ getSecretKey: () => null, signEvent: candidate.signEvent });
  }
}
