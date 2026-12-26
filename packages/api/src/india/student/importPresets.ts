import {
  courseCombinedPercent,
  normalizeSemesterCourse,
  type SemesterCourse,
  type SemesterCourseInput,
} from './semester';
import { clamp, normalizeText, roundTo, toFiniteNumber } from './utils';

/* ------------------------------------------------------------------ */
/* Timetable / attendance import (CSV + JSON)                           */
/* ------------------------------------------------------------------ */

export interface TimetableEntry {
  day: string;
  startTime: string;
  endTime: string;
  courseCode: string;
  courseName: string;
  room?: string;
  faculty?: string;
}

export interface AttendanceEntry {
  courseCode: string;
  courseName?: string;
  present: number;
  total: number;
  percent: number;
}

export interface StudentImportResult {
  format: 'csv' | 'json';
  kind: 'timetable' | 'attendance' | 'mixed';
  timetable: TimetableEntry[];
  attendance: AttendanceEntry[];
  skipped: number;
  warnings: string[];
}

const DAY_ORDER = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

const DAY_ALIASES: Record<string, string> = {
  mon: 'Monday',
  monday: 'Monday',
  tue: 'Tuesday',
  tues: 'Tuesday',
  tuesday: 'Tuesday',
  wed: 'Wednesday',
  wednesday: 'Wednesday',
  thu: 'Thursday',
  thur: 'Thursday',
  thurs: 'Thursday',
  thursday: 'Thursday',
  fri: 'Friday',
  friday: 'Friday',
  sat: 'Saturday',
  saturday: 'Saturday',
  sun: 'Sunday',
  sunday: 'Sunday',
};

const TIMETABLE_ALIASES = {
  day: ['day', 'weekday'],
  startTime: ['starttime', 'start', 'from', 'periodstart', 'begintime'],
  endTime: ['endtime', 'end', 'to', 'periodend', 'finishtime'],
  courseCode: ['coursecode', 'code', 'subjectcode', 'subject', 'courseid'],
  courseName: ['coursename', 'course', 'name', 'title', 'subjectname'],
  room: ['room', 'classroom', 'venue', 'location'],
  faculty: ['faculty', 'teacher', 'professor', 'instructor', 'staff'],
} as const;

const ATTENDANCE_ALIASES = {
  courseCode: ['coursecode', 'code', 'subjectcode', 'subject', 'courseid'],
  courseName: ['coursename', 'course', 'name', 'title', 'subjectname'],
  present: ['present', 'attended', 'attendance', 'classesattended', 'presentcount'],
  total: ['total', 'classestotal', 'totalclasses', 'held', 'totalcount', 'conducted'],
} as const;

function headerKey(value: string): string {
  return value.replace(/[^a-z0-9]/gi, '').toLowerCase();
}

function pick(row: Record<string, unknown>, aliases: readonly string[]): string {
  for (const alias of aliases) {
    const value = row[alias];
    if (value !== undefined && value !== null) {
      const text = normalizeText(String(value));
      if (text !== '') {
        return text;
      }
    }
  }
  return '';
}

function normalizeRow(raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    out[headerKey(key)] = value;
  }
  return out;
}

// shortcut: quoted CSV fields cannot span multiple lines; use a streaming CSV parser if exports contain embedded newlines.
function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function csvRows(content: string): Array<Record<string, unknown>> {
  const lines = content
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length < 2) {
    return [];
  }
  const headers = splitCsvLine(lines[0]).map(headerKey);
  return lines.slice(1).map((line) => {
    const cells = splitCsvLine(line);
    const row: Record<string, unknown> = {};
    headers.forEach((header, index) => {
      if (header) {
        row[header] = cells[index] ?? '';
      }
    });
    return row;
  });
}

function normalizeDay(value: string): string | null {
  const key = value.trim().toLowerCase().replace(/\.$/, '');
  return DAY_ALIASES[key] ?? null;
}

