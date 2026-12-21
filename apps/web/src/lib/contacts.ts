import Papa from 'papaparse';

const FALLBACK_TIMEZONE = 'UTC';
const CSV_DELIMITER = ',';
const CSV_HEADER_MARKER = 'email';

// Use the same browser timezone for the add form and CSV rows without a timezone.
export const BROWSER_TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || FALLBACK_TIMEZONE;

export function getContactTimezones(supportedValuesOf: typeof Intl.supportedValuesOf | undefined): string[] {
  const supported = supportedValuesOf ? supportedValuesOf('timeZone') : [];
  return Array.from(new Set([FALLBACK_TIMEZONE, BROWSER_TIMEZONE, ...supported]));
}

export interface ContactCsvRow {
  email: string;
  firstName?: string;
  timezone: string;
}

export function parseContactsCsv(text: string, defaultTimezone: string): ContactCsvRow[] {
  const parsed = Papa.parse<string[]>(text, {
    delimiter: CSV_DELIMITER,
    skipEmptyLines: true,
  });
  const firstError = parsed.errors[0];
  if (firstError) {
    throw new Error(`Invalid CSV at row ${(firstError.row ?? 0) + 1}: ${firstError.message}`);
  }

  const rows: ContactCsvRow[] = [];
  parsed.data.forEach((columns, index) => {
    const email = columns[0]?.trim() || '';
    if (index === 0 && email.toLowerCase() === CSV_HEADER_MARKER) return;
    if (!email.includes('@')) return;
    rows.push({
      email,
      firstName: columns[1]?.trim() || undefined,
      timezone: columns[2]?.trim() || defaultTimezone,
    });
  });
  return rows;
}
