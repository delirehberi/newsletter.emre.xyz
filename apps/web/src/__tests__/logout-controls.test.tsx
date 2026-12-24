import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppShell } from '../components/layout/AppShell';
import { SettingsView } from '../components/views/SettingsView';

const LOGOUT_LABEL = 'Log out';
const LEGACY_AUTH_PREFIX = 'Auth:';
const SIDEBAR_LABELS = ['Dashboard', 'Studio', 'Newsletters', 'Audience', 'Campaigns', 'Billing', 'Settings'];
const RETIRED_SIDEBAR_LABELS = ['Newsletter Studio', 'Audience &amp; Subscribers', 'Lightning &amp; Billing'];

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    client: {},
    user: { id: 'user_1', pubkey: 'a'.repeat(64) },
    pubkey: 'a'.repeat(64),
    npub: 'npub1testcreator',
    profile: null,
    authMethod: 'nip07',
    balanceCredits: 0,
    logout: vi.fn(),
  }),
}));

function renderShell(): string {
  return renderToStaticMarkup(
    <AppShell activeTab="dashboard" onSelectTab={() => undefined} onTopUp={() => undefined}>
      <div />
    </AppShell>,
  );
}

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

describe('logout controls', () => {
  it('keeps exactly one logout control, in the header user menu', () => {
    const html = renderShell();

    expect(countOccurrences(html, LOGOUT_LABEL)).toBe(1);
  });

  it('does not render a logout control on the settings account tab', () => {
    const html = renderToStaticMarkup(<SettingsView section="account" />);

    expect(html).not.toContain(LOGOUT_LABEL);
    expect(html).toContain('npub1testcreator');
  });

  it('drops the sidebar footer auth text', () => {
    expect(renderShell()).not.toContain(LEGACY_AUTH_PREFIX);
  });
});

describe('sidebar navigation labels', () => {
  it('uses the umbrella target labels', () => {
    const html = renderShell();

    for (const label of SIDEBAR_LABELS) {
      expect(html).toContain(`<span>${label}</span>`);
    }
    for (const retiredLabel of RETIRED_SIDEBAR_LABELS) {
      expect(html).not.toContain(retiredLabel);
    }
  });
});