function parseTimetableRows(
  rawRows: Array<Record<string, unknown>>,
  warnings: string[],
): { entries: TimetableEntry[]; skipped: number } {
  const entries: TimetableEntry[] = [];
  let skipped = 0;
  rawRows.forEach((raw, index) => {
    const row = normalizeRow(raw);
    const rawDay = pick(row, TIMETABLE_ALIASES.day);
    const day = normalizeDay(rawDay);
    const startTime = pick(row, TIMETABLE_ALIASES.startTime);
    const endTime = pick(row, TIMETABLE_ALIASES.endTime);
    const courseCode = pick(row, TIMETABLE_ALIASES.courseCode);
    const courseName = pick(row, TIMETABLE_ALIASES.courseName) || courseCode;
    const room = pick(row, TIMETABLE_ALIASES.room);
    const faculty = pick(row, TIMETABLE_ALIASES.faculty);
    if (!day || !startTime || !endTime || !courseCode) {
      skipped += 1;
      warnings.push(
        `timetable row ${index + 1}: skipped (requires day, startTime, endTime, courseCode)`,
      );
      return;
    }
    entries.push({
      day,
      startTime,
      endTime,
      courseCode,
      courseName,
      ...(room ? { room } : {}),
      ...(faculty ? { faculty } : {}),
    });
  });
  entries.sort(
    (a, b) =>
      DAY_ORDER.indexOf(a.day as (typeof DAY_ORDER)[number]) -
        DAY_ORDER.indexOf(b.day as (typeof DAY_ORDER)[number]) ||
      a.startTime.localeCompare(b.startTime) ||
      a.courseCode.localeCompare(b.courseCode),
  );
  return { entries, skipped };
}

function parseAttendanceRows(
  rawRows: Array<Record<string, unknown>>,
  warnings: string[],
): { entries: AttendanceEntry[]; skipped: number } {
  const entries: AttendanceEntry[] = [];
  let skipped = 0;
  rawRows.forEach((raw, index) => {
    const row = normalizeRow(raw);
    const courseCode = pick(row, ATTENDANCE_ALIASES.courseCode);
    const courseName = pick(row, ATTENDANCE_ALIASES.courseName);
    const present = toFiniteNumber(pick(row, ATTENDANCE_ALIASES.present), Number.NaN);
    const total = toFiniteNumber(pick(row, ATTENDANCE_ALIASES.total), Number.NaN);
    if (
      !courseCode ||
      !Number.isFinite(present) ||
      !Number.isFinite(total) ||
      total <= 0 ||
      present < 0 ||
      present > total
    ) {
      skipped += 1;
      warnings.push(
        `attendance row ${index + 1}: skipped (requires courseCode and 0 <= present <= total)`,
      );
      return;
    }
    entries.push({
      courseCode,
      ...(courseName ? { courseName } : {}),
      present: Math.floor(present),
      total: Math.floor(total),
      percent: roundTo((present / total) * 100, 1),
    });
  });
  entries.sort((a, b) => a.courseCode.localeCompare(b.courseCode));
  return { entries, skipped };
}

function isTimetableRow(raw: Record<string, unknown>): boolean {
  const row = normalizeRow(raw);
  return (
    Boolean(pick(row, TIMETABLE_ALIASES.day)) || Boolean(pick(row, TIMETABLE_ALIASES.startTime))
  );
}

function isAttendanceRow(raw: Record<string, unknown>): boolean {
  const row = normalizeRow(raw);
  return (
    Boolean(pick(row, ATTENDANCE_ALIASES.present)) && Boolean(pick(row, ATTENDANCE_ALIASES.total))
  );
}

function asRecordArray(value: unknown): Array<Record<string, unknown>> | null {
  if (!Array.isArray(value)) {
    return null;
  }
  return value.filter(
    (entry): entry is Record<string, unknown> => entry != null && typeof entry === 'object',
  );
}

