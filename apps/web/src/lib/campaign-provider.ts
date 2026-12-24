import { isSendableProviderKey, type ProviderItem, type UserEmailProvider } from './api';

export type SendableProviderItem = ProviderItem & { provider: UserEmailProvider; verified: true };

/**
 * The sender a campaign uses: the default verified Resend/Mailchimp key, otherwise any other
 * verified key. Unverified keys are never returned because the worker refuses to send with them.
 */
export function selectCampaignSenderProvider(providers: ProviderItem[]): SendableProviderItem | null {
  const sendable = providers.filter(isSendableProviderKey);
  return sendable.find((p) => p.isDefault) ?? sendable[0] ?? null;
}
