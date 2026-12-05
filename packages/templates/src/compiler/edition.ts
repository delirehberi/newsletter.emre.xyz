/**
 * Newsletter Edition Number Formatting Utility
 *
 * Formats edition identifiers strictly in WeekNumber/MonthNumber/YearNumber (WW/MM/YY) format.
 * Example: 2nd week of January 2025 -> "02/01/25".
 * Replaces legacy volume/sequential numbers with temporal protocol timestamps.
 */

import { parseNewsletterDate } from './i18n';

export function formatEditionCode(
  dateInput?: Date | string | number | null,
  fallback?: string | number | null
): string {
  // If fallback is already formatted like "02/01/25" (contains slashes), use it directly
  if (typeof fallback === 'string' && fallback.includes('/')) {
    return fallback.trim();
  }

  const parsed = parseNewsletterDate(dateInput);
  const validDate = parsed ?? new Date();

  // Calculate week of month (1st-7th: 1, 8th-14th: 2, 15th-21st: 3, 22nd-28th: 4, 29th-31st: 5)
  const day = validDate.getDate();
  const weekOfMonth = Math.ceil(day / 7);
  const weekStr = String(weekOfMonth).padStart(2, '0');

  const monthStr = String(validDate.getMonth() + 1).padStart(2, '0');
  const yearStr = String(validDate.getFullYear()).slice(-2);

  return `${weekStr}/${monthStr}/${yearStr}`;
}
