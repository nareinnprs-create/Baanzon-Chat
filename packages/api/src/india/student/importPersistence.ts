import { createHash, randomUUID } from 'crypto';
import type { AttendanceEntry, StudentImportResult, TimetableEntry } from './importPresets';
import { normalizeSemesterCourse, type SemesterCourse, type SemesterCourseInput } from './semester';
import { normalizeText, roundTo } from './utils';

export const INDIA_STUDENT_IMPORT_KINDS = {
  course: 'india_course',
  timetable: 'india_timetable',
  attendance: 'india_attendance',
  history: 'india_student_import',
} as const;

export interface StudentImportRecord {
  id: string;
  data: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
}

export interface StudentImportStore {
  createIndiaRecord(
    userId: string,
    kind: string,
    data: Record<string, unknown>,
  ): Promise<StudentImportRecord>;
  listIndiaRecords(
    userId: string,
    kind: string,
    options?: { limit?: number; filter?: Record<string, unknown>; sort?: 'asc' | 'desc' },
  ): Promise<StudentImportRecord[]>;
  updateIndiaRecord(
    userId: string,
    kind: string,
    id: string,
    patch: Record<string, unknown>,
  ): Promise<StudentImportRecord | null>;
}

export interface PersistedTimetableEntry extends TimetableEntry {
  id: string;
  importId: string;
  importedAt: string;
}

export interface PersistedAttendanceEntry extends AttendanceEntry {
  id: string;
  importId: string;
  importedAt: string;
}

export interface UpdatedCourseAttendance {
  id: string;
  code: string;
  name: string;
  attendancePresent: number;
  attendanceTotal: number;
  attendancePercent: number;
}

export interface PersistedStudentImport {
  importId: string;
  historyId: string;
  format: StudentImportResult['format'];
  kind: StudentImportResult['kind'];
  timetable: PersistedTimetableEntry[];
  attendance: PersistedAttendanceEntry[];
  skipped: number;
  warnings: string[];
  matchedCourseIds: string[];
  updatedCourseIds: string[];
  updatedCourses: UpdatedCourseAttendance[];
  unmatchedAttendance: string[];
  idempotent: boolean;
  created: { timetable: number; attendance: number };
  createdAt: string;
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((acc, key) => {
        acc[key] = canonicalValue((value as Record<string, unknown>)[key]);
        return acc;
      }, {});
  }
  return value;
}

function entryFingerprint(entry: Record<string, unknown>): string {
  const {
    id: _id,
    importId: _importId,
    importedAt: _importedAt,
    fingerprint: _fp,
    ...rest
  } = entry;
  return createHash('sha256')
    .update(JSON.stringify(canonicalValue(rest)))
    .digest('hex');
}

function courseKey(value: unknown): string {
  return normalizeText(value).toLowerCase();
}

function attendanceMatchesCourse(entry: AttendanceEntry, course: SemesterCourse): boolean {
  const entryCode = courseKey(entry.courseCode);
  const entryName = courseKey(entry.courseName);
  const code = courseKey(course.code);
  const name = courseKey(course.name);
  if (entryCode && (entryCode === code || entryCode === name)) {
    return true;
  }
  return Boolean(entryName && (entryName === name || entryName === code));
}

/**
 * Persists a parsed timetable/attendance import as IndiaRecord rows, writes an
 * import-history row and copies matching attendance counts into semester
 * courses whose code or name matches an attendance row.
 */
