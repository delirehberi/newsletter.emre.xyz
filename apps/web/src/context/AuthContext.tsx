import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, type ReactNode } from 'react';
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
  fetchAuthorEventsInBrowser,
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
} from '../lib/session-vault';

export type AuthMethod = 'nip07' | 'nsec' | 'generated' | 'bunker';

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

  // Secret key held in memory
  const secretKeyRef = useRef<Uint8Array | null>(null);


  // Persistent client instance
  const client = useMemo(() => {
    return new NostrNewsletterClient({
      getSecretKey: () => secretKeyRef.current,
      signEvent: async (template: NostrEventTemplate) => {
        const nostr = getBrowserNostrSigner();
        if (nostr) {
          return await nostr.signEvent(template);
        }
        throw new Error('NIP-07 Nostr extension signer not available in browser window');
      },
    });
  }, []);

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
    if (secretKeyRef.current) {
      secretKeyRef.current.fill(0);
      secretKeyRef.current = null;
    }
    setUser(null);
    setProfile(null);
    setBalanceCredits(0);
    setAuthMethod(null);
    setError(null);
    setBunkerAuthUrl(null);
    if (typeof window !== 'undefined') {
      void clearSession();
    }
  }, []);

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

  const syncProfileInBackground = useCallback(async (pubkeyHex?: string) => {
    try {
      const syncRes = await client.syncProfile();
      if (syncRes.success && syncRes.data) {
        setProfile(syncRes.data);
        return;
      }
    } catch {
      // Backend sync on server failed or relays returned no events, try browser fetch
    }

    if (pubkeyHex) {
      try {
        const fetchRes = await fetchAuthorEventsInBrowser(pubkeyHex, { timeoutMs: 5000 });
        const kind0 = fetchRes.events.find((e) => e.kind === 0);
        if (kind0) {
          const parsed = parseProfileEvent(kind0);
          const localProfile: UserProfile = {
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
          };
          setProfile(localProfile);
          // Also persist to backend
          await client.syncProfile(kind0).catch(() => {});
        }
      } catch (err) {
        console.warn('Browser Kind 0 fetch failed:', err);
      }
    }
  }, [client]);

  const refreshProfile = useCallback(async () => {
    try {
      const res = await client.getMe();
      if (res.success && res.data) {
        setProfile(res.data.profile);
        setBalanceCredits(res.data.balanceCredits);
        setUser(res.data.user);
        if (!res.data.profile || (!res.data.profile.displayName && !res.data.profile.name && !res.data.profile.nip05)) {
          syncProfileInBackground(res.data.user.pubkey);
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

      if (secretKeyRef.current) {
        secretKeyRef.current.fill(0);
        secretKeyRef.current = null;
      }
      client.setSigner({
        getSecretKey: () => null,
        signEvent: async (template: NostrEventTemplate) => {
          return await nostr.signEvent(template);
        },
      });

      const res = await client.login();
      if (!res.success || !res.data) {
        throw new Error(res.error || 'Failed to authenticate with Nostr extension.');
      }

      setUser(res.data.user);
      setProfile(res.data.profile);
      setBalanceCredits(res.data.balanceCredits);
      setAuthMethod('nip07');

      persistNip07Session(res.data.user.pubkey);

      if (!res.data.profile || (!res.data.profile.displayName && !res.data.profile.name && !res.data.profile.nip05)) {
        syncProfileInBackground(res.data.user.pubkey);
      }

      return true;
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      return false;
    } finally {
      setIsLoading(false);
    }
  }, [client, syncProfileInBackground]);

  // Login via nsec
  const loginWithNsec = useCallback(
    async (nsecOrHex: string): Promise<boolean> => {
      setIsLoading(true);
      setError(null);
      try {
        const secretKey = nsecToSecretKey(nsecOrHex);

        secretKeyRef.current = secretKey;
        client.setSigner({
          getSecretKey: () => secretKeyRef.current,
        });

        const res = await client.login();
        if (!res.success || !res.data) {
          throw new Error(res.error || 'Failed to authenticate with secret key.');
        }

        setUser(res.data.user);
        setProfile(res.data.profile);
        setBalanceCredits(res.data.balanceCredits);
        setAuthMethod('nsec');

        await persistSecretKey('nsec', secretKey);

        if (!res.data.profile || (!res.data.profile.displayName && !res.data.profile.name && !res.data.profile.nip05)) {
          syncProfileInBackground(res.data.user.pubkey);
        }

        return true;
      } catch (err) {
        const msg = (err as Error).message;
        setError(msg);
        return false;
      } finally {
        setIsLoading(false);
      }
    },
    [client, syncProfileInBackground]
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

      secretKeyRef.current = secretKey;
      client.setSigner({
        getSecretKey: () => secretKeyRef.current,
      });

      const res = await client.login();
      if (!res.success || !res.data) {
        throw new Error(res.error || 'Failed to auto-register new account.');
      }

      setUser(res.data.user);
      setProfile(res.data.profile);
      setBalanceCredits(res.data.balanceCredits);
      setAuthMethod('generated');

      await persistSecretKey('generated', secretKey);

      return { nsec, npub: generatedNpub };
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      throw err;
    } finally {
      setIsLoading(false);
    }
  }, [client]);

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
        });

        if (secretKeyRef.current) {
          secretKeyRef.current.fill(0);
        }
        secretKeyRef.current = clientEphemeral;
        client.setSigner({
          getSecretKey: () => null,
          signEvent: async (template: NostrEventTemplate) => {
            return await connected.signEvent(template);
          },
        });

        const res = await client.login();
        if (!res.success || !res.data) {
          throw new Error(res.error || 'Failed to authenticate via Bunker.');
        }

        if (res.data.user.pubkey.toLowerCase() !== connected.userPubkey.toLowerCase()) {
          throw new Error('Bunker signed login event with an unexpected public key.');
        }

        setUser(res.data.user);
        setProfile(res.data.profile);
        setBalanceCredits(res.data.balanceCredits);
        setAuthMethod('bunker');

        await persistBunkerSession({
          pubkey: connected.userPubkey,
          bunkerUri: connected.resumableBunkerUri,
          clientSecretKey: clientEphemeral,
        });

        if (!res.data.profile || (!res.data.profile.displayName && !res.data.profile.name && !res.data.profile.nip05)) {
          syncProfileInBackground(res.data.user.pubkey);
        }

        return true;
      } catch (err) {
        clientEphemeral.fill(0);
        if (secretKeyRef.current === clientEphemeral) {
          secretKeyRef.current = null;
        }
        setError((err as Error).message);
        return false;
      } finally {
        setBunkerAuthUrl(null);
        setIsLoading(false);
      }
    },
    [client, syncProfileInBackground]
  );

  // Restore session from encrypted session vault on mount
  useEffect(() => {
    const restoreSession = async () => {
      try {
        const restored = await restoreVaultSession();
        if (!restored) {
          setIsLoading(false);
          return;
        }

        if (restored.method === 'nip07') {
          const nostr = getBrowserNostrSigner();
          if (nostr) {
            client.setSigner({
              getSecretKey: () => null,
              signEvent: async (template: NostrEventTemplate) => {
                return await nostr.signEvent(template);
              },
            });
            const res = await client.getMe();
            if (res.success && res.data) {
              setUser(res.data.user);
              setProfile(res.data.profile);
              setBalanceCredits(res.data.balanceCredits);
              setAuthMethod('nip07');
              if (!res.data.profile || (!res.data.profile.displayName && !res.data.profile.name && !res.data.profile.nip05)) {
                syncProfileInBackground(res.data.user.pubkey);
              }
            } else {
              await clearSession();
            }
          } else {
            await clearSession();
          }
        } else if (restored.method === 'nsec' || restored.method === 'generated') {
          secretKeyRef.current = restored.secretKey;
          client.setSigner({ getSecretKey: () => secretKeyRef.current, signEvent: undefined });
          const res = await client.getMe();
          if (res.success && res.data) {
            setUser(res.data.user);
            setProfile(res.data.profile);
            setBalanceCredits(res.data.balanceCredits);
            setAuthMethod(restored.method);
            if (!res.data.profile || (!res.data.profile.displayName && !res.data.profile.name && !res.data.profile.nip05)) {
              syncProfileInBackground(res.data.user.pubkey);
            }
          } else {
            restored.secretKey.fill(0);
            secretKeyRef.current = null;
            await clearSession();
          }
        } else if (restored.method === 'bunker') {
          const parsed = parseBunkerURI(restored.bunkerUri);
          const signer = createBunkerRemoteSigner({
            bunkerPubkey: parsed.bunkerPubkey,
            relays: parsed.relays,
            clientSecretKey: restored.clientSecretKey,
            userPubkey: restored.pubkey,
          }, { onAuthUrl: setBunkerAuthUrl });
          secretKeyRef.current = restored.clientSecretKey;
          client.setSigner({
            getSecretKey: () => null,
            signEvent: async (template: NostrEventTemplate) => {
              return await signer.signEvent(template);
            },
          });
          const res = await client.getMe();
          if (res.success && res.data) {
            setUser(res.data.user);
            setProfile(res.data.profile);
            setBalanceCredits(res.data.balanceCredits);
            setAuthMethod('bunker');
            if (!res.data.profile || (!res.data.profile.displayName && !res.data.profile.name && !res.data.profile.nip05)) {
              syncProfileInBackground(res.data.user.pubkey);
            }
          } else {
            restored.clientSecretKey.fill(0);
            secretKeyRef.current = null;
            await clearSession();
          }
        }
      } catch (err) {
        console.warn('Session restoration failed:', err);
        await clearSession();
      } finally {
        setIsLoading(false);
      }
    };

    void restoreSession();
  }, [client, syncProfileInBackground]);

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
