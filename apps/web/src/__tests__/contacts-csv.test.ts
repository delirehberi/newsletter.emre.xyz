import { describe, it, expect } from 'vitest';
import { parseContactsCsv } from '../components/views/ContactsView';

const DEFAULT_TIMEZONE = 'Europe/Istanbul';

describe('parseContactsCsv', () => {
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
