import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  NostrNewsletterClient,
  USER_EMAIL_PROVIDERS,
  isSendableProviderKey,
  isUserEmailProvider,
  type ProviderItem,
  type UserEmailProvider,
} from '../lib/api';
import { SettingsView } from '../components/views/SettingsView';
import {
  PROVIDER_DRIVER_OPTIONS,
  resolveDeleteProviderError,
} from '../components/views/settings/emailProviderOptions';
import {
  EditProviderModal,
  getProviderTitle,
  willProviderUpdateResetVerification,
} from '../components/views/EditProviderModal';
import { CampaignsView } from '../components/views/CampaignsView';
import { selectCampaignSenderProvider } from '../lib/campaign-provider';
import {
  SubscriptionEmbedModal,
  getSubscribeProviderReadiness,
} from '../components/views/SubscriptionEmbedModal';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    client: new NostrNewsletterClient({ baseUrl: 'https://api.nostrnewsletter.com' }),
    user: { id: 'user_1', pubkey: 'a'.repeat(64) },
    pubkey: 'a'.repeat(64),
    npub: 'npub1testcreator',
    profile: {
      id: 'prof_1',
      userId: 'user_1',
      pubkey: 'a'.repeat(64),
      name: 'Alice',
      displayName: 'Alice Creator',
      about: null,
      picture: null,
      banner: null,
      nip05: 'alice@example.com',
      lud16: null,
      relays: null,
      syncedAt: null,
    },
    authMethod: 'nip07',
    balanceCredits: 500,
    refreshBalance: vi.fn(),
    logout: vi.fn(),
  }),
}));

function makeProvider(overrides: Partial<ProviderItem> = {}): ProviderItem {
  return {
    id: 'prov_1',
    provider: 'resend',
    fromEmail: 'news@creator.example',
    fromName: 'Creator Digest',
    replyTo: null,
    isDefault: true,
    verified: true,
    createdAt: 1700000000,
    updatedAt: 1700000000,
    ...overrides,
  };
}