export async function persistStudentImport(params: {
  db: StudentImportStore;
  userId: string;
  parsed: StudentImportResult;
  now?: Date;
}): Promise<PersistedStudentImport> {
  const { db, userId, parsed } = params;
  if (!parsed || !Array.isArray(parsed.timetable) || !Array.isArray(parsed.attendance)) {
    throw new Error('parsed import result is required');
  }
  const now = params.now ?? new Date();
  const importedAt = now.toISOString();
  const importId = randomUUID();

  const [existingTimetable, existingAttendance] = await Promise.all([
    db.listIndiaRecords(userId, INDIA_STUDENT_IMPORT_KINDS.timetable, { limit: 1000 }),
    db.listIndiaRecords(userId, INDIA_STUDENT_IMPORT_KINDS.attendance, { limit: 1000 }),
  ]);
  const timetableIndex = new Map<string, PersistedTimetableEntry>();
  for (const record of existingTimetable) {
    const entry = {
      ...(record.data as unknown as TimetableEntry),
      id: record.id,
      importId: String(record.data?.importId ?? ''),
      importedAt: String(record.data?.importedAt ?? record.createdAt ?? ''),
    };
    const fp = String(record.data?.fingerprint ?? entryFingerprint(record.data ?? {}));
    timetableIndex.set(fp, entry);
  }
  const attendanceIndex = new Map<string, PersistedAttendanceEntry>();
  for (const record of existingAttendance) {
    const entry = {
      ...(record.data as unknown as AttendanceEntry),
      id: record.id,
      importId: String(record.data?.importId ?? ''),
      importedAt: String(record.data?.importedAt ?? record.createdAt ?? ''),
    };
    const fp = String(record.data?.fingerprint ?? entryFingerprint(record.data ?? {}));
    attendanceIndex.set(fp, entry);
  }

  const timetable: PersistedTimetableEntry[] = [];
  let createdTimetable = 0;
  for (const entry of parsed.timetable) {
    const fp = entryFingerprint(entry as unknown as Record<string, unknown>);
    const existing = timetableIndex.get(fp);
    if (existing) {
      timetable.push(existing);
      continue;
    }
    // shortcut: one IndiaRecord per imported row; batch rows into one import document if files grow very large.
    const record = await db.createIndiaRecord(userId, INDIA_STUDENT_IMPORT_KINDS.timetable, {
      ...entry,
      fingerprint: fp,
      importId,
      importedAt,
    });
    createdTimetable += 1;
    const persisted = {
      ...(record.data as unknown as TimetableEntry),
      id: record.id,
      importId,
      importedAt,
    };
    timetableIndex.set(fp, persisted);
    timetable.push(persisted);
  }

  const attendance: PersistedAttendanceEntry[] = [];
  let createdAttendance = 0;
  for (const entry of parsed.attendance) {
    const fp = entryFingerprint(entry as unknown as Record<string, unknown>);
    const existing = attendanceIndex.get(fp);
    if (existing) {
      attendance.push(existing);
      continue;
    }
    const record = await db.createIndiaRecord(userId, INDIA_STUDENT_IMPORT_KINDS.attendance, {
      ...entry,
      fingerprint: fp,
      importId,
      importedAt,
    });
    createdAttendance += 1;
    const persisted = {
      ...(record.data as unknown as AttendanceEntry),
      id: record.id,
      importId,
      importedAt,
    };
    attendanceIndex.set(fp, persisted);
    attendance.push(persisted);
  }

  const courseRecords = await db.listIndiaRecords(userId, INDIA_STUDENT_IMPORT_KINDS.course, {
    limit: 200,
  });
  const courses = new Map<string, SemesterCourse>();
  for (const record of courseRecords) {
    try {
      courses.set(record.id, normalizeSemesterCourse(record.data as SemesterCourseInput));
    } catch {
      continue;
    }
  }

  const matchedCourseIds = new Set<string>();
  const changedCourseIds = new Set<string>();
  const unmatchedAttendance: string[] = [];
  for (const entry of attendance) {
    let matched = false;
    for (const [courseId, course] of courses.entries()) {
      if (!attendanceMatchesCourse(entry, course)) {
        continue;
      }
      matched = true;
      matchedCourseIds.add(courseId);
      const updated = normalizeSemesterCourse({
        ...course,
        attendancePresent: entry.present,
        attendanceTotal: entry.total,
      });
      if (
        updated.attendancePresent !== course.attendancePresent ||
        updated.attendanceTotal !== course.attendanceTotal
      ) {
        courses.set(courseId, updated);
        changedCourseIds.add(courseId);
      }
    }
    if (!matched) {
      unmatchedAttendance.push(entry.courseCode);
    }
  }

  const updatedCourses: UpdatedCourseAttendance[] = [];
  const updatedCourseIds: string[] = [];
  for (const courseId of changedCourseIds) {
    const course = courses.get(courseId);
    if (!course) {
      continue;
    }
    const record = await db.updateIndiaRecord(userId, INDIA_STUDENT_IMPORT_KINDS.course, courseId, {
      ...course,
    } as unknown as Record<string, unknown>);
    if (!record) {
      continue;
    }
    updatedCourseIds.push(courseId);
    updatedCourses.push({
      id: courseId,
      code: course.code,
      name: course.name,
      attendancePresent: course.attendancePresent,
      attendanceTotal: course.attendanceTotal,
      attendancePercent:
        course.attendanceTotal > 0
          ? roundTo((course.attendancePresent / course.attendanceTotal) * 100, 1)
          : 0,
    });
  }

  const history = await db.createIndiaRecord(userId, INDIA_STUDENT_IMPORT_KINDS.history, {
    importId,
    format: parsed.format,
    kind: parsed.kind,
    timetableCount: timetable.length,
    attendanceCount: attendance.length,
    skipped: parsed.skipped,
    warnings: parsed.warnings,
    matchedCourseIds: [...matchedCourseIds],
    updatedCourseIds,
    unmatchedAttendance,
    createdAt: importedAt,
  });

  return {
    importId,
    historyId: history.id,
    format: parsed.format,
    kind: parsed.kind,
    timetable,
    attendance,
    skipped: parsed.skipped,
    warnings: parsed.warnings,
    matchedCourseIds: [...matchedCourseIds],
    updatedCourseIds,
    updatedCourses,
    unmatchedAttendance,
    idempotent: createdTimetable === 0 && createdAttendance === 0 && updatedCourseIds.length === 0,
    created: { timetable: createdTimetable, attendance: createdAttendance },
    createdAt: importedAt,
  };
}

