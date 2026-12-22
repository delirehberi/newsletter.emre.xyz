import { Link } from '../../../context/RouterContext';
import { DASHBOARD_PATHS } from '../../../lib/router';

interface LinkedSettingsPanelProps {
  title: string;
  description: string;
  actionLabel: string;
  href: string;
}

/**
 * Settings tab that points to a dedicated page for its feature.
 */
function LinkedSettingsPanel({ title, description, actionLabel, href }: LinkedSettingsPanelProps) {
  return (
    <div className="rounded-2xl border border-line bg-surface/60 p-6 space-y-4">
      <div>
        <h3 className="font-bold text-white text-base">{title}</h3>
        <p className="text-xs text-fg-muted mt-1">{description}</p>
      </div>
      <div>
        <Link
          to={href}
          className="inline-flex rounded-xl bg-brand-strong px-4 py-2 text-xs font-semibold text-white hover:bg-brand transition-colors"
        >
          {actionLabel}
        </Link>
      </div>
    </div>
  );
}

export function WebhooksSettingsPanel() {
  return (
    <LinkedSettingsPanel
      title="Outgoing Webhooks"
      description="Send signed event notifications to your own endpoints. Manage endpoints and their event subscriptions on the Webhooks page."
      actionLabel="Open Webhooks"
      href={DASHBOARD_PATHS.webhooks}
    />
  );
}

export function WalletSettingsPanel() {
  return (
    <LinkedSettingsPanel
      title="Lightning Wallet & Billing"
      description="Connect a Nostr Wallet Connect (NWC) wallet and manage your Lightning credits on the Billing page."
      actionLabel="Open Billing"
      href={DASHBOARD_PATHS.billing}
    />
  );
}
