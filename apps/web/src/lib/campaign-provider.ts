import { isSendableProviderKey, isUserEmailProvider, type ProviderItem } from './api';

export function selectInitialCampaignProviderKey(providers: ProviderItem[]): ProviderItem | null {
  return (
    providers.find((p) => p.isDefault && isSendableProviderKey(p)) ||
    providers.find((p) => isSendableProviderKey(p)) ||
    providers.find((p) => p.isDefault) ||
    providers[0] ||
    null
  );
}

export function formatCampaignProviderOptionLabel(p: ProviderItem): string {
  const name = p.provider.replace('_', ' ').toUpperCase();
  const email = p.fromEmail ? ` (${p.fromEmail})` : '';
  const def = p.isDefault ? ' • Default' : '';
  const verification = !isUserEmailProvider(p.provider)
    ? ' • Unsupported'
    : p.verified
      ? ' • Verified'
      : ' • Unverified';
  return `${name}${email}${def}${verification}`;
}
