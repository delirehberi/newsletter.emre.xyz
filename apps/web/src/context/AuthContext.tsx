import { createContext, useContext, useState, useEffect, useCallback, useMemo, type ReactNode } from 'react';
import {
  NostrNewsletterClient,
  type UserProfile,
  type NostrEventTemplate,
} from '../lib/api';
import {
  pubkeyToNpub,
  nsecToSecretKey,
  secretKeyToNsec,
  generateSecretKey,
  getPublicKey,
  parseProfileEvent,
  connectBunker,
  createBunkerRemoteSigner,
  parseBunkerURI,
  type SignedNostrEvent,
} from '@nostr-newsletter/core';
import {
  persistNip07Session,
  persistSecretKey,
  persistBunkerSession,
  restoreSession as restoreVaultSession,
  clearSession,
  type RestoredSession,
} from '../lib/session-vault';
import { SessionSigner, type SessionData, type SignerCandidate } from '../lib/session-signer';
import { fetchLatestProfileEvent } from '../lib/profile-event';

export type AuthMethod = 'nip07' | 'nsec' | 'generated' | 'bunker';

const PROFILE_FETCH_TIMEOUT_MS = 5000;
const RESTORE_FAILED_MESSAGE = 'Could not restore your session right now. Reload the page to try again.';

interface Nip07BrowserSigner {
  getPublicKey: () => Promise<string>;
  signEvent: (template: NostrEventTemplate) => Promise<SignedNostrEvent>;
}

function getBrowserNostrSigner(): Nip07BrowserSigner | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as Window & { nostr?: Nip07BrowserSigner };
  if (win.nostr && typeof win.nostr.signEvent === 'function' && typeof win.nostr.getPublicKey === 'function') {
    return win.nostr;
  }
  return null;
}

function needsProfileSync(profile: UserProfile | null): boolean {
  return !profile || (!profile.displayName && !profile.name && !profile.nip05);
}

/** Signer for a stored session, or null when its NIP-07 extension is no longer available. */
function candidateFromRestored(
  restored: RestoredSession,
  onAuthUrl: (url: string) => void
): SignerCandidate | null {
  if (restored.method === 'nip07') {
    const nostr = getBrowserNostrSigner();
    return nostr ? { kind: 'remote', signEvent: (template) => nostr.signEvent(template) } : null;
  }
  if (restored.method === 'bunker') {
    const parsed = parseBunkerURI(restored.bunkerUri);
    const signer = createBunkerRemoteSigner({
      bunkerPubkey: parsed.bunkerPubkey,
      relays: parsed.relays,
      clientSecretKey: restored.clientSecretKey,
      userPubkey: restored.pubkey,
    }, { onAuthUrl });
    return {
      kind: 'remote',
      signEvent: (template) => signer.signEvent(template),
      ownedSecret: restored.clientSecretKey,
    };
  }
  return { kind: 'local', secretKey: restored.secretKey };
}

export interface UserSession {
  id: string;
  pubkey: string;
}

export interface AuthContextType {
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
  user: UserSession | null;
  pubkey: string | null;
  npub: string | null;
  profile: UserProfile | null;
  balanceCredits: number;
  authMethod: AuthMethod | null;
  client: NostrNewsletterClient;
  loginWithExtension: () => Promise<boolean>;
  loginWithNsec: (nsecOrHex: string) => Promise<boolean>;
  registerWithGeneratedKey: () => Promise<{ nsec: string; npub: string }>;
  loginWithBunker: (bunkerUri: string) => Promise<boolean>;
  /** Validated https: approval URL the bunker asked the user to open (NIP-46 auth_url). */
  bunkerAuthUrl: string | null;
  refreshBalance: () => Promise<number>;
  refreshProfile: () => Promise<void>;
  logout: () => void;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserSession | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [balanceCredits, setBalanceCredits] = useState<number>(0);
  const [authMethod, setAuthMethod] = useState<AuthMethod | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [bunkerAuthUrl, setBunkerAuthUrl] = useState<string | null>(null);

  // Persistent client instance
  const client = useMemo(() => {
    return new NostrNewsletterClient({
      signEvent: async (template: NostrEventTemplate) => {
        const nostr = getBrowserNostrSigner();
        if (nostr) {
          return await nostr.signEvent(template);
        }
        throw new Error('NIP-07 Nostr extension signer not available in browser window');
      },
    });
  }, []);

  // Owns the in-memory secret key; swaps the client's signer only after the server accepts a login.
  const sessionSigner = useMemo(() => new SessionSigner(client), [client]);

