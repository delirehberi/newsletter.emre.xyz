import { describe, it, expect } from 'vitest';
import { isValidTimezone, getTimezoneBucketInfo, isTimezoneInHourWindow, zonedLocalTimeToUtc } from '../src/timezone/buckets';

describe('Timezone Bucket & Dispatch Engine', () => {
  it('validates IANA timezones correctly', () => {
    expect(isValidTimezone('America/New_York')).toBe(true);
    expect(isValidTimezone('Europe/London')).toBe(true);
    expect(isValidTimezone('Asia/Tokyo')).toBe(true);
    expect(isValidTimezone('Europe/Istanbul')).toBe(true);
    expect(isValidTimezone('Invalid/Fake_Zone')).toBe(false);
    expect(isValidTimezone('')).toBe(false);
  });

  it('calculates timezone bucket info and offset', () => {
    const fixedUtcDate = new Date('2026-03-20T12:00:00Z'); // 12:00 UTC
    const tokyoInfo = getTimezoneBucketInfo('Asia/Tokyo', fixedUtcDate);

    // Tokyo is always UTC+9 (no DST) -> 12 + 9 = 21:00 (9:00 PM)
    expect(tokyoInfo.utcOffsetHours).toBe(9);
    expect(tokyoInfo.currentLocalHour).toBe(21);
    expect(tokyoInfo.formattedLocalTime).toBe('21:00');
  });

  it('checks if timezone is in specified hourly window', () => {
    const fixedDate = new Date('2026-01-15T00:00:00Z'); // Midnight UTC
    // Tokyo (UTC+9) will be 09:00 AM
    expect(isTimezoneInHourWindow('Asia/Tokyo', 9, fixedDate)).toBe(true);
    expect(isTimezoneInHourWindow('Asia/Tokyo', 8, fixedDate)).toBe(false);
  });
});

describe('zonedLocalTimeToUtc (DST-aware wall clock conversion)', () => {
  it('uses the offset on the target date, not the current offset', () => {
    // New York: EDT (UTC-4) until 2026-11-01, EST (UTC-5) afterwards
    expect(zonedLocalTimeToUtc('America/New_York', 2026, 10, 30, 8)).toBe(Date.UTC(2026, 9, 30, 12));
    expect(zonedLocalTimeToUtc('America/New_York', 2026, 11, 2, 8)).toBe(Date.UTC(2026, 10, 2, 13));
    // Spring forward on 2027-03-14
    expect(zonedLocalTimeToUtc('America/New_York', 2027, 3, 13, 8)).toBe(Date.UTC(2027, 2, 13, 13));
    expect(zonedLocalTimeToUtc('America/New_York', 2027, 3, 15, 8)).toBe(Date.UTC(2027, 2, 15, 12));
  });

  it('handles the transition day itself', () => {
    // 2026-11-01 08:00 local is after the 02:00 fall-back, so EST applies
    expect(zonedLocalTimeToUtc('America/New_York', 2026, 11, 1, 8)).toBe(Date.UTC(2026, 10, 1, 13));
    // 2027-03-14 02:30 does not exist locally; it moves forward to 03:30 EDT (07:30 UTC)
    expect(zonedLocalTimeToUtc('America/New_York', 2027, 3, 14, 2, 30)).toBe(Date.UTC(2027, 2, 14, 7, 30));
  });

  it('supports southern-hemisphere and fractional offsets, and falls back to UTC', () => {
    // Sydney is UTC+11 in January (AEDT) and UTC+10 in July (AEST)
    expect(zonedLocalTimeToUtc('Australia/Sydney', 2027, 1, 10, 8)).toBe(Date.UTC(2027, 0, 9, 21));
    expect(zonedLocalTimeToUtc('Australia/Sydney', 2027, 7, 10, 8)).toBe(Date.UTC(2027, 6, 9, 22));
    expect(zonedLocalTimeToUtc('Asia/Kolkata', 2027, 1, 10, 8)).toBe(Date.UTC(2027, 0, 10, 2, 30));
    expect(zonedLocalTimeToUtc('Not/AZone', 2027, 1, 10, 8)).toBe(Date.UTC(2027, 0, 10, 8));
  });
});
