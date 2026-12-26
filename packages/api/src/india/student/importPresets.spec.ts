import {
  computePresetCgpa,
  evaluatePresetAttendance,
  getUniversityPreset,
  gradeForPreset,
  listUniversityPresets,
  parseAttendanceImport,
  parseStudentImport,
  parseTimetableImport,
} from './index';

describe('student timetable/attendance import', () => {
  it('parses timetable CSV with quoted fields, aliases, sorting and skipped rows', () => {
    const csv = [
      'Day,Start Time,End Time,Subject Code,Subject Name,Room,Teacher',
      'wed,11:00,12:00,CS201,"Data Structures, Lab",LH-2,Dr Rao',
      'Mon,09:00,10:00,MA101,Calculus,"Room ""A""",Prof Iyer',
      'Funday,09:00,10:00,XX1,Bad,,',
    ].join('\n');
    const result = parseTimetableImport(csv);
    expect(result.entries).toHaveLength(2);
    expect(result.skipped).toBe(1);
    expect(result.warnings[0]).toContain('timetable row 3');
    expect(result.entries[0]).toMatchObject({
      day: 'Monday',
      startTime: '09:00',
      endTime: '10:00',
      courseCode: 'MA101',
      courseName: 'Calculus',
      room: 'Room "A"',
      faculty: 'Prof Iyer',
    });
    expect(result.entries[1]).toMatchObject({
      day: 'Wednesday',
      courseCode: 'CS201',
      courseName: 'Data Structures, Lab',
    });
  });

  it('parses timetable JSON arrays and infers the kind', () => {
    const json = JSON.stringify([
      { weekday: 'tue', from: '10:00', to: '11:00', code: 'PH101', title: 'Physics' },
    ]);
    const result = parseStudentImport({ content: json, format: 'json' });
    expect(result.kind).toBe('timetable');
    expect(result.timetable).toEqual([
      {
        day: 'Tuesday',
        startTime: '10:00',
        endTime: '11:00',
        courseCode: 'PH101',
        courseName: 'Physics',
      },
    ]);
  });

  it('parses attendance CSV/JSON and rejects invalid counts', () => {
    const csv = [
      'Course Code,Course Name,Attended,Total Classes',
      'CS101,Data Structures,34,40',
      'CS102,Algorithms,10,0',
      ',Missing Code,5,10',
    ].join('\n');
    const result = parseAttendanceImport(csv);
    expect(result.entries).toEqual([
      { courseCode: 'CS101', courseName: 'Data Structures', present: 34, total: 40, percent: 85 },
    ]);
    expect(result.skipped).toBe(2);

    const json = JSON.stringify({
      timetable: [{ day: 'Fri', startTime: '09:00', endTime: '10:00', courseCode: 'CS101' }],
      attendance: [{ courseCode: 'CS101', present: 8, total: 10 }],
    });
    const mixed = parseStudentImport({ content: json });
    expect(mixed.kind).toBe('mixed');
    expect(mixed.timetable).toHaveLength(1);
    expect(mixed.timetable[0].courseName).toBe('CS101');
    expect(mixed.attendance[0]).toMatchObject({ percent: 80 });

    expect(() => parseStudentImport({ content: '' })).toThrow('content is required');
    expect(() => parseStudentImport({ content: '{bad', format: 'json' })).toThrow(
      'Invalid JSON content',
    );
    expect(() => parseStudentImport({ content: 'a,b', format: 'xml' })).toThrow(
      "format must be 'csv' or 'json'",
    );
    expect(() => parseStudentImport({ content: '{"foo":1}' })).toThrow('timetable or attendance');
  });

  it('returns empty result for header-only CSV and infers attendance CSV', () => {
    expect(parseTimetableImport('Day,Start,End,Code').entries).toEqual([]);
    const attendance = parseStudentImport({
      content: 'code,present,total\nCS101,9,10\n',
    });
    expect(attendance.kind).toBe('attendance');
    expect(attendance.attendance[0].percent).toBe(90);
  });
});

describe('university presets', () => {
  it('lists presets and resolves ids/aliases with a default', () => {
    const presets = listUniversityPresets();
    expect(presets.length).toBeGreaterThanOrEqual(5);
    expect(presets.every((preset) => preset.minAttendancePercent >= 70)).toBe(true);
    expect(getUniversityPreset().id).toBe('ugc-10');
    expect(getUniversityPreset('Anna_University').id).toBe('anna-university');
    expect(getUniversityPreset('VTU').id).toBe('vtu');
    expect(() => getUniversityPreset('unknown-college')).toThrow('Unknown university preset');
  });

  it('computes preset CGPA with grade bands and backlogs', () => {
    const result = computePresetCgpa(
      [
        { code: 'CS101', name: 'DS', credits: 4, marks: 92, internalMarks: 92 },
        { code: 'CS102', name: 'Algo', credits: 3, marks: 76, internalMarks: 76 },
        { code: 'CS103', name: 'Math', credits: 2, marks: 30, internalMarks: 30, backlog: true },
      ],
      'anna-university',
    );
    expect(result.presetId).toBe('anna-university');
    expect(result.totalCredits).toBe(9);
    expect(result.backlogCount).toBe(1);
    expect(result.courses.map((course) => course.grade)).toEqual(['O', 'A', 'F']);
    // (10*4 + 8*3 + 0*2) / 9 = 64/9 = 7.11
    expect(result.cgpa).toBe(7.11);
    expect(gradeForPreset(45, 'anna-university')).toMatchObject({ grade: 'C', gradePoint: 5 });
    expect(gradeForPreset(45, 'vtu')).toMatchObject({ grade: 'C', gradePoint: 5 });
    expect(gradeForPreset(36, 'vtu')).toMatchObject({ grade: 'P', gradePoint: 4 });
    expect(gradeForPreset(36, 'anna-university')).toMatchObject({ grade: 'F', gradePoint: 0 });
    expect(computePresetCgpa([], 'ugc-10').cgpa).toBe(0);
  });

  it('evaluates attendance eligibility, classes needed and safe skips', () => {
    const result = evaluatePresetAttendance(
      [
        { courseCode: 'CS101', present: 30, total: 40 },
        { courseCode: 'CS102', present: 10, total: 20 },
        { courseCode: '', present: 5, total: 5 },
      ],
      'vtu',
    );
    expect(result.minimumPercent).toBe(75);
    expect(result.overallPercent).toBe(66.7);
    expect(result.eligible).toBe(false);
    expect(result.belowMinimum).toEqual(['CS102']);
    expect(result.courses[0]).toMatchObject({
      courseCode: 'CS101',
      percent: 75,
      belowMinimum: false,
      safeToSkip: 0,
    });
    expect(result.courses[1]).toMatchObject({
      courseCode: 'CS102',
      percent: 50,
      belowMinimum: true,
      classesNeededForMin: 20,
    });

    const eligible = evaluatePresetAttendance(
      [{ courseCode: 'CS101', present: 38, total: 40 }],
      'ugc-10',
    );
    expect(eligible.eligible).toBe(true);
    expect(eligible.courses[0].safeToSkip).toBe(10);
    expect(evaluatePresetAttendance([], 'ugc-10').eligible).toBe(false);
  });
});
