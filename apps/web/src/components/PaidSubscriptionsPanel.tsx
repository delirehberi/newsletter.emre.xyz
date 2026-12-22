import { useState } from 'react';
import type { ContactItem } from '../lib/api';
import { PaidTierForm } from './PaidTierForm';
import { ZapReceiptForm } from './ZapReceiptForm';
import { useSubscriptionTiers } from './useSubscriptionTiers';

export function PaidSubscriptionsPanel({ contacts }: { contacts: ContactItem[] }) {
  const [open, setOpen] = useState(false);
  const [createdTier, setCreatedTier] = useState<string | null>(null);
  const { tiers, setTiers, error, isLoading } = useSubscriptionTiers(open);
  const linkedContacts = contacts.filter((contact) => contact.status === 'subscribed' && contact.nostrPubkey);

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)} className="rounded-2xl border border-line bg-surface/60 p-4">
      <summary className="cursor-pointer text-sm font-semibold text-white">Paid subscriptions</summary>
      <div className="mt-4 space-y-4">
        <PaidTierForm onCreated={(tier) => {
          setTiers((previous) => [...previous, tier].sort((first, second) => first.name.localeCompare(second.name)));
          setCreatedTier(tier.name);
        }} />
        {createdTier && <p role="status" className="text-xs text-success-300">Created tier {createdTier}.</p>}
        {isLoading && <p role="status" className="text-xs text-fg-muted">Loading paid tiers…</p>}
        {error && <p role="alert" className="text-xs text-error-300">{error}</p>}
        {tiers.length > 0 && linkedContacts.length === 0 && (
          <p className="text-xs text-fg-muted">Find a subscriber below and link their Nostr pubkey to record a zap payment.</p>
        )}
        {tiers.length > 0 && linkedContacts.length > 0 && <ZapReceiptForm contacts={linkedContacts} tiers={tiers} />}
      </div>
    </details>
  );
}
