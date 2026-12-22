import type { IndiaRecordLike } from './types';

export type HabitCadence = 'daily' | 'weekly' | 'custom';

export interface HabitInput {
  title: string;
  cadence: HabitCadence;
  targetPerWeek: number;
}

export interface HabitData extends HabitInput {
  checkins: string[];
  createdAt?: string;
}

export interface SerializedHabit extends HabitInput {
  id: string;
  checkins: string[];
  streak: number;
  doneToday: boolean;
  weekCount: number;
  totalCheckins: number;
  lastCheckinDate: string | null;
  createdAt: string;
  updatedAt: string;
}

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const CADENCES: HabitCadence[] = ['daily', 'weekly', 'custom'];

export function isValidDateKey(value: string): boolean {
  if (!DATE_KEY_RE.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map((part) => Number.parseInt(part, 10));
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function dateKeyToMs(dateKey: string): number {
  const [year, month, day] = dateKey.split('-').map((part) => Number.parseInt(part, 10));
  return Date.UTC(year, month - 1, day);
}

function msToDateKey(ms: number): string {
  const date = new Date(ms);
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${date.getUTCFullYear()}-${month}-${day}`;
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  return msToDateKey(dateKeyToMs(dateKey) + days * 86_400_000);
}

/** Monday-based week start for a YYYY-MM-DD key. */
export function weekStartDateKey(dateKey: string): string {
  const date = new Date(dateKeyToMs(dateKey));
  const weekday = date.getUTCDay();
  const offset = (weekday + 6) % 7;
  return addDaysToDateKey(dateKey, -offset);
}

function normalizeCheckins(checkins: unknown): string[] {
  if (!Array.isArray(checkins)) {
    return [];
  }
  const unique = new Set<string>();
  for (const entry of checkins) {
    if (typeof entry === 'string' && isValidDateKey(entry)) {
      unique.add(entry);
    }
  }
  return [...unique].sort();
}

export function normalizeHabitInput(input: Record<string, unknown>): HabitInput {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) {
    throw new Error('title is required');
  }
  if (title.length > 120) {
    throw new Error('title must be 120 characters or fewer');
  }
  const cadenceRaw =
    typeof input.cadence === 'string' && input.cadence.trim().length > 0
      ? input.cadence.trim().toLowerCase()
      : 'daily';
  if (!CADENCES.includes(cadenceRaw as HabitCadence)) {
    throw new Error('cadence must be daily, weekly or custom');
  }
  const cadence = cadenceRaw as HabitCadence;
  const defaultTarget = cadence === 'daily' ? 7 : cadence === 'weekly' ? 1 : 3;
  let targetPerWeek = defaultTarget;
  if (
    input.targetPerWeek !== undefined &&
    input.targetPerWeek !== null &&
    input.targetPerWeek !== ''
  ) {
    const parsed =
      typeof input.targetPerWeek === 'number'
        ? input.targetPerWeek
        : Number.parseInt(String(input.targetPerWeek), 10);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1 || parsed > 7) {
      throw new Error('targetPerWeek must be an integer between 1 and 7');
    }
    targetPerWeek = parsed;
  }
  return { title, cadence, targetPerWeek };
}

export function computeHabitStreak(
  rawCheckins: unknown,
  todayKey: string,
  cadence: HabitCadence = 'daily',
  targetPerWeek = 1,
): number {
  const checkins = normalizeCheckins(rawCheckins);
  if (checkins.length === 0 || !isValidDateKey(todayKey)) {
    return 0;
  }
  const checkinSet = new Set(checkins);
  if (cadence === 'weekly') {
    const counts = new Map<string, number>();
    for (const key of checkins) {
      const week = weekStartDateKey(key);
      counts.set(week, (counts.get(week) ?? 0) + 1);
    }
    const target = Math.max(1, Math.floor(targetPerWeek));
    let cursor = weekStartDateKey(todayKey);
    if ((counts.get(cursor) ?? 0) < target) {
      cursor = addDaysToDateKey(cursor, -7);
    }
    let streak = 0;
    while ((counts.get(cursor) ?? 0) >= target) {
      streak += 1;
      cursor = addDaysToDateKey(cursor, -7);
    }
    return streak;
  }
  let cursor = checkinSet.has(todayKey) ? todayKey : addDaysToDateKey(todayKey, -1);
  let streak = 0;
  while (checkinSet.has(cursor)) {
    streak += 1;
    cursor = addDaysToDateKey(cursor, -1);
  }
  return streak;
}

export function applyHabitCheckin(
  data: Record<string, unknown>,
  dateKey: string,
): Record<string, unknown> {
  if (!isValidDateKey(dateKey)) {
    throw new Error('Invalid check-in date');
  }
  const checkins = normalizeCheckins(data.checkins);
  const alreadyCheckedIn = checkins.includes(dateKey);
  const nextCheckins = alreadyCheckedIn ? checkins : [...checkins, dateKey].sort();
  const cadence = CADENCES.includes(String(data.cadence) as HabitCadence)
    ? (String(data.cadence) as HabitCadence)
    : 'daily';
  const targetRaw = Number(data.targetPerWeek);
  const targetPerWeek = Number.isFinite(targetRaw) && targetRaw >= 1 ? Math.floor(targetRaw) : 1;
  const streak = computeHabitStreak(nextCheckins, dateKey, cadence, targetPerWeek);
  return {
    ...data,
    checkins: nextCheckins,
    streak,
    lastCheckinDate: nextCheckins[nextCheckins.length - 1] ?? null,
  };
}

export function serializeHabit(record: IndiaRecordLike, todayKey: string): SerializedHabit {
  const data = record.data ?? {};
  const title = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : 'Habit';
  const cadence = CADENCES.includes(String(data.cadence) as HabitCadence)
    ? (String(data.cadence) as HabitCadence)
    : 'daily';
  const targetRaw = Number(data.targetPerWeek);
  const targetPerWeek =
    Number.isFinite(targetRaw) && targetRaw >= 1
      ? Math.floor(targetRaw)
      : cadence === 'daily'
        ? 7
        : cadence === 'weekly'
          ? 1
          : 3;
  const checkins = normalizeCheckins(data.checkins);
  const streak = computeHabitStreak(checkins, todayKey, cadence, targetPerWeek);
  const currentWeek = weekStartDateKey(todayKey);
  const weekCount = checkins.filter((key) => weekStartDateKey(key) === currentWeek).length;
  return {
    id: record.id,
    title,
    cadence,
    targetPerWeek,
    checkins,
    streak,
    doneToday: checkins.includes(todayKey),
    weekCount,
    totalCheckins: checkins.length,
    lastCheckinDate: checkins[checkins.length - 1] ?? null,
    createdAt: record.createdAt ?? (typeof data.createdAt === 'string' ? data.createdAt : ''),
    updatedAt: record.updatedAt ?? record.createdAt ?? '',
  };
}
