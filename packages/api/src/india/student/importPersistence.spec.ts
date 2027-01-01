import {
  INDIA_STUDENT_IMPORT_KINDS,
  listStudentImportHistory,
  listStudentTimetable,
  persistStudentImport,
  type StudentImportRecord,
  type StudentImportStore,
} from './importPersistence';
import { parseStudentImport } from './importPresets';
import { normalizeSemesterCourse } from './semester';

const USER_ID = '507f1f77bcf86cd799439011';
const NOW = new Date('2026-12-27T10:00:00.000Z');

function makeStore() {
  const rows = new Map<string, Required<StudentImportRecord> & { kind: string }>();
  let seq = 0;
  const clone = (row: Required<StudentImportRecord> & { kind: string }) => ({
    ...row,
    data: { ...row.data },
  });
  const store: StudentImportStore = {
    async createIndiaRecord(userId, kind, data) {
      seq += 1;
      const id = `rec${seq}`;
      const row = {
        id,
        kind,
        data: { ...data },
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
      };
      rows.set(id, row);
      return clone(row);
    },
    async listIndiaRecords(_userId, kind, options = {}) {
      let list = [...rows.values()].filter((row) => row.kind === kind);
      if (options.filter) {
        list = list.filter((row) =>
          Object.entries(options.filter as Record<string, unknown>).every(
            ([key, value]) => row.data[key] === value,
          ),
        );
      }
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
      if (options.sort === 'asc') {
        list.reverse();
      }
      return list.slice(0, options.limit ?? 50).map(clone);
    },
    async updateIndiaRecord(_userId, kind, id, patch) {
      const row = rows.get(id);
      if (!row || row.kind !== kind) return null;
      row.data = { ...row.data, ...patch };
      return clone(row);
    },
  };
  return { store, rows };
}

