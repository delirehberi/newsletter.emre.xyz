import type { ApiResponse, UserEmailProvider } from '../../../lib/api';

export const PROVIDER_DRIVER_OPTIONS: ReadonlyArray<{
  value: UserEmailProvider;
  label: string;
}> = [
  { value: 'resend', label: 'Resend API (Recommended)' },
  { value: 'mailchimp', label: 'Mailchimp / Mandrill API' },
];

const PROVIDER_IN_USE_STATUS = 409;
const PROVIDER_IN_USE_MESSAGE =
  'This provider is used by a campaign that has not finished sending. Cancel the campaign first.';
const DELETE_PROVIDER_FALLBACK_MESSAGE = 'Failed to delete provider integration.';

export function resolveDeleteProviderError(res: Pick<ApiResponse, 'error' | 'httpStatus'>): string {
  if (res.error) return res.error;
  if (res.httpStatus === PROVIDER_IN_USE_STATUS) {
    return PROVIDER_IN_USE_MESSAGE;
  }
  return DELETE_PROVIDER_FALLBACK_MESSAGE;
}