function inferFormat(content: string, format: unknown): 'csv' | 'json' {
  const explicit = typeof format === 'string' ? format.trim().toLowerCase() : '';
  if (explicit === 'csv' || explicit === 'json') {
    return explicit;
  }
  if (explicit) {
    throw new Error("format must be 'csv' or 'json'");
  }
  const trimmed = content.trim();
  return trimmed.startsWith('[') || trimmed.startsWith('{') ? 'json' : 'csv';
}

function normalizeKind(value: unknown): 'timetable' | 'attendance' | '' {
  const kind = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (kind === 'timetable' || kind === 'schedule') {
    return 'timetable';
  }
  if (kind === 'attendance') {
    return 'attendance';
  }
  return '';
}

export function parseStudentImport(input: {
  content?: unknown;
  format?: unknown;
  kind?: unknown;
}): StudentImportResult {
  if (typeof input?.content !== 'string' || !input.content.trim()) {
    throw new Error('content is required');
  }
  const format = inferFormat(input.content, input.format);
  const requestedKind = normalizeKind(input.kind);
  const warnings: string[] = [];
  const timetable: TimetableEntry[] = [];
  const attendance: AttendanceEntry[] = [];
  let skipped = 0;

  if (format === 'json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(input.content);
    } catch {
      throw new Error('Invalid JSON content');
    }
    if (Array.isArray(parsed)) {
      const rows = asRecordArray(parsed) ?? [];
      const kind =
        requestedKind || (rows.length > 0 && isAttendanceRow(rows[0]) ? 'attendance' : 'timetable');
      if (kind === 'attendance') {
        const result = parseAttendanceRows(rows, warnings);
        attendance.push(...result.entries);
        skipped += result.skipped;
      } else {
        const result = parseTimetableRows(rows, warnings);
        timetable.push(...result.entries);
        skipped += result.skipped;
      }
      return {
        format,
        kind,
        timetable,
        attendance,
        skipped,
        warnings,
      };
    }
    if (parsed == null || typeof parsed !== 'object') {
      throw new Error('JSON content must be an array or an object with timetable/attendance');
    }
    const record = parsed as Record<string, unknown>;
    const timetableRows = asRecordArray(record.timetable);
    const attendanceRows = asRecordArray(record.attendance);
    if (!timetableRows && !attendanceRows) {
      const rows = asRecordArray(record.entries ?? record.rows ?? record.data);
      if (!rows) {
        throw new Error('JSON content must contain timetable or attendance arrays');
      }
      const kind =
        requestedKind || (rows.length > 0 && isAttendanceRow(rows[0]) ? 'attendance' : 'timetable');
      if (kind === 'attendance') {
        const result = parseAttendanceRows(rows, warnings);
        attendance.push(...result.entries);
        skipped += result.skipped;
      } else {
        const result = parseTimetableRows(rows, warnings);
        timetable.push(...result.entries);
        skipped += result.skipped;
      }
      return { format, kind, timetable, attendance, skipped, warnings };
    }
    if (timetableRows) {
      const result = parseTimetableRows(timetableRows, warnings);
      timetable.push(...result.entries);
      skipped += result.skipped;
    }
    if (attendanceRows) {
      const result = parseAttendanceRows(attendanceRows, warnings);
      attendance.push(...result.entries);
      skipped += result.skipped;
    }
    const kind =
      timetable.length > 0 && attendance.length > 0
        ? 'mixed'
        : attendance.length > 0
          ? 'attendance'
          : 'timetable';
    return { format, kind, timetable, attendance, skipped, warnings };
  }

  const rows = csvRows(input.content);
  if (rows.length === 0) {
    return { format, kind: requestedKind || 'timetable', timetable, attendance, skipped, warnings };
  }
  const kind =
    requestedKind ||
    (isAttendanceRow(rows[0]) && !isTimetableRow(rows[0]) ? 'attendance' : 'timetable');
  if (kind === 'attendance') {
    const result = parseAttendanceRows(rows, warnings);
    attendance.push(...result.entries);
    skipped += result.skipped;
  } else {
    const result = parseTimetableRows(rows, warnings);
    timetable.push(...result.entries);
    skipped += result.skipped;
  }
  return { format, kind, timetable, attendance, skipped, warnings };
}

