import { useId } from 'react';
import { useSubscriptionTiers } from './useSubscriptionTiers';

const REGULAR_AUDIENCE = 'regular';
const ALL_PAID_TIERS = 'all-paid';

export function CampaignPaidAudience({ value, onChange }: {
  value: string[] | undefined;
  onChange: (value: string[] | undefined) => void;
}) {
  const fieldId = useId();
  const { tiers, error, isLoading } = useSubscriptionTiers();
  const selected = value === undefined ? REGULAR_AUDIENCE : value[0] ?? ALL_PAID_TIERS;

  return (
    <div className="space-y-1">
      <label htmlFor={fieldId} className="block text-xs font-semibold text-fg-body">Audience</label>
      <select
        id={fieldId}
        className="w-full rounded-xl border border-line bg-app px-3 py-2 text-xs text-white focus:border-brand"
        value={selected}
        onChange={(event) => {
          const next = event.target.value;
          if (next === REGULAR_AUDIENCE) onChange(undefined);
          else onChange(next === ALL_PAID_TIERS ? [] : [next]);
        }}
      >
        <option value={REGULAR_AUDIENCE}>All eligible subscribers</option>
        <option value={ALL_PAID_TIERS}>All active paid subscribers</option>
        {value?.length && !tiers.some((tier) => tier.id === selected)
          ? <option value={selected}>Selected paid tier</option> : null}
        {tiers.map((tier) => <option key={tier.id} value={tier.id}>Paid tier · {tier.name}</option>)}
      </select>
      {isLoading && <p role="status" className="text-xs text-fg-muted">Loading paid tiers…</p>}
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
    </div>
  );
}
