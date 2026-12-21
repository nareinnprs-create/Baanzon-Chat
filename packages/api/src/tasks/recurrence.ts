import type { TaskRecurrence, TaskRecurrenceFrequency } from './types';
import {
  dayNumberToLocalDate,
  getLocalDateParts,
  localDateDayNumber,
  localWeekday,
  zonedTimeToUtc,
} from './time';

const WEEKDAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
const ALLOWED_RRULE_KEYS = new Set(['FREQ', 'INTERVAL', 'BYDAY', 'BYMONTHDAY']);
const FREQUENCIES = new Set<TaskRecurrenceFrequency>([
  'none',
  'daily',
  'weekly',
  'monthly',
  'custom',
]);
const MAX_SEARCH_DAYS = 4000;
const MAX_SEARCH_MONTHS = 4800;

export interface ParsedRule {
  frequency: Exclude<TaskRecurrenceFrequency, 'none' | 'custom'>;
  interval: number;
  daysOfWeek?: number[];
  dayOfMonth?: number;
}

function parseWeekdayToken(token: string): number | null {
  const index = (WEEKDAY_CODES as readonly string[]).indexOf(token.toUpperCase());
  return index >= 0 ? index : null;
}

/** Parses the supported RRULE subset: FREQ, INTERVAL, BYDAY, BYMONTHDAY. */
export function parseRruleSubset(rrule: string): ParsedRule {
  const raw = rrule.trim();
  if (raw.length === 0) {
    throw new Error('Custom recurrence requires an rrule');
  }
  const parts = raw.split(';').filter((part) => part.length > 0);
  const fields = new Map<string, string>();
  for (const part of parts) {
    const [keyRaw, valueRaw] = part.split('=');
    const key = (keyRaw ?? '').trim().toUpperCase();
    const value = (valueRaw ?? '').trim();
    if (!key || !value) {
      throw new Error('Invalid rrule segment');
    }
    if (!ALLOWED_RRULE_KEYS.has(key)) {
      throw new Error(`Unsupported rrule key: ${key}`);
    }
    if (fields.has(key)) {
      throw new Error(`Duplicate rrule key: ${key}`);
    }
    fields.set(key, value);
  }

  const freqRaw = (fields.get('FREQ') ?? '').toUpperCase();
  let frequency: ParsedRule['frequency'];
  if (freqRaw === 'DAILY') {
    frequency = 'daily';
  } else if (freqRaw === 'WEEKLY') {
    frequency = 'weekly';
  } else if (freqRaw === 'MONTHLY') {
    frequency = 'monthly';
  } else {
    throw new Error('Custom recurrence FREQ must be DAILY, WEEKLY, or MONTHLY');
  }

  let interval = 1;
  const intervalRaw = fields.get('INTERVAL');
  if (intervalRaw != null) {
    if (!/^\d+$/.test(intervalRaw)) {
      throw new Error('Invalid rrule INTERVAL');
    }
    interval = Number.parseInt(intervalRaw, 10);
    if (!Number.isFinite(interval) || interval < 1 || interval > 365) {
      throw new Error('rrule INTERVAL must be between 1 and 365');
    }
  }

  let daysOfWeek: number[] | undefined;
  const byDayRaw = fields.get('BYDAY');
  if (byDayRaw != null) {
    if (frequency !== 'weekly') {
      throw new Error('BYDAY is only supported with FREQ=WEEKLY');
    }
    const tokens = byDayRaw.split(',').map((token) => token.trim());
    const days: number[] = [];
    for (const token of tokens) {
      const day = parseWeekdayToken(token);
      if (day == null) {
        throw new Error(`Invalid BYDAY token: ${token}`);
      }
      if (!days.includes(day)) {
        days.push(day);
      }
    }
    if (days.length === 0) {
      throw new Error('BYDAY requires at least one weekday');
    }
    daysOfWeek = days.sort((a, b) => a - b);
  }

  let dayOfMonth: number | undefined;
  const byMonthDayRaw = fields.get('BYMONTHDAY');
  if (byMonthDayRaw != null) {
    if (frequency !== 'monthly') {
      throw new Error('BYMONTHDAY is only supported with FREQ=MONTHLY');
    }
    if (!/^\d+$/.test(byMonthDayRaw)) {
      throw new Error('Invalid BYMONTHDAY');
    }
    dayOfMonth = Number.parseInt(byMonthDayRaw, 10);
    if (dayOfMonth < 1 || dayOfMonth > 31) {
      throw new Error('BYMONTHDAY must be between 1 and 31');
    }
  }

  return { frequency, interval, daysOfWeek, dayOfMonth };
}