export function parseTimetableImport(
  content: string,
  format?: 'csv' | 'json',
): { entries: TimetableEntry[]; skipped: number; warnings: string[] } {
  const result = parseStudentImport({ content, format, kind: 'timetable' });
  return { entries: result.timetable, skipped: result.skipped, warnings: result.warnings };
}

export function parseAttendanceImport(
  content: string,
  format?: 'csv' | 'json',
): { entries: AttendanceEntry[]; skipped: number; warnings: string[] } {
  const result = parseStudentImport({ content, format, kind: 'attendance' });
  return { entries: result.attendance, skipped: result.skipped, warnings: result.warnings };
}

/* ------------------------------------------------------------------ */
/* University / scheme presets (CGPA + attendance rules)                */
/* ------------------------------------------------------------------ */

export interface GradeBand {
  minPercent: number;
  grade: string;
  gradePoint: number;
}

export interface UniversityPreset {
  id: string;
  name: string;
  region: string;
  cgpaScale: number;
  minAttendancePercent: number;
  attendanceRule: string;
  gradeBands: GradeBand[];
  disclaimer: string;
}

const PRESET_DISCLAIMER =
  'Planning preset based on commonly published university/regulator rules; confirm the current ordinance, grade table and attendance policy with your institution before relying on it.';

const STANDARD_10_BANDS: GradeBand[] = [
  { minPercent: 90, grade: 'O', gradePoint: 10 },
  { minPercent: 80, grade: 'A+', gradePoint: 9 },
  { minPercent: 70, grade: 'A', gradePoint: 8 },
  { minPercent: 60, grade: 'B+', gradePoint: 7 },
  { minPercent: 50, grade: 'B', gradePoint: 6 },
  { minPercent: 40, grade: 'C', gradePoint: 5 },
  { minPercent: 35, grade: 'P', gradePoint: 4 },
  { minPercent: 0, grade: 'F', gradePoint: 0 },
];

const ANNA_BANDS: GradeBand[] = [
  { minPercent: 90, grade: 'O', gradePoint: 10 },
  { minPercent: 80, grade: 'A+', gradePoint: 9 },
  { minPercent: 70, grade: 'A', gradePoint: 8 },
  { minPercent: 60, grade: 'B+', gradePoint: 7 },
  { minPercent: 50, grade: 'B', gradePoint: 6 },
  { minPercent: 45, grade: 'C', gradePoint: 5 },
  { minPercent: 40, grade: 'D', gradePoint: 4 },
  { minPercent: 0, grade: 'F', gradePoint: 0 },
];

const VTU_BANDS: GradeBand[] = [
  { minPercent: 90, grade: 'O', gradePoint: 10 },
  { minPercent: 80, grade: 'A+', gradePoint: 9 },
  { minPercent: 70, grade: 'A', gradePoint: 8 },
  { minPercent: 60, grade: 'B+', gradePoint: 7 },
  { minPercent: 50, grade: 'B', gradePoint: 6 },
  { minPercent: 40, grade: 'C', gradePoint: 5 },
  { minPercent: 35, grade: 'P', gradePoint: 4 },
  { minPercent: 0, grade: 'F', gradePoint: 0 },
];

