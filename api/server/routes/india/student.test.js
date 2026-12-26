const express = require('express');
const request = require('supertest');

const mockStore = { records: [], counter: 0 };
const mockCreateDeepResearchLlm = jest.fn(() => ({
  complete: jest.fn().mockResolvedValue('LLM fallback solution'),
}));

jest.mock(
  '@librechat/api',
  () => {
    const student = require('../../../../packages/api/src/india/student/index.ts');
    return {
      ...student,
      createDeepResearchLlm: (...args) => mockCreateDeepResearchLlm(...args),
      createIndiaCreditEnforcement: jest.fn(() => ({})),
      runIndiaCreditedAction: jest.fn(async ({ execute }) => execute()),
    };
  },
  { virtual: true },
);

jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => {
  req.user = { id: '507f1f77bcf86cd799439011' };
  next();
});

jest.mock('~/server/services/billing/modelRouter', () => ({
  resolveModelChain: () => ['test-model'],
}));

jest.mock('~/server/middleware/config/app', () => (req, _res, next) => {
  req.config = {};
  next();
});

jest.mock('~/models', () => {
  const nextId = () => {
    mockStore.counter += 1;
    return mockStore.counter.toString(16).padStart(24, '0');
  };
  const clone = (record) => ({ ...record, data: { ...record.data } });
  return {
    createIndiaRecord: jest.fn(async (userId, kind, data) => {
      const now = new Date().toISOString();
      const record = {
        id: nextId(),
        user: userId,
        kind,
        data: { ...data },
        createdAt: now,
        updatedAt: now,
      };
      mockStore.records.push(record);
      return clone(record);
    }),
    listIndiaRecords: jest.fn(async (userId, kind, options = {}) => {
      let list = mockStore.records.filter((r) => r.user === userId && r.kind === kind);
      if (options.filter) {
        list = list.filter((r) =>
          Object.entries(options.filter).every(([key, value]) => r.data[key] === value),
        );
      }
      if (options.limit) list = list.slice(0, options.limit);
      return list.map(clone);
    }),
    getIndiaRecord: jest.fn(async (userId, kind, id) => {
      const record = mockStore.records.find(
        (r) => r.user === userId && r.kind === kind && r.id === id,
      );
      return record ? clone(record) : null;
    }),
    updateIndiaRecord: jest.fn(async (userId, kind, id, patch) => {
      const record = mockStore.records.find(
        (r) => r.user === userId && r.kind === kind && r.id === id,
      );
      if (!record) return null;
      record.data = { ...record.data, ...patch };
      record.updatedAt = new Date().toISOString();
      return clone(record);
    }),
    deleteIndiaRecord: jest.fn(async (userId, kind, id) => {
      const index = mockStore.records.findIndex(
        (r) => r.user === userId && r.kind === kind && r.id === id,
      );
      if (index === -1) return false;
      mockStore.records.splice(index, 1);
      return true;
    }),
    countIndiaRecords: jest.fn(
      async (userId, kind) =>
        mockStore.records.filter((r) => r.user === userId && r.kind === kind).length,
    ),
  };
});

function buildApp() {
  const router = require('./student');
  const app = express();
  app.use(express.json());
  app.use('/api/india', router);
  return app;
}

