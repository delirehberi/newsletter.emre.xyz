/**
 * Timezone Bucket & Dispatch Window Engine
 * Calculates recipient local time windows and UTC offsets with DST awareness.
 */

export interface TimezoneBucketInfo {
  timezone: string;
  utcOffsetMinutes: number;
  utcOffsetHours: number;
  currentLocalHour: number;
  currentLocalMinute: number;
  formattedLocalTime: string;
}

/**
 * Validates if an IANA timezone string is recognized by Intl API.
 */
export function isValidTimezone(timezone: string): boolean {
  if (!timezone || typeof timezone !== 'string') return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Calculates current local time and UTC offset for a given IANA timezone.
 */
export function getTimezoneBucketInfo(timezone: string, referenceDate: Date = new Date()): TimezoneBucketInfo {
  const safeTimezone = isValidTimezone(timezone) ? timezone : 'UTC';

  // Format date parts in the target timezone
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTimezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const parts = formatter.formatToParts(referenceDate);
  const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '0';

  const year = parseInt(getPart('year'), 10);
  const month = parseInt(getPart('month'), 10) - 1;
  const day = parseInt(getPart('day'), 10);
  const hour = parseInt(getPart('hour'), 10);
  const minute = parseInt(getPart('minute'), 10);

  // Compute offset by comparing local target representation with UTC representation
  const targetLocalTime = new Date(Date.UTC(year, month, day, hour, minute)).getTime();
  const utcTime = new Date(
    Date.UTC(
      referenceDate.getUTCFullYear(),
      referenceDate.getUTCMonth(),
      referenceDate.getUTCDate(),
      referenceDate.getUTCHours(),
      referenceDate.getUTCMinutes()
    )
  ).getTime();

  const diffMinutes = Math.round((targetLocalTime - utcTime) / (1000 * 60));
  const diffHours = diffMinutes / 60;

  return {
    timezone: safeTimezone,
    utcOffsetMinutes: diffMinutes,
    utcOffsetHours: diffHours,
    currentLocalHour: hour,
    currentLocalMinute: minute,
    formattedLocalTime: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

/**
 * Checks if a recipient in `timezone` is currently within the desired local delivery hour.
 * e.g., targetHour = 8 means 08:00–08:59 local recipient time.
 */
export function isTimezoneInHourWindow(
  timezone: string,
  targetHour: number = 8,
  referenceDate: Date = new Date()
): boolean {
  const info = getTimezoneBucketInfo(timezone, referenceDate);
  return info.currentLocalHour === targetHour;
}

const MS_PER_MINUTE = 60_000;

function offsetMsAt(timezone: string, instantMs: number): number {
  return getTimezoneBucketInfo(timezone, new Date(instantMs)).utcOffsetMinutes * MS_PER_MINUTE;
}

/**
 * Converts a wall-clock time in `timezone` (month is 1-12) to a UTC epoch in milliseconds.
 *
 * The UTC offset is evaluated at the target instant, not at the current time, so a send scheduled
 * across a DST change still lands on the requested local hour. A second pass corrects the guess
 * when the first offset belongs to the other side of a transition. For a local time skipped by a
 * spring-forward gap, the later instant is returned (02:30 becomes 03:30 local).
 * Unknown timezones fall back to UTC, matching `getTimezoneBucketInfo`.
 */
export function zonedLocalTimeToUtc(
  timezone: string,
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number = 0
): number {
  const wallClockAsUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  const firstOffset = offsetMsAt(timezone, wallClockAsUtc);
  const firstGuess = wallClockAsUtc - firstOffset;
  const secondOffset = offsetMsAt(timezone, firstGuess);
  if (secondOffset === firstOffset) return firstGuess;

  const secondGuess = wallClockAsUtc - secondOffset;
  if (offsetMsAt(timezone, secondGuess) === secondOffset) return secondGuess;
  return Math.max(firstGuess, secondGuess);
}