export const UNIVERSITY_PRESETS: UniversityPreset[] = [
  {
    id: 'ugc-10',
    name: 'UGC 10-point CBCS (default)',
    region: 'India (UGC)',
    cgpaScale: 10,
    minAttendancePercent: 75,
    attendanceRule:
      'UGC CBCS baseline: at least 75% attendance per course to be eligible for end-semester exams.',
    gradeBands: STANDARD_10_BANDS,
    disclaimer: PRESET_DISCLAIMER,
  },
  {
    id: 'aicte-engineering',
    name: 'AICTE Engineering 10-point',
    region: 'India (AICTE)',
    cgpaScale: 10,
    minAttendancePercent: 75,
    attendanceRule:
      'AICTE model curriculum: 75% minimum attendance; institutions may notify a higher threshold.',
    gradeBands: STANDARD_10_BANDS,
    disclaimer: PRESET_DISCLAIMER,
  },
  {
    id: 'anna-university',
    name: 'Anna University (Tamil Nadu) 10-point',
    region: 'Tamil Nadu',
    cgpaScale: 10,
    minAttendancePercent: 75,
    attendanceRule:
      'Anna University: 75% minimum attendance per course; C/D bands start at 45%/40%.',
    gradeBands: ANNA_BANDS,
    disclaimer: PRESET_DISCLAIMER,
  },
  {
    id: 'vtu',
    name: 'Visvesvaraya Technological University (VTU) 10-point',
    region: 'Karnataka',
    cgpaScale: 10,
    minAttendancePercent: 75,
    attendanceRule:
      'VTU: 75% minimum attendance; P band starts at 35% under the choice-based credit system.',
    gradeBands: VTU_BANDS,
    disclaimer: PRESET_DISCLAIMER,
  },
  {
    id: 'jntu',
    name: 'JNTU (Telangana/Andhra) 10-point',
    region: 'Telangana / Andhra Pradesh',
    cgpaScale: 10,
    minAttendancePercent: 75,
    attendanceRule:
      'JNTU: 75% minimum attendance per subject; standard 10-point letter grade table.',
    gradeBands: STANDARD_10_BANDS,
    disclaimer: PRESET_DISCLAIMER,
  },
  {
    id: 'mumbai-university',
    name: 'University of Mumbai 10-point',
    region: 'Maharashtra',
    cgpaScale: 10,
    minAttendancePercent: 75,
    attendanceRule:
      'University of Mumbai: 75% minimum attendance; CGPA uses the 10-point choice-based grade table.',
    gradeBands: STANDARD_10_BANDS,
    disclaimer: PRESET_DISCLAIMER,
  },
];

export function listUniversityPresets(): UniversityPreset[] {
  return UNIVERSITY_PRESETS.map((preset) => ({
    ...preset,
    gradeBands: preset.gradeBands.map((band) => ({ ...band })),
  }));
}

export function getUniversityPreset(id?: unknown): UniversityPreset {
  const raw = typeof id === 'string' ? id.trim().toLowerCase() : '';
  if (!raw) {
    return UNIVERSITY_PRESETS[0];
  }
  const key = raw.replace(/[_\s]+/g, '-');
  const preset = UNIVERSITY_PRESETS.find(
    (item) => item.id === key || item.name.toLowerCase() === raw,
  );
  if (!preset) {
    throw new Error(`Unknown university preset: ${String(id)}`);
  }
  return preset;
}

export function gradeForPreset(
  percent: number,
  presetId?: unknown,
): { grade: string; gradePoint: number; presetId: string } {
  const preset = getUniversityPreset(presetId);
  const safe = clamp(toFiniteNumber(percent, 0), 0, 100);
  const band =
    preset.gradeBands.find((item) => safe >= item.minPercent) ??
    preset.gradeBands[preset.gradeBands.length - 1];
  return { grade: band.grade, gradePoint: band.gradePoint, presetId: preset.id };
}

export interface PresetCgpaResult {
  presetId: string;
  presetName: string;
  cgpaScale: number;
  cgpa: number;
  weightedPercentage: number;
  totalCredits: number;
  backlogCount: number;
  courses: Array<{
    code: string;
    credits: number;
    combinedPercent: number;
    grade: string;
    gradePoint: number;
    backlog: boolean;
  }>;
  disclaimer: string;
}