describe('india student/medical/engineering route wiring', () => {
  beforeEach(() => {
    jest.resetModules();
    mockStore.records = [];
    mockStore.counter = 0;
    mockCreateDeepResearchLlm.mockClear();
  });

  it('wires semester course CRUD and summary', async () => {
    const app = buildApp();
    const created = await request(app).post('/api/india/student/semester/courses').send({
      code: 'CS101',
      name: 'Data Structures',
      credits: 4,
      attendancePresent: 36,
      attendanceTotal: 40,
      marks: 80,
      internalMarks: 80,
    });
    expect(created.status).toBe(201);
    expect(created.body.course.id).toBeTruthy();
    expect(mockStore.records[0].kind).toBe('india_course');

    const list = await request(app).get('/api/india/student/semester/courses');
    expect(list.status).toBe(200);
    expect(list.body.courses).toHaveLength(1);

    const id = created.body.course.id;
    const patched = await request(app)
      .patch(`/api/india/student/semester/courses/${id}`)
      .send({ marks: 90 });
    expect(patched.status).toBe(200);
    expect(patched.body.course.marks).toBe(90);
    expect(patched.body.course.code).toBe('CS101');

    const summary = await request(app).get('/api/india/student/semester/summary');
    expect(summary.status).toBe(200);
    expect(summary.body.summary.courseCount).toBe(1);
    expect(summary.body.summary.attendance.percent).toBe(90);
    expect(summary.body.summary.attendance.safeToSkipTotal).toBe(8);

    const missing = await request(app)
      .patch('/api/india/student/semester/courses/ffffffffffffffffffffffff')
      .send({ marks: 70 });
    expect(missing.status).toBe(404);

    const invalid = await request(app).post('/api/india/student/semester/courses').send({});
    expect(invalid.status).toBe(400);

    const deleted = await request(app).delete(`/api/india/student/semester/courses/${id}`);
    expect(deleted.status).toBe(200);
    expect(deleted.body.ok).toBe(true);
  });

  it('wires exam prep generate, attempt, list and analytics', async () => {
    const app = buildApp();
    const generated = await request(app)
      .post('/api/india/student/exam-prep/generate')
      .send({ exam: 'JEE', subject: 'Physics', count: 3 });
    expect(generated.status).toBe(201);
    expect(generated.body.set.questions).toHaveLength(3);
    expect(mockStore.records[0].kind).toBe('india_exam_set');

    const list = await request(app).get('/api/india/student/exam-prep');
    expect(list.status).toBe(200);
    expect(list.body.sets).toHaveLength(1);

    const setId = generated.body.set.id;
    const attempt = await request(app)
      .post(`/api/india/student/exam-prep/${setId}/attempt`)
      .send({ answers: [0, 1, 2] });
    expect(attempt.status).toBe(201);
    expect(attempt.body.result.totalQuestions).toBe(3);
    expect(mockStore.records.some((r) => r.kind === 'india_exam_attempt')).toBe(true);

    const analytics = await request(app).get('/api/india/student/exam-prep/analytics');
    expect(analytics.status).toBe(200);
    expect(analytics.body.analytics.totalAttempts).toBe(1);

    const notFound = await request(app)
      .post('/api/india/student/exam-prep/ffffffffffffffffffffffff/attempt')
      .send({ answers: [] });
    expect(notFound.status).toBe(404);
  });

  it('wires placement jobs, ATS resume and mock interview', async () => {
    const app = buildApp();
    const created = await request(app)
      .post('/api/india/student/placement/jobs')
      .send({ company: 'Acme', role: 'Software Engineer', status: 'applied' });
    expect(created.status).toBe(201);
    expect(created.body.job.status).toBe('applied');
    expect(mockStore.records[0].kind).toBe('india_job');

    const id = created.body.job.id;
    const patched = await request(app)
      .patch(`/api/india/student/placement/jobs/${id}`)
      .send({ status: 'interview' });
    expect(patched.status).toBe(200);
    expect(patched.body.job.status).toBe('interview');
    expect(patched.body.job.company).toBe('Acme');

    const jobs = await request(app).get('/api/india/student/placement/jobs');
    expect(jobs.status).toBe(200);
    expect(jobs.body.jobs).toHaveLength(1);

    const resume = await request(app)
      .post('/api/india/student/placement/resume')
      .send({
        name: 'Asha Verma',
        targetRole: 'Software Engineer',
        skills: 'JavaScript, React, Node, SQL, Git',
        projects: ['Built a React app that reduced load time by 30%'],
      });
    expect(resume.status).toBe(200);
    expect(resume.body.resume.ats.score).toBeGreaterThan(0);
    expect(resume.body.resume.ats.improvements.length).toBeGreaterThan(0);

    const interview = await request(app)
      .post('/api/india/student/placement/mock-interview')
      .send({ role: 'Data Analyst', mode: 'mixed', count: 4 });
    expect(interview.status).toBe(200);
    expect(interview.body.interview.questions).toHaveLength(4);

    const invalid = await request(app).post('/api/india/student/placement/jobs').send({});
    expect(invalid.status).toBe(400);
  });

  it('wires medical cases, custom cases, attempts and references', async () => {
    const app = buildApp();
    const cases = await request(app).get('/api/india/student/medical/cases');
    expect(cases.status).toBe(200);
    expect(cases.body.cases.length).toBeGreaterThanOrEqual(5);
    expect(cases.body.disclaimers.length).toBeGreaterThan(0);

    const filtered = await request(app).get('/api/india/student/medical/cases?program=Nursing');
    expect(filtered.status).toBe(200);
    expect(filtered.body.cases).toHaveLength(1);

    const custom = await request(app)
      .post('/api/india/student/medical/cases')
      .send({
        title: 'Community Acquired Pneumonia',
        program: 'MBBS',
        casePresentation: 'Fever with productive cough for 4 days.',
        vivaQuestions: ['What are the danger signs in pneumonia?'],
      });
    expect(custom.status).toBe(201);
    expect(custom.body.case.id).toBeTruthy();
    expect(mockStore.records[0].kind).toBe('india_medical_attempt');
    expect(mockStore.records[0].data.recordType).toBe('case');

    const seededAttempt = await request(app)
      .post('/api/india/student/medical/cases/mbbs-acs/attempt')
      .send({ answers: ['contiguous ST elevation in V1 to V4'] });
    expect(seededAttempt.status).toBe(201);
    expect(seededAttempt.body.result.totalQuestions).toBeGreaterThan(0);
    expect(mockStore.records.some((r) => r.data.recordType === 'attempt')).toBe(true);

    const customAttempt = await request(app)
      .post(`/api/india/student/medical/cases/${custom.body.case.id}/attempt`)
      .send({ answers: ['danger signs'] });
    expect(customAttempt.status).toBe(201);

    const reference = await request(app).get('/api/india/student/medical/reference?q=tuberculosis');
    expect(reference.status).toBe(200);
    expect(reference.body.references.length).toBeGreaterThan(0);
    expect(reference.body.disclaimers.length).toBeGreaterThan(0);

    const missing = await request(app)
      .post('/api/india/student/medical/cases/ffffffffffffffffffffffff/attempt')
      .send({ answers: [] });
    expect(missing.status).toBe(404);
  });

  it('wires engineering lab, viva, STEM solver and coding practice', async () => {
    const app = buildApp();
    const report = await request(app)
      .post('/api/india/student/engineering/lab-report')
      .send({ experiment: "Verification of Ohm's Law", branch: 'ECE' });
    expect(report.status).toBe(200);
    expect(report.body.report.apparatus.length).toBeGreaterThan(0);
    expect(report.body.report.vivaQuestions.length).toBeGreaterThan(0);

    const viva = await request(app)
      .post('/api/india/student/engineering/viva')
      .send({ topic: 'DBMS normalization', count: 3 });
    expect(viva.status).toBe(200);
    expect(viva.body.viva.questions).toHaveLength(3);

    const solved = await request(app)
      .post('/api/india/student/engineering/solve')
      .send({ problem: 'solve 2x + 3 = 11' });
    expect(solved.status).toBe(200);
    expect(solved.body.solution).toMatchObject({ method: 'deterministic', answerNumeric: 4 });

    const practice = await request(app)
      .post('/api/india/student/engineering/coding-practice')
      .send({ track: 'dsa', count: 2 });
    expect(practice.status).toBe(201);
    expect(practice.body.practice.questions).toHaveLength(2);
    expect(mockStore.records[0].kind).toBe('india_coding_practice');

    const list = await request(app).get('/api/india/student/engineering/coding-practice');
    expect(list.status).toBe(200);
    expect(list.body.practices).toHaveLength(1);

    const invalid = await request(app)
      .post('/api/india/student/engineering/coding-practice')
      .send({ track: 'unknown-track' });
    expect(invalid.status).toBe(400);
  });
});