  const pubkey = user?.pubkey ?? null;
  const npub = useMemo(() => {
    if (!pubkey) return null;
    try {
      return pubkeyToNpub(pubkey);
    } catch {
      return pubkey;
    }
  }, [pubkey]);

  const clearError = useCallback(() => setError(null), []);

  const logout = useCallback(() => {
    sessionSigner.clear();
    setUser(null);
    setProfile(null);
    setBalanceCredits(0);
    setAuthMethod(null);
    setError(null);
    setBunkerAuthUrl(null);
    if (typeof window !== 'undefined') {
      void clearSession();
    }
  }, [sessionSigner]);

  const refreshBalance = useCallback(async (): Promise<number> => {
    try {
      const res = await client.getBalance();
      if (res.success && res.data) {
        const bal = res.data.balanceCredits;
        setBalanceCredits(bal);
        return bal;
      }
    } catch (err) {
      console.warn('Failed to refresh credit balance:', err);
    }
    return balanceCredits;
  }, [client, balanceCredits]);

  const syncProfileInBackground = useCallback(async (pubkeyHex: string) => {
    try {
      const syncRes = await client.syncProfile();
      if (syncRes.success && syncRes.data) {
        setProfile(syncRes.data);
        return;
      }
    } catch (err) {
      console.warn('Server profile sync failed, falling back to browser relays:', err);
    }

    try {
      const kind0 = await fetchLatestProfileEvent(pubkeyHex, PROFILE_FETCH_TIMEOUT_MS);
      if (!kind0) return;
      const parsed = parseProfileEvent(kind0);
      setProfile({
        id: 'client-synced',
        userId: 'me',
        pubkey: pubkeyHex,
        name: parsed.name || null,
        displayName: parsed.displayName || null,
        about: parsed.about || null,
        picture: parsed.picture || null,
        banner: parsed.banner || null,
        nip05: parsed.nip05 || null,
        lud16: parsed.lud16 || null,
        relays: null,
        syncedAt: Math.floor(Date.now() / 1000),
      });
      // Also persist to backend
      await client.syncProfile(kind0).catch((err: unknown) => console.warn('Failed to persist relay profile:', err));
    } catch (err) {
      console.warn('Browser Kind 0 fetch failed:', err);
    }
  }, [client]);

  const applySession = useCallback((data: SessionData, method: AuthMethod, syncProfile = true) => {
    setUser(data.user);
    setProfile(data.profile);
    setBalanceCredits(data.balanceCredits);
    setAuthMethod(method);
    if (syncProfile && needsProfileSync(data.profile)) {
      void syncProfileInBackground(data.user.pubkey);
    }
  }, [syncProfileInBackground]);

  const refreshProfile = useCallback(async () => {
    try {
      const res = await client.getMe();
      if (res.success && res.data) {
        setProfile(res.data.profile);
        setBalanceCredits(res.data.balanceCredits);
        setUser(res.data.user);
        if (needsProfileSync(res.data.profile)) {
          void syncProfileInBackground(res.data.user.pubkey);
        }
      }
    } catch (err) {
      console.warn('Failed to refresh user profile:', err);
    }
  }, [client, syncProfileInBackground]);

