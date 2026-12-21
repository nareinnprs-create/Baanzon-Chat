import {
  computeNextOccurrence,
  computeNextTaskOccurrence,
  parseRruleSubset,
  validateRecurrence,
} from './recurrence';
import { getLocalDateKey, getLocalDayBounds, zonedTimeToUtc } from './time';

describe('parseRruleSubset', () => {
  it('parses the supported RRULE subset', () => {
    expect(parseRruleSubset('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE,FR')).toEqual({
      frequency: 'weekly',
      interval: 2,
      daysOfWeek: [1, 3, 5],
      dayOfMonth: undefined,
    });
    expect(parseRruleSubset('FREQ=MONTHLY;BYMONTHDAY=15')).toEqual({
      frequency: 'monthly',
      interval: 1,
      daysOfWeek: undefined,
      dayOfMonth: 15,
    });
  });

  it('rejects unsupported or malformed rules', () => {
    expect(() => parseRruleSubset('FREQ=YEARLY')).toThrow(/FREQ/);
    expect(() => parseRruleSubset('FREQ=DAILY;UNTIL=20260101')).toThrow(/Unsupported/);
    expect(() => parseRruleSubset('FREQ=DAILY;INTERVAL=0')).toThrow(/INTERVAL/);
    expect(() => parseRruleSubset('FREQ=DAILY;BYDAY=MO')).toThrow(/BYDAY/);
  });
});

describe('validateRecurrence', () => {
  it('accepts structured and custom recurrences', () => {
    expect(validateRecurrence({ frequency: 'none' })).toBeNull();
    expect(validateRecurrence({ frequency: 'daily', interval: 2 })).toBeNull();
    expect(validateRecurrence({ frequency: 'weekly', daysOfWeek: [1, 3] })).toBeNull();
    expect(validateRecurrence({ frequency: 'custom', rrule: 'FREQ=DAILY' })).toBeNull();
  });

  it('returns validation errors', () => {
    expect(validateRecurrence({ frequency: 'custom' })).toMatch(/rrule/);
    expect(validateRecurrence({ frequency: 'weekly', daysOfWeek: [7] })).toMatch(/daysOfWeek/);
    expect(validateRecurrence({ frequency: 'monthly', dayOfMonth: 0 })).toMatch(/dayOfMonth/);
  });
});

describe('computeNextOccurrence', () => {
  it('advances daily recurrences in the task timezone across DST', () => {
    const anchor = zonedTimeToUtc(2026, 3, 7, 9, 0, 'America/New_York');
    const after = zonedTimeToUtc(2026, 3, 7, 9, 0, 'America/New_York');
    const next = computeNextOccurrence({ frequency: 'daily' }, 'America/New_York', anchor, after);
    expect(next).not.toBeNull();
    expect(getLocalDateKey(next as Date, 'America/New_York')).toBe('2026-03-08');
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(next as Date);
    expect(parts).toBe('09:00');
  });

  it('finds the next weekly weekday at the anchored wall time', () => {
    // 2026-12-21 is a Monday.
    const anchor = zonedTimeToUtc(2026, 12, 21, 10, 30, 'UTC');
    const next = computeNextOccurrence(
      { frequency: 'weekly', daysOfWeek: [1, 3, 5] },
      'UTC',
      anchor,
      anchor,
    );
    expect(next?.toISOString()).toBe('2026-12-23T10:30:00.000Z');
  });

  it('supports weekly intervals anchored to the starting week', () => {
    const anchor = zonedTimeToUtc(2026, 12, 21, 8, 0, 'UTC');
    const first = computeNextOccurrence(
      { frequency: 'weekly', interval: 2, daysOfWeek: [1] },
      'UTC',
      anchor,
      anchor,
    );
    expect(first?.toISOString()).toBe('2027-01-04T08:00:00.000Z');
  });

  it('clamps monthly day-of-month to the target month length', () => {
    const anchor = zonedTimeToUtc(2026, 1, 31, 9, 0, 'UTC');
    const next = computeNextOccurrence({ frequency: 'monthly' }, 'UTC', anchor, anchor);
    expect(next?.toISOString()).toBe('2026-02-28T09:00:00.000Z');
  });

  it('handles custom RRULE recurrences', () => {
    const anchor = zonedTimeToUtc(2026, 12, 21, 7, 15, 'UTC');
    const next = computeNextOccurrence(
      { frequency: 'custom', rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU' },
      'UTC',
      anchor,
      anchor,
    );
    expect(next?.toISOString()).toBe('2026-12-22T07:15:00.000Z');
    const following = computeNextOccurrence(
      { frequency: 'custom', rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU' },
      'UTC',
      anchor,
      next as Date,
    );
    expect(following?.toISOString()).toBe('2027-01-05T07:15:00.000Z');
  });

  it('returns null for non-recurring tasks', () => {
    expect(computeNextOccurrence({ frequency: 'none' }, 'UTC', new Date(), new Date())).toBeNull();
  });
});

describe('computeNextTaskOccurrence', () => {
  it('rolls overdue completions forward past now and preserves the reminder offset', () => {
    const dueAt = zonedTimeToUtc(2026, 12, 10, 9, 0, 'UTC');
    const remindAt = new Date(dueAt.getTime() - 30 * 60_000);
    const now = zonedTimeToUtc(2026, 12, 21, 12, 0, 'UTC');
    const next = computeNextTaskOccurrence(
      { recurrence: { frequency: 'daily' }, timezone: 'UTC', dueAt, remindAt },
      now,
    );
    expect(next?.dueAt?.toISOString()).toBe('2026-12-22T09:00:00.000Z');
    expect(next?.remindAt?.toISOString()).toBe('2026-12-22T08:30:00.000Z');
  });

  it('returns null for non-recurring tasks', () => {
    expect(computeNextTaskOccurrence({ recurrence: { frequency: 'none' } }, new Date())).toBeNull();
  });
});

describe('timezone helpers', () => {
  it('computes local day bounds and date keys', () => {
    const date = new Date('2026-12-21T03:00:00.000Z');
    expect(getLocalDateKey(date, 'UTC')).toBe('2026-12-21');
    expect(getLocalDateKey(date, 'America/New_York')).toBe('2026-12-20');
    const bounds = getLocalDayBounds(date, 'America/New_York');
    expect(bounds.start.toISOString()).toBe('2026-12-20T05:00:00.000Z');
    expect(bounds.end.toISOString()).toBe('2026-12-21T05:00:00.000Z');
  });
});
