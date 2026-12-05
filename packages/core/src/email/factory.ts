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