export function validateRecurrence(recurrence: TaskRecurrence): string | null {
  if (!FREQUENCIES.has(recurrence.frequency)) {
    return 'Invalid recurrence frequency';
  }
  if (
    recurrence.interval != null &&
    (!Number.isInteger(recurrence.interval) || recurrence.interval < 1 || recurrence.interval > 365)
  ) {
    return 'Recurrence interval must be between 1 and 365';
  }
  if (recurrence.daysOfWeek != null) {
    if (
      recurrence.daysOfWeek.length === 0 ||
      recurrence.daysOfWeek.some((day) => !Number.isInteger(day) || day < 0 || day > 6)
    ) {
      return 'Recurrence daysOfWeek must contain integers from 0 to 6';
    }
  }
  if (
    recurrence.dayOfMonth != null &&
    (!Number.isInteger(recurrence.dayOfMonth) ||
      recurrence.dayOfMonth < 1 ||
      recurrence.dayOfMonth > 31)
  ) {
    return 'Recurrence dayOfMonth must be between 1 and 31';
  }
  if (recurrence.frequency === 'custom') {
    if (recurrence.rrule == null || recurrence.rrule.trim().length === 0) {
      return 'Custom recurrence requires an rrule';
    }
    try {
      parseRruleSubset(recurrence.rrule);
    } catch (error) {
      return (error as Error).message;
    }
  }
  return null;
}

function resolveRule(recurrence: TaskRecurrence): ParsedRule | null {
  if (recurrence.frequency === 'none') {
    return null;
  }
  if (recurrence.frequency === 'custom') {
    const parsed = parseRruleSubset(recurrence.rrule ?? '');
    return {
      ...parsed,
      daysOfWeek: parsed.daysOfWeek ?? recurrence.daysOfWeek,
      dayOfMonth: parsed.dayOfMonth ?? recurrence.dayOfMonth,
    };
  }
  return {
    frequency: recurrence.frequency,
    interval: Math.max(1, recurrence.interval ?? 1),
    daysOfWeek: recurrence.daysOfWeek,
    dayOfMonth: recurrence.dayOfMonth,
  };
}

function wallTimeOf(date: Date, timeZone: string): { hour: number; minute: number } {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(date);
  const hour = Number.parseInt(parts.find((p) => p.type === 'hour')?.value ?? '0', 10);
  const minute = Number.parseInt(parts.find((p) => p.type === 'minute')?.value ?? '0', 10);
  return { hour, minute };
}

function nextDaily(
  rule: ParsedRule,
  timeZone: string,
  anchor: Date,
  strictlyAfter: Date,
  hour: number,
  minute: number,
): Date {
  const anchorParts = getLocalDateParts(anchor, timeZone);
  const anchorDay = localDateDayNumber(anchorParts);
  const afterDay = localDateDayNumber(getLocalDateParts(strictlyAfter, timeZone));
  let steps = Math.max(1, Math.ceil((afterDay - anchorDay) / rule.interval));
  for (let i = 0; i < MAX_SEARCH_DAYS; i++) {
    const candidateParts = dayNumberToLocalDate(anchorDay + steps * rule.interval);
    const candidate = zonedTimeToUtc(
      candidateParts.year,
      candidateParts.month,
      candidateParts.day,
      hour,
      minute,
      timeZone,
    );
    if (candidate.getTime() > strictlyAfter.getTime()) {
      return candidate;
    }
    steps += 1;
  }
  throw new Error('Unable to compute next daily occurrence');
}

