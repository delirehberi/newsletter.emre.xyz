import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { listSubscriptionTiers, type SubscriptionTier } from '../lib/subscriptions-api';

export function useSubscriptionTiers(enabled = true) {
  const { client } = useAuth();
  const [tiers, setTiers] = useState<SubscriptionTier[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(enabled);

  useEffect(() => {
    if (!enabled) return;
    const pending = new AbortController();
    setIsLoading(true);
    setError(null);
    listSubscriptionTiers(client, pending.signal)
      .then((loaded) => { if (!pending.signal.aborted) setTiers(loaded); })
      .catch((reason: unknown) => {
        if (!pending.signal.aborted) setError(reason instanceof Error ? reason.message : 'Could not load paid tiers');
      })
      .finally(() => { if (!pending.signal.aborted) setIsLoading(false); });
    return () => pending.abort();
  }, [client, enabled]);

  return { tiers, setTiers, error, isLoading };
}
