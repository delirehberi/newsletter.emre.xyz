import { useState, type FormEvent } from 'react';
import { MAX_SUBSCRIPTION_TIER_DURATION_DAYS, MAX_SUBSCRIPTION_TIER_NAME_LENGTH, MAX_SUBSCRIPTION_TIER_PRICE_SATS } from '@nostr-newsletter/core';
import { useAuth } from '../context/AuthContext';
import { createSubscriptionTier, type SubscriptionTier } from '../lib/subscriptions-api';

const INPUT = 'min-w-0 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white';

export function PaidTierForm({ onCreated }: { onCreated: (tier: SubscriptionTier) => void }) {
  const { client } = useAuth();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = new FormData(form);
    setSaving(true);
    setError(null);
    try {
      const tier = await createSubscriptionTier(client, {
        name: String(input.get('name') ?? '').trim(),
        priceSats: Number(input.get('priceSats')),
        durationDays: Number(input.get('durationDays')),
      });
      onCreated(tier);
      form.reset();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create the paid tier');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={create} className="space-y-2">
      <fieldset disabled={saving} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]">
        <input className={INPUT} name="name" aria-label="Tier name" placeholder="Tier name" required maxLength={MAX_SUBSCRIPTION_TIER_NAME_LENGTH} />
        <input className={INPUT} name="priceSats" aria-label="Price in sats" placeholder="Price in sats" type="number" required min={1} max={MAX_SUBSCRIPTION_TIER_PRICE_SATS} />
        <input className={INPUT} name="durationDays" aria-label="Term in days" placeholder="Term in days" type="number" required min={1} max={MAX_SUBSCRIPTION_TIER_DURATION_DAYS} />
        <button className="rounded-lg bg-purple-600 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50" type="submit">
          {saving ? 'Creating…' : 'Create tier'}
        </button>
      </fieldset>
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
    </form>
  );
}