export function computePresetCgpa(
  courses: Array<SemesterCourse | SemesterCourseInput>,
  presetId?: unknown,
): PresetCgpaResult {
  const preset = getUniversityPreset(presetId);
  const list = Array.isArray(courses) ? courses : [];
  const rows: PresetCgpaResult['courses'] = [];
  let totalCredits = 0;
  let weightedPoints = 0;
  let weightedPercent = 0;
  let backlogCount = 0;

  for (const raw of list) {
    const course: SemesterCourse = normalizeSemesterCourse(raw as SemesterCourseInput);
    const combinedPercent = courseCombinedPercent(course);
    const { grade, gradePoint } = gradeForPreset(combinedPercent, preset.id);
    totalCredits += course.credits;
    weightedPoints += gradePoint * course.credits;
    weightedPercent += combinedPercent * course.credits;
    if (course.backlog) {
      backlogCount += 1;
    }
    rows.push({
      code: course.code,
      credits: course.credits,
      combinedPercent,
      grade,
      gradePoint,
      backlog: course.backlog,
    });
  }

  return {
    presetId: preset.id,
    presetName: preset.name,
    cgpaScale: preset.cgpaScale,
    cgpa: totalCredits > 0 ? roundTo(weightedPoints / totalCredits, 2) : 0,
    weightedPercentage: totalCredits > 0 ? roundTo(weightedPercent / totalCredits, 2) : 0,
    totalCredits: roundTo(totalCredits, 1),
    backlogCount,
    courses: rows,
    disclaimer: preset.disclaimer,
  };
}

export interface PresetAttendanceResult {
  presetId: string;
  presetName: string;
  minimumPercent: number;
  present: number;
  total: number;
  overallPercent: number;
  eligible: boolean;
  belowMinimum: string[];
  courses: Array<{
    courseCode: string;
    present: number;
    total: number;
    percent: number;
    belowMinimum: boolean;
    classesNeededForMin: number;
    safeToSkip: number;
  }>;
  attendanceRule: string;
  disclaimer: string;
}

export function evaluatePresetAttendance(
  entries: Array<Pick<AttendanceEntry, 'courseCode' | 'present' | 'total'>>,
  presetId?: unknown,
): PresetAttendanceResult {
  const preset = getUniversityPreset(presetId);
  const minPercent = preset.minAttendancePercent;
  const minFraction = minPercent / 100;
  const list = Array.isArray(entries) ? entries : [];
  let present = 0;
  let total = 0;
  const courses: PresetAttendanceResult['courses'] = [];

  for (const entry of list) {
    const courseCode = normalizeText(entry?.courseCode);
    const coursePresent = Math.max(0, Math.floor(toFiniteNumber(entry?.present, 0)));
    const courseTotal = Math.max(coursePresent, Math.floor(toFiniteNumber(entry?.total, 0)));
    if (!courseCode || courseTotal <= 0) {
      continue;
    }
    present += coursePresent;
    total += courseTotal;
    const percent = roundTo((coursePresent / courseTotal) * 100, 1);
    const belowMinimum = percent < minPercent;
    let classesNeededForMin = 0;
    let safeToSkip = 0;
    if (minFraction > 0 && minFraction < 1) {
      if (belowMinimum) {
        classesNeededForMin = Math.max(
          0,
          Math.ceil((minFraction * courseTotal - coursePresent) / (1 - minFraction)),
        );
      } else {
        safeToSkip = Math.max(0, Math.floor(coursePresent / minFraction - courseTotal));
      }
    }
    courses.push({
      courseCode,
      present: coursePresent,
      total: courseTotal,
      percent,
      belowMinimum,
      classesNeededForMin,
      safeToSkip,
    });
  }

  const overallPercent = total > 0 ? roundTo((present / total) * 100, 1) : 0;
  const belowMinimum = courses
    .filter((course) => course.belowMinimum)
    .map((course) => course.courseCode);
  const eligible = courses.length > 0 && belowMinimum.length === 0 && overallPercent >= minPercent;
  return {
    presetId: preset.id,
    presetName: preset.name,
    minimumPercent: minPercent,
    present,
    total,
    overallPercent,
    eligible,
    belowMinimum,
    courses,
    attendanceRule: preset.attendanceRule,
    disclaimer: preset.disclaimer,
  };
}
