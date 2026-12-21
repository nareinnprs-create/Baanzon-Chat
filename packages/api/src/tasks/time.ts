export function isValidTaskTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function getLocalParts(date: Date, timeZone: string): LocalParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes): number => {
    const value = parts.find((part) => part.type === type)?.value ?? '0';
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  };
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

export function getLocalDateKey(date: Date, timeZone: string): string {
  const parts = getLocalParts(date, timeZone);
  const month = String(parts.month).padStart(2, '0');
  const day = String(parts.day).padStart(2, '0');
  return `${parts.year}-${month}-${day}`;
}

export function getLocalMinutesOfDay(date: Date, timeZone: string): number {
  const parts = getLocalParts(date, timeZone);
  return parts.hour * 60 + parts.minute;
}

export function parseTimeOfDayMinutes(value: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) {
    return 8 * 60;
  }
  return Number.parseInt(match[1], 10) * 60 + Number.parseInt(match[2], 10);
}

function getOffsetMs(date: Date, timeZone: string): number {
  const parts = getLocalParts(date, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  const truncated = Math.floor(date.getTime() / 1000) * 1000;
  return asUtc - truncated;
}

/** Converts a wall-clock local time in `timeZone` to the corresponding UTC instant. */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0);
  const offset1 = getOffsetMs(new Date(utcGuess), timeZone);
  let timestamp = utcGuess - offset1;
  const offset2 = getOffsetMs(new Date(timestamp), timeZone);
  if (offset2 !== offset1) {
    timestamp = utcGuess - offset2;
  }
  return new Date(timestamp);
}

export interface LocalDateParts {
  year: number;
  month: number;
  day: number;
}

export function getLocalDateParts(date: Date, timeZone: string): LocalDateParts {
  const parts = getLocalParts(date, timeZone);
  return { year: parts.year, month: parts.month, day: parts.day };
}

export function addLocalDays(parts: LocalDateParts, days: number): LocalDateParts {
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

export function localDateDayNumber(parts: LocalDateParts): number {
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / 86_400_000);
}

export function dayNumberToLocalDate(dayNumber: number): LocalDateParts {
  const date = new Date(dayNumber * 86_400_000);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

export function localWeekday(parts: LocalDateParts): number {
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
}

export function getLocalDayBounds(
  date: Date,
  timeZone: string,
): { start: Date; end: Date; dateKey: string } {
  const parts = getLocalDateParts(date, timeZone);
  const next = addLocalDays(parts, 1);
  return {
    start: zonedTimeToUtc(parts.year, parts.month, parts.day, 0, 0, timeZone),
    end: zonedTimeToUtc(next.year, next.month, next.day, 0, 0, timeZone),
    dateKey: getLocalDateKey(date, timeZone),
  };
}