export async function listStudentAttendance(params: {
  db: StudentImportStore;
  userId: string;
  limit?: number;
}): Promise<PersistedAttendanceEntry[]> {
  const records = await params.db.listIndiaRecords(
    params.userId,
    INDIA_STUDENT_IMPORT_KINDS.attendance,
    { limit: params.limit ?? 200, sort: 'asc' },
  );
  return records.map((record) => ({
    ...(record.data as unknown as AttendanceEntry),
    id: record.id,
    importId: String(record.data?.importId ?? ''),
    importedAt: String(record.data?.importedAt ?? record.createdAt ?? ''),
  }));
}

export async function listStudentTimetable(params: {
  db: StudentImportStore;
  userId: string;
  limit?: number;
}): Promise<PersistedTimetableEntry[]> {
  const records = await params.db.listIndiaRecords(
    params.userId,
    INDIA_STUDENT_IMPORT_KINDS.timetable,
    { limit: params.limit ?? 200, sort: 'asc' },
  );
  return records.map((record) => ({
    ...(record.data as unknown as TimetableEntry),
    id: record.id,
    importId: String(record.data?.importId ?? ''),
    importedAt: String(record.data?.importedAt ?? record.createdAt ?? ''),
  }));
}

export async function listStudentImportHistory(params: {
  db: StudentImportStore;
  userId: string;
  limit?: number;
}): Promise<Array<Record<string, unknown> & { id: string }>> {
  const records = await params.db.listIndiaRecords(
    params.userId,
    INDIA_STUDENT_IMPORT_KINDS.history,
    { limit: params.limit ?? 50 },
  );
  return records.map((record) => ({ id: record.id, ...record.data }));
}
