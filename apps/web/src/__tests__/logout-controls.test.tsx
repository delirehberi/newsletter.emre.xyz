import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppShell } from '../components/layout/AppShell';
import { SettingsView } from '../components/views/SettingsView';

const LOGOUT_LABEL = 'Log out';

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

describe('logout controls', () => {
  it('labels the sidebar logout control as "Log out"', () => {
    const html = renderToStaticMarkup(
      <AppShell activeTab="dashboard" onSelectTab={() => undefined} onTopUp={() => undefined}>
        <div />
      </AppShell>,
    );

    expect(html).toContain(LOGOUT_LABEL);
    expect(html).not.toContain('Disconnect</span>');
  });

  it('labels the settings logout control as "Log out"', () => {
    const html = renderToStaticMarkup(<SettingsView />);

    expect(html).toContain(`>${LOGOUT_LABEL}</button>`);
    expect(html).not.toContain('Clear Session');
  });
});
