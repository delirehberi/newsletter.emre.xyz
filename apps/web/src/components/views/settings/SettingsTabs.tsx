import { Link } from '../../../context/RouterContext';
import { SETTINGS_SECTIONS, type SettingsSection } from '../../../lib/router';

const SECTION_LABELS: Record<SettingsSection, string> = {
  email: 'Email delivery',
  ai: 'AI provider',
  webhooks: 'Webhooks',
  wallet: 'Wallet',
  account: 'Account',
};

const SETTINGS_BASE_PATH = '/settings';

interface SettingsTabsProps {
  activeSection: SettingsSection;
}

export function SettingsTabs({ activeSection }: SettingsTabsProps) {
  return (
    <nav aria-label="Settings sections" className="flex flex-wrap gap-1.5 border-b border-line pb-3">
      {SETTINGS_SECTIONS.map((section) => {
        const isActive = section === activeSection;
        return (
          <Link
            key={section}
            to={`${SETTINGS_BASE_PATH}/${section}`}
            aria-current={isActive ? 'page' : undefined}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              isActive
                ? 'bg-brand/15 text-white border border-brand/30'
                : 'text-fg-muted hover:bg-raised hover:text-white border border-transparent'
            }`}
          >
            {SECTION_LABELS[section]}
          </Link>
        );
      })}
    </nav>
  );
}