describe('india student import + university preset route wiring', () => {
  it('parses timetable/attendance imports and evaluates presets', async () => {
    const app = buildApp();
    const imported = await request(app).post('/api/india/student/import').send({
      format: 'csv',
      kind: 'attendance',
      content: 'Course Code,Attended,Total\nCS101,34,40\nCS102,10,20\n',
    });
    expect(imported.status).toBe(200);
    expect(imported.body.result.kind).toBe('attendance');
    expect(imported.body.result.attendance).toHaveLength(2);

    const timetable = await request(app)
      .post('/api/india/student/import')
      .send({
        format: 'json',
        content: JSON.stringify([
          { day: 'Mon', startTime: '09:00', endTime: '10:00', courseCode: 'CS101' },
        ]),
      });
    expect(timetable.status).toBe(200);
    expect(timetable.body.result.timetable[0]).toMatchObject({
      day: 'Monday',
      courseName: 'CS101',
    });

    const presets = await request(app).get('/api/india/student/presets');
    expect(presets.status).toBe(200);
    expect(presets.body.presets.length).toBeGreaterThanOrEqual(5);

    const cgpa = await request(app)
      .post('/api/india/student/presets/cgpa')
      .send({
        presetId: 'anna-university',
        courses: [{ code: 'CS101', name: 'DS', credits: 4, marks: 92, internalMarks: 92 }],
      });
    expect(cgpa.status).toBe(200);
    expect(cgpa.body.result).toMatchObject({ presetId: 'anna-university', cgpa: 10 });

    const attendance = await request(app)
      .post('/api/india/student/presets/attendance')
      .send({
        preset: 'vtu',
        entries: [{ courseCode: 'CS101', present: 30, total: 40 }],
      });
    expect(attendance.status).toBe(200);
    expect(attendance.body.result).toMatchObject({
      presetId: 'vtu',
      eligible: true,
      minimumPercent: 75,
    });

    const invalid = await request(app).post('/api/india/student/import').send({ content: '' });
    expect(invalid.status).toBe(400);
  });

  it('persists imports, updates matching semester attendance and exposes timetable/history', async () => {
    const app = buildApp();
    const created = await request(app).post('/api/india/student/semester/courses').send({
      code: 'CS101',
      name: 'Data Structures',
      credits: 4,
      attendancePresent: 0,
      attendanceTotal: 0,
    });
    expect(created.status).toBe(201);
    const courseId = created.body.course.id;

    const imported = await request(app)
      .post('/api/india/student/import')
      .send({
        format: 'json',
        content: JSON.stringify({
          timetable: [
            {
              day: 'Mon',
              startTime: '09:00',
              endTime: '10:00',
              courseCode: 'CS101',
              courseName: 'Data Structures',
            },
          ],
          attendance: [{ courseCode: 'cs101', present: 34, total: 40 }],
        }),
      });
    expect(imported.status).toBe(200);
    expect(imported.body.result).toMatchObject({
      kind: 'mixed',
      importId: expect.any(String),
      historyId: expect.any(String),
      updatedCourseIds: [courseId],
      unmatchedAttendance: [],
    });
    expect(imported.body.result.updatedCourses[0]).toMatchObject({
      id: courseId,
      code: 'CS101',
      attendancePresent: 34,
      attendanceTotal: 40,
      attendancePercent: 85,
    });
    expect(imported.body.result.timetable[0]).toMatchObject({
      id: expect.any(String),
      day: 'Monday',
      courseCode: 'CS101',
    });
    expect(mockStore.records.some((r) => r.kind === 'india_timetable')).toBe(true);
    expect(mockStore.records.some((r) => r.kind === 'india_attendance')).toBe(true);
    expect(mockStore.records.some((r) => r.kind === 'india_student_import')).toBe(true);
    const courseRecord = mockStore.records.find((r) => r.id === courseId);
    expect(courseRecord.data).toMatchObject({ attendancePresent: 34, attendanceTotal: 40 });

    const courses = await request(app).get('/api/india/student/semester/courses');
    expect(courses.body.courses[0]).toMatchObject({
      id: courseId,
      attendancePresent: 34,
      attendanceTotal: 40,
    });
    const summary = await request(app).get('/api/india/student/semester/summary');
    expect(summary.body.summary.attendance).toMatchObject({ present: 34, total: 40, percent: 85 });

    const timetable = await request(app).get('/api/india/student/timetable');
    expect(timetable.status).toBe(200);
    const timetableEntry = timetable.body.entries.find(
      (entry) => entry.importId === imported.body.result.importId,
    );
    expect(timetableEntry).toMatchObject({
      day: 'Monday',
      courseCode: 'CS101',
      importId: imported.body.result.importId,
    });

    const history = await request(app).get('/api/india/student/import/history');
    expect(history.status).toBe(200);
    const historyEntry = history.body.history.find(
      (entry) => entry.id === imported.body.result.historyId,
    );
    expect(historyEntry).toMatchObject({
      id: imported.body.result.historyId,
      kind: 'mixed',
      timetableCount: 1,
      attendanceCount: 1,
      updatedCourseIds: [courseId],
    });
  });
});