describe('Provider types, forms, verification notices, and 400/409 errors (NOS-65)', () => {
  const secretKey = new Uint8Array(32).fill(5);

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('allows only resend and mailchimp in USER_EMAIL_PROVIDERS and web provider unions', () => {
    expect(USER_EMAIL_PROVIDERS).toEqual(['resend', 'mailchimp']);
    expect(PROVIDER_DRIVER_OPTIONS.map((o) => o.value)).toEqual(['resend', 'mailchimp']);

    expect(isUserEmailProvider('resend')).toBe(true);
    expect(isUserEmailProvider('mailchimp')).toBe(true);
    expect(isUserEmailProvider('cloudflare_email')).toBe(false);
    expect(isUserEmailProvider('custom')).toBe(false);

    expect(isSendableProviderKey({ provider: 'resend', verified: true })).toBe(true);
    expect(isSendableProviderKey({ provider: 'mailchimp', verified: false })).toBe(false);
    expect(isSendableProviderKey({ provider: 'cloudflare_email', verified: true })).toBe(false);
    expect(isSendableProviderKey({ provider: 'custom', verified: true })).toBe(false);

    // Compile-time guard: removed providers cannot be assigned to UserEmailProvider or ProviderItem
    // @ts-expect-error cloudflare_email was removed from UserEmailProvider
    const invalidCloudflare: UserEmailProvider = 'cloudflare_email';
    // @ts-expect-error custom was removed from UserEmailProvider
    const invalidCustom: UserEmailProvider = 'custom';
    expect([invalidCloudflare, invalidCustom]).toHaveLength(2);
  });

  it('renders SettingsView without cloudflare_email option or tip and explains verification + From changes', () => {
    const html = renderToStaticMarkup(<SettingsView />);

    expect(html).toContain('Resend API (Recommended)');
    expect(html).toContain('Mailchimp / Mandrill API');
    expect(html).not.toContain('cloudflare_email');
    expect(html).not.toContain('Cloudflare Email Sending (Worker Binding)');
    expect(html).not.toContain('Cloudflare Email Tip');

    // Shows creators that keys must be verified and changing From Email un-verifies them
    expect(html).toContain('Verification required before sending');
    expect(html).toContain('campaigns, test sends, and double opt-in subscribe confirmations');
    expect(html).toContain('From Email');
  });

  it('removes cloudflare_email special case from EditProviderModal and warns when From Email or API key changes', () => {
    expect(getProviderTitle('resend')).toBe('Resend API');
    expect(getProviderTitle('mailchimp')).toBe('Mailchimp / Mandrill API');
    expect(getProviderTitle('cloudflare_email')).not.toBe('Cloudflare Email Sending');

    const verifiedProvider = makeProvider({
      verified: true,
      fromEmail: 'news@creator.example',
    });

    // Unchanged From Email and empty API key preserves verification
    expect(willProviderUpdateResetVerification(verifiedProvider, 'NEWS@creator.example', '')).toBe(false);
    // Changing From Email resets verification
    expect(willProviderUpdateResetVerification(verifiedProvider, 'other@creator.example', '')).toBe(true);
    // Rotating API key resets verification
    expect(willProviderUpdateResetVerification(verifiedProvider, 'news@creator.example', 're_new')).toBe(true);
    // Already-unverified provider does not need a reset warning
    expect(
      willProviderUpdateResetVerification({ verified: false, fromEmail: 'news@creator.example' }, 'new@creator.example', '')
    ).toBe(false);

    const modalHtml = renderToStaticMarkup(
      <EditProviderModal
        provider={verifiedProvider}
        isOpen={true}
        onClose={() => {}}
        onSaved={() => {}}
      />
    );
    expect(modalHtml).toContain('Edit Resend API');
    expect(modalHtml).toContain('Changing the From Email address marks this key unverified');
  });

  it('selects sendable default provider keys and omits cloudflare_email from CampaignsView', () => {
    const unverifiedDefault = makeProvider({
      id: 'prov_unverified',
      provider: 'resend',
      isDefault: true,
      verified: false,
    });
    const verifiedSecondary = makeProvider({
      id: 'prov_verified',
      provider: 'mailchimp',
      isDefault: false,
      verified: true,
    });

    const verifiedDefault = makeProvider({ id: 'prov_default', provider: 'resend', isDefault: true, verified: true });
    expect(selectCampaignSenderProvider([unverifiedDefault, verifiedSecondary])?.id).toBe('prov_verified');
    expect(selectCampaignSenderProvider([verifiedSecondary, verifiedDefault])?.id).toBe('prov_default');
    expect(selectCampaignSenderProvider([unverifiedDefault])).toBeNull();
    expect(selectCampaignSenderProvider([])).toBeNull();

    const wizardHtml = renderToStaticMarkup(<CampaignsView initialNewsletterId="nl_1" />);
    expect(wizardHtml).not.toContain('cloudflare_email');
    expect(wizardHtml).not.toContain('Cloudflare Native Email');
  });

  it('reports double opt-in confirmation provider readiness in SubscriptionEmbedModal', () => {
    expect(getSubscribeProviderReadiness([]).blocked).toBe(false);

    const unverified = getSubscribeProviderReadiness([
      makeProvider({ verified: false }),
    ]);
    expect(unverified.blocked).toBe(true);
    expect(unverified.message).toMatch(/unverified/i);
    expect(unverified.message).toMatch(/From Email/i);

    const legacy = getSubscribeProviderReadiness([
      makeProvider({ provider: 'cloudflare_email' as any, verified: true }),
    ]);
    expect(legacy.blocked).toBe(true);
    expect(legacy.message).toMatch(/no longer supported/i);

    const verified = getSubscribeProviderReadiness([
      makeProvider({ provider: 'resend', verified: true, fromEmail: 'digest@creator.example' }),
    ]);
    expect(verified.blocked).toBe(false);
    expect(verified.message).toContain('digest@creator.example');

    const embedHtml = renderToStaticMarkup(
      <SubscriptionEmbedModal isOpen={true} onClose={() => {}} />
    );
    expect(embedHtml).toContain('Double opt-in confirmation emails');
  });

  it('surfaces 400 "not verified" errors on campaign estimate, campaign creation, and newsletter test-send', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: 'https://api.nostrnewsletter.com',
      getSecretKey: () => secretKey,
    });

    const unverifiedError =
      'Your email provider is not verified. Verify it (or reconnect it) before sending with it.';

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: vi.fn().mockResolvedValue({
        success: false,
        error: unverifiedError,
        timestamp: Date.now(),
      }),
    });

    const estimateRes = await client.estimateCampaign({
      newsletterId: 'nl_1',
      providerKeyId: 'prov_unverified',
      provider: 'resend',
      fromEmail: 'news@creator.example',
    });
    expect(estimateRes.success).toBe(false);
    expect(estimateRes.httpStatus).toBe(400);
    expect(estimateRes.error).toBe(unverifiedError);

    const createRes = await client.createCampaign({
      name: 'Issue #1',
      newsletterId: 'nl_1',
      providerKeyId: 'prov_unverified',
      provider: 'resend',
      fromEmail: 'news@creator.example',
      dispatchMode: 'immediate',
    });
    expect(createRes.success).toBe(false);
    expect(createRes.httpStatus).toBe(400);
    expect(createRes.error).toBe(unverifiedError);

    const testSendRes = await client.testSendNewsletter('nl_1', 'preview@creator.example');
    expect(testSendRes.success).toBe(false);
    expect(testSendRes.httpStatus).toBe(400);
    expect(testSendRes.error).toBe(unverifiedError);
  });

  it('surfaces 409 "used by an unfinished campaign" errors on provider DELETE', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: 'https://api.nostrnewsletter.com',
      getSecretKey: () => secretKey,
    });

    const conflictError =
      'This provider is used by a campaign that has not finished sending. Cancel the campaign first.';

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: vi.fn().mockResolvedValue({
        success: false,
        error: conflictError,
        timestamp: Date.now(),
      }),
    });

    const deleteRes = await client.deleteProvider('prov_active');
    expect(deleteRes.success).toBe(false);
    expect(deleteRes.httpStatus).toBe(409);
    expect(resolveDeleteProviderError(deleteRes)).toBe(conflictError);
    expect(resolveDeleteProviderError({ httpStatus: 409 })).toContain('has not finished sending');
  });
});