  // Login via NIP-07 extension
  const loginWithExtension = useCallback(async (): Promise<boolean> => {
    setIsLoading(true);
    setError(null);
    try {
      const nostr = getBrowserNostrSigner();
      if (!nostr) {
        throw new Error('No Nostr extension (Alby, nos2x, Amber) detected. Please install an extension or use an nsec key.');
      }

      const extPubkey = await nostr.getPublicKey();
      if (!extPubkey || typeof extPubkey !== 'string') {
        throw new Error('Failed to retrieve public key from Nostr extension.');
      }

      const data = await sessionSigner.login(
        { kind: 'remote', signEvent: (template) => nostr.signEvent(template) },
        { expectedPubkey: extPubkey, fallbackError: 'Failed to authenticate with Nostr extension.' }
      );
      applySession(data, 'nip07');
      persistNip07Session(data.user.pubkey);
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [sessionSigner, applySession]);

  // Login via nsec: the key becomes active only once the server accepts it.
  const loginWithNsec = useCallback(
    async (nsecOrHex: string): Promise<boolean> => {
      setIsLoading(true);
      setError(null);
      try {
        const secretKey = nsecToSecretKey(nsecOrHex);
        const data = await sessionSigner.login(
          { kind: 'local', secretKey },
          { expectedPubkey: getPublicKey(secretKey), fallbackError: 'Failed to authenticate with secret key.' }
        );
        applySession(data, 'nsec');
        await persistSecretKey('nsec', secretKey);
        return true;
      } catch (err) {
        setError((err as Error).message);
        return false;
      } finally {
        setIsLoading(false);
      }
    },
    [sessionSigner, applySession]
  );

  // Register with generated keypair
  const registerWithGeneratedKey = useCallback(async (): Promise<{ nsec: string; npub: string }> => {
    setIsLoading(true);
    setError(null);
    try {
      const secretKey = generateSecretKey();
      const derivedPubkey = getPublicKey(secretKey);
      const nsec = secretKeyToNsec(secretKey);
      const generatedNpub = pubkeyToNpub(derivedPubkey);

      const data = await sessionSigner.login(
        { kind: 'local', secretKey },
        { expectedPubkey: derivedPubkey, fallbackError: 'Failed to auto-register new account.' }
      );
      // A freshly generated key has no relay profile to sync.
      applySession(data, 'generated', false);
      await persistSecretKey('generated', secretKey);

      return { nsec, npub: generatedNpub };
    } catch (err) {
      setError((err as Error).message);
      throw err;
    } finally {
      setIsLoading(false);
    }
  }, [sessionSigner, applySession]);

  // Login via NIP-46 Bunker
  const loginWithBunker = useCallback(
    async (bunkerUri: string): Promise<boolean> => {
      setIsLoading(true);
      setError(null);
      setBunkerAuthUrl(null);
      const clientEphemeral = generateSecretKey();
      try {
        const connected = await connectBunker(bunkerUri.trim(), clientEphemeral, {
          onAuthUrl: setBunkerAuthUrl,
        }).catch((err: unknown) => {
          clientEphemeral.fill(0);
          throw err;
        });

        // SessionSigner zeroes clientEphemeral itself if the login is rejected.
        const data = await sessionSigner.login(
          {
            kind: 'remote',
            signEvent: (template) => connected.signEvent(template),
            ownedSecret: clientEphemeral,
          },
          { expectedPubkey: connected.userPubkey, fallbackError: 'Failed to authenticate via Bunker.' }
        );
        applySession(data, 'bunker');

        await persistBunkerSession({
          pubkey: connected.userPubkey,
          bunkerUri: connected.resumableBunkerUri,
          clientSecretKey: clientEphemeral,
        });
        return true;
      } catch (err) {
        setError((err as Error).message);
        return false;
      } finally {
        setBunkerAuthUrl(null);
        setIsLoading(false);
      }
    },
    [sessionSigner, applySession]
  );

  // Restore session from encrypted session vault on mount
  useEffect(() => {
    let cancelled = false;
    const restoreSession = async () => {
      try {
        const restored = await restoreVaultSession();
        if (!restored) return;

        const candidate = candidateFromRestored(restored, setBunkerAuthUrl);
        if (!candidate) {
          await clearSession();
          return;
        }

        const outcome = await sessionSigner.restore(candidate, restored.pubkey);
        if (cancelled) return;
        if (outcome.status === 'authenticated') {
          applySession(outcome.data, restored.method);
          return;
        }
        // Only an explicit, repeated rejection ends the session; transient failures keep the
        // encrypted record so the next reload can restore it.
        if (outcome.status === 'unauthorized') {
          await clearSession();
          return;
        }
        console.warn('Session restore deferred, server unavailable:', outcome.error);
        setError(RESTORE_FAILED_MESSAGE);
      } catch (err) {
        console.warn('Session restoration failed:', err);
        if (!cancelled) setError(RESTORE_FAILED_MESSAGE);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void restoreSession();
    return () => {
      cancelled = true;
    };
  }, [sessionSigner, applySession]);

  const value = useMemo(
    () => ({
      isAuthenticated: !!user,
      isLoading,
      error,
      user,
      pubkey,
      npub,
      profile,
      balanceCredits,
      authMethod,
      client,
      loginWithExtension,
      loginWithNsec,
      registerWithGeneratedKey,
      loginWithBunker,
      bunkerAuthUrl,
      refreshBalance,
      refreshProfile,
      logout,
      clearError,
    }),
    [
      user,
      isLoading,
      error,
      bunkerAuthUrl,
      pubkey,
      npub,
      profile,
      balanceCredits,
      authMethod,
      client,
      loginWithExtension,
      loginWithNsec,
      registerWithGeneratedKey,
      loginWithBunker,
      refreshBalance,
      refreshProfile,
      logout,
      clearError,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