describe('student import persistence (E1)', () => {
  it('persists timetable/attendance rows, history and updates matching courses', async () => {
    const { store, rows } = makeStore();
    const cs = await store.createIndiaRecord(USER_ID, INDIA_STUDENT_IMPORT_KINDS.course, {
      ...normalizeSemesterCourse({
        code: 'CS101',
        name: 'Data Structures',
        credits: 4,
        attendancePresent: 0,
        attendanceTotal: 0,
      }),
    } as unknown as Record<string, unknown>);
    const ma = await store.createIndiaRecord(USER_ID, INDIA_STUDENT_IMPORT_KINDS.course, {
      ...normalizeSemesterCourse({
        code: 'MA101',
        name: 'Mathematics',
        credits: 3,
        attendancePresent: 10,
        attendanceTotal: 20,
      }),
    } as unknown as Record<string, unknown>);
    const parsed = parseStudentImport({
      format: 'json',
      content: JSON.stringify({
        timetable: [
          {
            day: 'Mon',
            startTime: '09:00',
            endTime: '10:00',
            courseCode: 'CS101',
            courseName: 'Data Structures',
            room: 'LH-1',
          },
        ],
        attendance: [
          { courseCode: 'cs101', present: 34, total: 40 },
          { courseCode: 'MATH-1', courseName: 'mathematics', present: 18, total: 20 },
          { courseCode: 'PHY999', present: 5, total: 10 },
        ],
      }),
    });
    expect(parsed.kind).toBe('mixed');

    const result = await persistStudentImport({
      db: store,
      userId: USER_ID,
      parsed,
      now: NOW,
    });
    expect(result).toMatchObject({
      format: 'json',
      kind: 'mixed',
      skipped: 0,
      createdAt: NOW.toISOString(),
      matchedCourseIds: expect.arrayContaining([cs.id, ma.id]),
      updatedCourseIds: expect.arrayContaining([cs.id, ma.id]),
      unmatchedAttendance: ['PHY999'],
    });
    expect(result.importId).toBeTruthy();
    expect(result.historyId).toBeTruthy();
    expect(result.timetable).toHaveLength(1);
    expect(result.timetable[0]).toMatchObject({
      id: expect.any(String),
      day: 'Monday',
      courseCode: 'CS101',
      room: 'LH-1',
      importId: result.importId,
    });
    expect(result.attendance).toHaveLength(3);
    expect(result.attendance[0]).toMatchObject({
      id: expect.any(String),
      importId: result.importId,
    });
    expect(result.updatedCourses).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: cs.id,
          code: 'CS101',
          attendancePresent: 34,
          attendanceTotal: 40,
          attendancePercent: 85,
        }),
        expect.objectContaining({
          id: ma.id,
          code: 'MA101',
          name: 'Mathematics',
          attendancePresent: 18,
          attendanceTotal: 20,
          attendancePercent: 90,
        }),
      ]),
    );
    expect(result.updatedCourses).toHaveLength(2);
    expect(rows.get(cs.id)?.data).toMatchObject({
      code: 'CS101',
      attendancePresent: 34,
      attendanceTotal: 40,
      credits: 4,
    });
    expect(rows.get(ma.id)?.data).toMatchObject({
      attendancePresent: 18,
      attendanceTotal: 20,
      credits: 3,
    });

    const timetable = await listStudentTimetable({ db: store, userId: USER_ID });
    expect(timetable).toHaveLength(1);
    expect(timetable[0]).toMatchObject({
      id: result.timetable[0].id,
      courseCode: 'CS101',
      day: 'Monday',
      importId: result.importId,
      importedAt: NOW.toISOString(),
    });

    const history = await listStudentImportHistory({ db: store, userId: USER_ID });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      id: result.historyId,
      importId: result.importId,
      format: 'json',
      kind: 'mixed',
      timetableCount: 1,
      attendanceCount: 3,
      skipped: 0,
      updatedCourseIds: expect.arrayContaining([cs.id, ma.id]),
      unmatchedAttendance: ['PHY999'],
      createdAt: NOW.toISOString(),
    });
    expect([...rows.values()].filter((row) => row.kind === 'india_attendance')).toHaveLength(3);
    expect([...rows.values()].filter((row) => row.kind === 'india_timetable')).toHaveLength(1);
  });

  it('leaves non-matching courses untouched and validates input', async () => {
    const { store } = makeStore();
    const course = await store.createIndiaRecord(USER_ID, INDIA_STUDENT_IMPORT_KINDS.course, {
      ...normalizeSemesterCourse({
        code: 'EC201',
        name: 'Signals',
        attendancePresent: 12,
        attendanceTotal: 20,
      }),
    } as unknown as Record<string, unknown>);
    const parsed = parseStudentImport({
      kind: 'attendance',
      content: 'Course Code,Attended,Total\nCS101,34,40\n',
    });
    const result = await persistStudentImport({ db: store, userId: USER_ID, parsed, now: NOW });
    expect(result.updatedCourses).toEqual([]);
    expect(result.updatedCourseIds).toEqual([]);
    expect(result.unmatchedAttendance).toEqual(['CS101']);
    expect(
      (await store.listIndiaRecords(USER_ID, INDIA_STUDENT_IMPORT_KINDS.course))[0].data,
    ).toMatchObject({
      code: course.data.code,
      attendancePresent: 12,
      attendanceTotal: 20,
    });
    await expect(
      persistStudentImport({
        db: store,
        userId: USER_ID,
        parsed: undefined as never,
      }),
    ).rejects.toThrow('parsed import result is required');
  });

  it('dedupes repeated imports and exposes attendance rows', async () => {
    const { store, rows } = makeStore();
    const { listStudentAttendance } = require('./importPersistence');
    const parsed = parseStudentImport({
      kind: 'attendance',
      content: 'Course Code,Attended,Total\nCS101,34,40\nCS102,10,20\n',
    });
    const first = await persistStudentImport({ db: store, userId: USER_ID, parsed, now: NOW });
    expect(first.created).toEqual({ timetable: 0, attendance: 2 });
    expect(first.idempotent).toBe(false);
    const second = await persistStudentImport({
      db: store,
      userId: USER_ID,
      parsed,
      now: new Date('2026-12-28T10:00:00.000Z'),
    });
    expect(second.created).toEqual({ timetable: 0, attendance: 0 });
    expect(second.idempotent).toBe(true);
    expect([...rows.values()].filter((row) => row.kind === 'india_attendance')).toHaveLength(2);
    const listed = await listStudentAttendance({ db: store, userId: USER_ID });
    expect(listed).toHaveLength(2);
    expect(listed[0]).toMatchObject({ courseCode: 'CS101', present: 34, total: 40 });
  });
});
