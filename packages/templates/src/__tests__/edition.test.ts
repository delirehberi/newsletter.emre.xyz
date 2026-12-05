import { describe, it, expect } from 'vitest';
import { formatEditionCode } from '../compiler/edition';

describe('Edition Code Formatter (WW/MM/YY)', () => {
  it('formats second week of January 2025 as 02/01/25', () => {
    // January 10, 2025 is day 10 -> week 2
    const date = new Date(2025, 0, 10);
    expect(formatEditionCode(date)).toBe('02/01/25');
  });

  it('formats first week of September 2026 as 01/09/26', () => {
    // September 3, 2026 is day 3 -> week 1
    const date = new Date(2026, 8, 3);
    expect(formatEditionCode(date)).toBe('01/09/26');
  });

  it('formats fourth week of March 2025 as 04/03/25', () => {
    // March 25, 2025 is day 25 -> week 4
    const date = new Date(2025, 2, 25);
    expect(formatEditionCode(date)).toBe('04/03/25');
  });

  it('formats fifth week of October 2026 as 05/10/26', () => {
    // October 30, 2026 is day 30 -> week 5
    const date = new Date(2026, 9, 30);
    expect(formatEditionCode(date)).toBe('05/10/26');
  });

  it('preserves pre-formatted edition code string if already containing slashes', () => {
    expect(formatEditionCode(null, '02/01/25')).toBe('02/01/25');
    expect(formatEditionCode(undefined, '03/04/26')).toBe('03/04/26');
  });

  it('calculates from dateFormatted string when valid', () => {
    expect(formatEditionCode('January 12, 2025')).toBe('02/01/25');
  });
});
