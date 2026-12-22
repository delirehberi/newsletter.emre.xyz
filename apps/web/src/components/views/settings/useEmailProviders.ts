import { useEffect, useState } from 'react';
import { useAuth } from '../../../context/AuthContext';
import type { ProviderItem } from '../../../lib/api';
import type { AlertTone } from '../../ui/Alert';
import { resolveDeleteProviderError } from './emailProviderOptions';

export interface SettingsStatus {
  tone: AlertTone;
  text: string;
}

const LOAD_PROVIDERS_FALLBACK_MESSAGE = 'Failed to load providers';
const VERIFY_FALLBACK_MESSAGE = 'Verification failed. Please check API credentials.';
const VERIFY_SUCCESS_FALLBACK_MESSAGE = 'Provider credentials verified successfully against API driver.';
const DELETE_SUCCESS_MESSAGE = 'Email provider integration removed.';

/**
 * Loads the creator's email providers and runs verify / delete against them.
 * Outcomes are reported through `onStatus` so the caller owns the alert.
 */
export function useEmailProviders(onStatus: (status: SettingsStatus | null) => void) {
  const { client } = useAuth();

  const [providers, setProviders] = useState<ProviderItem[]>([]);
  const [providersLoadError, setProvidersLoadError] = useState<string | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const reloadProviders = async () => {
    try {
      const res = await client.listProviders();
      if (!res.success || !res.data) {
        throw new Error(res.error || LOAD_PROVIDERS_FALLBACK_MESSAGE);
      }
      setProvidersLoadError(null);
      setProviders(res.data);
    } catch (err) {
      setProvidersLoadError((err as Error).message);
    }
  };

  useEffect(() => {
    reloadProviders();
  }, []);

  const verifyProvider = async (id: string) => {
    setVerifyingId(id);
    onStatus(null);
    try {
      const res = await client.verifyProvider(id);
      if (!res.success || !res.data?.verified) {
        throw new Error(res.error || res.data?.message || VERIFY_FALLBACK_MESSAGE);
      }
      onStatus({ tone: 'success', text: res.data.message || VERIFY_SUCCESS_FALLBACK_MESSAGE });
      reloadProviders();
    } catch (err) {
      onStatus({ tone: 'error', text: (err as Error).message });
    } finally {
      setVerifyingId(null);
    }
  };

  const deleteProvider = async (id: string) => {
    setDeletingId(id);
    onStatus(null);
    try {
      const res = await client.deleteProvider(id);
      if (!res.success) {
        throw new Error(resolveDeleteProviderError(res));
      }
      onStatus({ tone: 'success', text: DELETE_SUCCESS_MESSAGE });
      reloadProviders();
    } catch (err) {
      onStatus({ tone: 'error', text: (err as Error).message });
    } finally {
      setDeletingId(null);
    }
  };

  return {
    providers,
    providersLoadError,
    reloadProviders,
    verifyProvider,
    deleteProvider,
    verifyingId,
    deletingId,
  };
}