function nextWeekly(
  rule: ParsedRule,
  timeZone: string,
  anchor: Date,
  strictlyAfter: Date,
  hour: number,
  minute: number,
): Date {
  const anchorParts = getLocalDateParts(anchor, timeZone);
  const anchorDay = localDateDayNumber(anchorParts);
  const anchorWeekday = localWeekday(anchorParts);
  const weekStartDay = anchorDay - anchorWeekday;
  const days =
    rule.daysOfWeek != null && rule.daysOfWeek.length > 0
      ? [...new Set(rule.daysOfWeek)].sort((a, b) => a - b)
      : [anchorWeekday];
  const afterDay = localDateDayNumber(getLocalDateParts(strictlyAfter, timeZone));
  const intervalDays = rule.interval * 7;
  const estimate = Math.floor((afterDay - weekStartDay) / intervalDays);
  let weekIndex = Math.max(0, estimate - 1);
  for (let i = 0; i < MAX_SEARCH_DAYS; i++) {
    const base = weekStartDay + weekIndex * intervalDays;
    for (const weekday of days) {
      const candidateParts = dayNumberToLocalDate(base + weekday);
      const candidate = zonedTimeToUtc(
        candidateParts.year,
        candidateParts.month,
        candidateParts.day,
        hour,
        minute,
        timeZone,
      );
      if (candidate.getTime() > strictlyAfter.getTime()) {
        return candidate;
      }
    }
    weekIndex += 1;
  }
  throw new Error('Unable to compute next weekly occurrence');
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function nextMonthly(
  rule: ParsedRule,
  timeZone: string,
  anchor: Date,
  strictlyAfter: Date,
  hour: number,
  minute: number,
): Date {
  const anchorParts = getLocalDateParts(anchor, timeZone);
  const anchorMonth = anchorParts.year * 12 + (anchorParts.month - 1);
  const desiredDay = rule.dayOfMonth ?? anchorParts.day;
  const afterParts = getLocalDateParts(strictlyAfter, timeZone);
  const afterMonth = afterParts.year * 12 + (afterParts.month - 1);
  let steps = Math.max(1, Math.ceil((afterMonth - anchorMonth) / rule.interval));
  for (let i = 0; i < MAX_SEARCH_MONTHS; i++) {
    const totalMonth = anchorMonth + steps * rule.interval;
    const year = Math.floor(totalMonth / 12);
    const month = (totalMonth % 12) + 1;
    const day = Math.min(desiredDay, daysInMonth(year, month));
    const candidate = zonedTimeToUtc(year, month, day, hour, minute, timeZone);
    if (candidate.getTime() > strictlyAfter.getTime()) {
      return candidate;
    }
    steps += 1;
  }
  throw new Error('Unable to compute next monthly occurrence');
}

/**
 * First occurrence strictly after `strictlyAfter`, anchored on `anchor`'s local
 * wall-clock time and recurrence phase.
 */
export function computeNextOccurrence(
  recurrence: TaskRecurrence,
  timeZone: string,
  anchor: Date,
  strictlyAfter: Date,
): Date | null {
  const rule = resolveRule(recurrence);
  if (rule == null) {
    return null;
  }
  const { hour, minute } = wallTimeOf(anchor, timeZone);
  if (rule.frequency === 'daily') {
    return nextDaily(rule, timeZone, anchor, strictlyAfter, hour, minute);
  }
  if (rule.frequency === 'weekly') {
    return nextWeekly(rule, timeZone, anchor, strictlyAfter, hour, minute);
  }
  return nextMonthly(rule, timeZone, anchor, strictlyAfter, hour, minute);
}

export interface NextOccurrenceResult {
  dueAt?: Date;
  remindAt?: Date;
}

function toDate(value: Date | string | undefined): Date | undefined {
  if (value == null) {
    return undefined;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/**
 * Next due/remind instants for a completed recurring task. Overdue completions
 * roll forward past `now` instead of spawning another immediately-overdue copy.
 */
export function computeNextTaskOccurrence(
  task: {
    recurrence?: TaskRecurrence;
    timezone?: string;
    dueAt?: Date | string;
    remindAt?: Date | string;
  },
  now: Date,
): NextOccurrenceResult | null {
  const recurrence = task.recurrence ?? { frequency: 'none' as const };
  if (recurrence.frequency === 'none') {
    return null;
  }
  const timeZone = task.timezone ?? 'UTC';
  const dueAt = toDate(task.dueAt);
  const remindAt = toDate(task.remindAt);

  if (dueAt != null) {
    const after = new Date(Math.max(dueAt.getTime(), now.getTime()));
    const nextDue = computeNextOccurrence(recurrence, timeZone, dueAt, after);
    if (nextDue == null) {
      return null;
    }
    let nextRemindAt: Date | undefined;
    if (remindAt != null) {
      const offset = remindAt.getTime() - dueAt.getTime();
      nextRemindAt = new Date(nextDue.getTime() + offset);
    }
    return { dueAt: nextDue, ...(nextRemindAt != null && { remindAt: nextRemindAt }) };
  }

  if (remindAt != null) {
    const after = new Date(Math.max(remindAt.getTime(), now.getTime()));
    const nextRemindAt = computeNextOccurrence(recurrence, timeZone, remindAt, after);
    return nextRemindAt != null ? { remindAt: nextRemindAt } : null;
  }

  const nextDue = computeNextOccurrence(recurrence, timeZone, now, now);
  return nextDue != null ? { dueAt: nextDue } : null;
}
