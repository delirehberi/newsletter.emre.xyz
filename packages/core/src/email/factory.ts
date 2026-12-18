/**
 * Email Driver Factory & Registry
 */

import type { EmailProviderDriver } from './types';
import { CloudflareEmailDriver, type CloudflareEmailBinding } from './drivers/cloudflare';
import { ResendDriver } from './drivers/resend';
import { MailchimpDriver } from './drivers/mailchimp';

export interface DriverFactoryOptions {
  cloudflareEmailBinding?: CloudflareEmailBinding;
  fetchFn?: typeof fetch;
}

/**
 * Providers a creator may connect with their own credentials. `cloudflare_email` sends through the
 * platform's own `env.EMAIL` binding (only ever with the built-in sender, billed for delivery) and
 * `custom` has no driver, so neither may be stored as a creator's provider key.
 */
export const USER_EMAIL_PROVIDERS = ['resend', 'mailchimp'] as const;
export type UserEmailProvider = (typeof USER_EMAIL_PROVIDERS)[number];

export function isUserEmailProvider(provider: unknown): provider is UserEmailProvider {
  return USER_EMAIL_PROVIDERS.some((allowed) => allowed === provider);
}

/**
 * True when a creator's provider key may send mail: an allow-listed external provider whose
 * credentials and From address passed verification. Rows stored before the allow-list existed
 * (`cloudflare_email`, `custom`) are never sendable.
 */
export function isSendableProviderKey<K extends { provider: string; verified: boolean }>(
  key: K
): key is K & { provider: UserEmailProvider; verified: true } {
  return isUserEmailProvider(key.provider) && key.verified === true;
}

export function createEmailDriver(
  provider: 'cloudflare_email' | 'resend' | 'mailchimp' | 'custom',
  options?: DriverFactoryOptions
): EmailProviderDriver {
  switch (provider) {
    case 'cloudflare_email':
      return new CloudflareEmailDriver(options?.cloudflareEmailBinding);
    case 'resend':
      return new ResendDriver(options?.fetchFn);
    case 'mailchimp':
      return new MailchimpDriver(options?.fetchFn);
    default:
      throw new Error(`Unsupported email provider driver: ${provider}`);
  }
}
