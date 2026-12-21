const DATE_LOCALE = 'en-US';
const MILLISECONDS_PER_SECOND = 1000;
const DEFAULT_DATE_OPTIONS: Intl.DateTimeFormatOptions = {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
};

export const DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  ...DEFAULT_DATE_OPTIONS,
  hour: 'numeric',
  minute: '2-digit',
};

/**
 * Formats a Unix timestamp (seconds, as returned by the API) with a fixed locale so that
 * every view renders dates the same way regardless of the browser's language settings.
 */
export function formatDate(unixSeconds: number, options: Intl.DateTimeFormatOptions = DEFAULT_DATE_OPTIONS): string {
  return new Date(unixSeconds * MILLISECONDS_PER_SECOND).toLocaleDateString(DATE_LOCALE, options);
}
