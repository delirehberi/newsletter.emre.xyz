import { describe, it, expect } from 'vitest';
import { BROWSER_TIMEZONE, getContactTimezones, parseContactsCsv } from '../lib/contacts';

const DEFAULT_TIMEZONE = 'Europe/Istanbul';

describe('parseContactsCsv', () => {
  it('keeps a first address containing email when there is no header', () => {
    expect(parseContactsCsv('email@example.com,Jane,UTC', DEFAULT_TIMEZONE)).toEqual([
      { email: 'email@example.com', firstName: 'Jane', timezone: 'UTC' },
    ]);
  });

  it('keeps quoted commas inside a field', () => {
    const rows = parseContactsCsv(
      'jane@example.com,"Doe, Jane",Europe/Paris\n',
      DEFAULT_TIMEZONE,
    );

    expect(rows).toEqual([
      { email: 'jane@example.com', firstName: 'Doe, Jane', timezone: 'Europe/Paris' },
    ]);
  });

  it('parses CRLF line endings without leaking a carriage return into the timezone', () => {
    const rows = parseContactsCsv(
      'email,firstName,timezone\r\njane@example.com,Jane,Asia/Tokyo\r\nbob@example.com,Bob,\r\n',
      DEFAULT_TIMEZONE,
    );

    expect(rows).toEqual([
      { email: 'jane@example.com', firstName: 'Jane', timezone: 'Asia/Tokyo' },
      { email: 'bob@example.com', firstName: 'Bob', timezone: DEFAULT_TIMEZONE },
    ]);
  });

  it('applies the given default timezone when a row has none', () => {
    const rows = parseContactsCsv('jane@example.com\n', DEFAULT_TIMEZONE);

    expect(rows).toEqual([{ email: 'jane@example.com', firstName: undefined, timezone: DEFAULT_TIMEZONE }]);
  });

  it('skips the header row and rows without an email address', () => {
    const rows = parseContactsCsv(
      'Email,First Name,Timezone\nnot-an-email,Nobody,UTC\n\njane@example.com,Jane,UTC\n',
      DEFAULT_TIMEZONE,
    );

    expect(rows.map((row) => row.email)).toEqual(['jane@example.com']);
  });

  it('throws a row-annotated error for malformed CSV instead of importing partial data', () => {
    expect(() =>
      parseContactsCsv('jane@example.com,"Doe, Jane,UTC\nbob@example.com,Bob,UTC\n', DEFAULT_TIMEZONE),
    ).toThrow(/Invalid CSV at row 1/);
  });
});

describe('getContactTimezones', () => {
  it('offers UTC and the form default when supportedValuesOf is unavailable', () => {
    expect(getContactTimezones(undefined)).toEqual([...new Set(['UTC', BROWSER_TIMEZONE])]);
  });

  it('includes supported zones alongside UTC and the form default without duplicates', () => {
    const zones = getContactTimezones(() => ['Europe/Paris', BROWSER_TIMEZONE]);
    expect(zones).toContain('Europe/Paris');
    expect(zones).toContain('UTC');
    expect(zones.filter((zone) => zone === BROWSER_TIMEZONE)).toHaveLength(1);
  });
});
