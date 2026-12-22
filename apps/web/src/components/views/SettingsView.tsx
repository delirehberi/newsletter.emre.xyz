import type { ReactNode } from 'react';
import { DEFAULT_SETTINGS_SECTION, type SettingsSection } from '../../lib/router';
import { PageHeader } from '../ui/PageHeader';
import { AiProviderSettings } from './AiProviderSettings';
import { WebhooksView } from './WebhooksView';
import { AccountSettings } from './settings/AccountSettings';
import { EmailDeliverySettings } from './settings/EmailDeliverySettings';
import { SettingsTabs } from './settings/SettingsTabs';
import { WalletSettingsPanel } from './settings/WalletSettingsPanel';

const SECTION_PANELS: Record<SettingsSection, () => ReactNode> = {
  email: EmailDeliverySettings,
  ai: AiProviderSettings,
  webhooks: WebhooksView,
  wallet: WalletSettingsPanel,
  account: AccountSettings,
};

interface SettingsViewProps {
  section?: SettingsSection;
}

export function SettingsView({ section = DEFAULT_SETTINGS_SECTION }: SettingsViewProps) {
  const ActivePanel = SECTION_PANELS[section];

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="Settings"
        description="Manage email delivery, the AI provider, webhooks, your Lightning wallet and account security."
      />

      <SettingsTabs activeSection={section} />

      <ActivePanel />
    </div>
  );
}
