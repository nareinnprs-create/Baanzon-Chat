import { createIndiaStudentActionHandlers } from './indiaStudent';

interface MockRecord {
  id: string;
  user: string;
  kind: string;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

function makeStore() {
  const rows = new Map<string, MockRecord>();
  let seq = 0;
  const clone = (row: MockRecord): MockRecord => ({ ...row, data: { ...row.data } });
  const store = {
    async createIndiaRecord(userId: string, kind: string, data: Record<string, unknown>) {
      seq += 1;
      const id = `rec${seq}`;
      const stamp = `2026-12-25T00:00:${String(seq).padStart(2, '0')}.000Z`;
      const row: MockRecord = {
        id,
        user: userId,
        kind,
        data: { ...data },
        createdAt: stamp,
        updatedAt: stamp,
      };
      rows.set(id, row);
      return clone(row);
    },
    async listIndiaRecords(
      userId: string,
      kind: string,
      options: { limit?: number; filter?: Record<string, unknown> } = {},
    ) {
      let list = [...rows.values()].filter((r) => r.user === userId && r.kind === kind);
      if (options.filter) {
        list = list.filter((r) =>
          Object.entries(options.filter as Record<string, unknown>).every(
            ([key, value]) => r.data[key] === value,
          ),
        );
      }
      return list.slice(0, options.limit ?? 50).map(clone);
    },
    async getIndiaRecord(userId: string, kind: string, id: string) {
      const row = rows.get(id);
      return row && row.user === userId && row.kind === kind ? clone(row) : null;
    },
    async updateIndiaRecord(
      userId: string,
      kind: string,
      id: string,
      patch: Record<string, unknown>,
    ) {
      const row = rows.get(id);
      if (!row || row.user !== userId || row.kind !== kind) return null;
      row.data = { ...row.data, ...patch };
      return clone(row);
    },
    async deleteIndiaRecord(userId: string, kind: string, id: string) {
      const row = rows.get(id);
      if (!row || row.user !== userId || row.kind !== kind) return false;
      rows.delete(id);
      return true;
    },
  };
  return { store, rows };
}

function makeHarness() {
  const { store, rows } = makeStore();
  const handlers = createIndiaStudentActionHandlers({ db: store });
  const call = (tool: string, input: Record<string, unknown>) =>
    handlers[tool](input, { userId: 'u1' });
  return { store, rows, handlers, call };
}

describe('createIndiaStudentActionHandlers', () => {
  describe('student_actions', () => {
    it('adds, lists, updates, summarizes and deletes courses', async () => {
      const { call } = makeHarness();

      const added1 = await call('student_actions', {
        action: 'course_add',
        code: 'CS101',
        name: 'Data Structures',
        credits: 4,
        attendancePresent: 40,
        attendanceTotal: 50,
        marks: 80,
        internalMarks: 90,
      });
      expect(added1.ok).toBe(true);
      expect(added1.url).toBe('/student');
      expect(added1.summary).toContain('CS101');
      const courseId = (added1.data as any).course.id;
      expect(courseId).toBeTruthy();

      const added2 = await call('student_actions', {
        action: 'course_add',
        code: 'CS102',
        name: 'Algorithms',
        credits: 4,
        attendancePresent: 10,
        attendanceTotal: 20,
        marks: 70,
        internalMarks: 70,
      });
      expect(added2.ok).toBe(true);

      const listed = await call('student_actions', { action: 'course_list' });
      expect(listed.ok).toBe(true);
      expect((listed.data as any).courses).toHaveLength(2);
      expect(listed.summary).toContain('2 course');

      const updated = await call('student_actions', {
        action: 'course_update',
        courseId,
        patch: { marks: 95 },
      });
      expect(updated.ok).toBe(true);
      expect((updated.data as any).course).toMatchObject({
        id: courseId,
        code: 'CS101',
        name: 'Data Structures',
        marks: 95,
        credits: 4,
      });

      const summary = await call('student_actions', { action: 'semester_summary' });
      expect(summary.ok).toBe(true);
      const semester = (summary.data as any).summary;
      expect(semester.courseCount).toBe(2);
      expect(semester.attendance.percent).toBeCloseTo(71.4, 1);
      expect(semester.academics.cgpa).toBeGreaterThan(0);
      expect(summary.summary).toContain('71.4%');
      expect(summary.summary).toContain(`CGPA ${semester.academics.cgpa}`);

      const deleted = await call('student_actions', { action: 'course_delete', courseId });
      expect(deleted.ok).toBe(true);
      const afterDelete = await call('student_actions', { action: 'course_list' });
      expect((afterDelete.data as any).courses).toHaveLength(1);

      const missingDelete = await call('student_actions', {
        action: 'course_delete',
        courseId: 'ghost',
      });
      expect(missingDelete).toMatchObject({ ok: false, code: 'NOT_FOUND' });
      expect(missingDelete.summary).toContain('not found');

      const invalid = await call('student_actions', { action: 'course_add', name: 'No Code' });
      expect(invalid).toMatchObject({ ok: false, code: 'VALIDATION' });
      expect(invalid.summary).toBe('Course code is required');
    });

    it('generates, attempts and analyzes exams', async () => {
      const { call } = makeHarness();

      const generated = await call('student_actions', {
        action: 'exam_generate',
        exam: 'jee',
        subject: 'physics',
        count: 2,
      });
      expect(generated.ok).toBe(true);
      expect(generated.url).toBe('/student');
      expect(generated.summary).toContain('2 questions');
      const set = (generated.data as any).set;
      expect(set.id).toBeTruthy();
      expect(set.questions).toHaveLength(2);

      const listed = await call('student_actions', { action: 'exam_list' });
      expect(listed.ok).toBe(true);
      expect((listed.data as any).sets).toHaveLength(1);

      const answers: Record<string, number> = {};
      for (const question of set.questions) answers[question.id] = question.answer;

      const attempt = await call('student_actions', {
        action: 'exam_attempt',
        setId: set.id,
        answers,
      });
      expect(attempt.ok).toBe(true);
      const result = (attempt.data as any).result;
      expect(result.correct).toBe(2);
      expect(result.percentage).toBe(100);
      expect(attempt.summary).toContain('Score 2/2');
      expect((attempt.data as any).attempt).toMatchObject({
        setId: set.id,
        exam: 'jee',
        subject: 'physics',
      });

      const missing = await call('student_actions', {
        action: 'exam_attempt',
        setId: 'ghost',
        answers: {},
      });
      expect(missing).toMatchObject({ ok: false, code: 'NOT_FOUND' });

      const analytics = await call('student_actions', { action: 'exam_analytics' });
      expect(analytics.ok).toBe(true);
      expect((analytics.data as any).analytics.totalAttempts).toBe(1);
      expect((analytics.data as any).analytics.averageAccuracy).toBe(100);
      expect(analytics.summary).toContain('Attempts: 1');

      const revision = await call('student_actions', {
        action: 'exam_revision',
        exam: 'jee',
        count: 2,
        weakTopics: ['Kinematics'],
      });
      expect(revision.ok).toBe(true);
      expect(revision.url).toBe('/student');
      expect((revision.data as any).focusTopics).toEqual([{ topic: 'Kinematics', accuracy: null }]);
      expect((revision.data as any).set).toMatchObject({
        exam: 'jee',
        durationMinutes: 6,
        focusTopics: [{ topic: 'Kinematics', accuracy: null }],
      });
      expect((revision.data as any).set.id).toBeTruthy();
      expect((revision.data as any).set.questions[0].topic).toBe('Kinematics');
      expect(revision.summary).toContain('Kinematics');
      expect(revision.summary).toContain('min');

      const setsAfterRevision = await call('student_actions', { action: 'exam_list' });
      expect((setsAfterRevision.data as any).sets).toHaveLength(2);
    });

    it('tracks jobs, builds resumes and mock interviews', async () => {
      const { call } = makeHarness();

      const added = await call('student_actions', {
        action: 'job_add',
        company: 'Acme Corp',
        role: 'Software Engineer',
        location: 'Bengaluru',
      });
      expect(added.ok).toBe(true);
      expect(added.summary).toContain('Acme Corp');
      const job = (added.data as any).job;
      expect(job).toMatchObject({
        company: 'Acme Corp',
        role: 'Software Engineer',
        status: 'saved',
      });

      const listed = await call('student_actions', { action: 'job_list' });
      expect((listed.data as any).jobs).toHaveLength(1);

      const updated = await call('student_actions', {
        action: 'job_update',
        jobId: job.id,
        patch: { status: 'applied' },
      });
      expect(updated.ok).toBe(true);
      expect((updated.data as any).job).toMatchObject({
        company: 'Acme Corp',
        role: 'Software Engineer',
        status: 'applied',
      });

      const missingUpdate = await call('student_actions', {
        action: 'job_update',
        jobId: 'ghost',
        patch: { status: 'applied' },
      });
      expect(missingUpdate).toMatchObject({ ok: false, code: 'NOT_FOUND' });

      const resume = await call('student_actions', {
        action: 'resume_build',
        name: 'Asha Rao',
        targetRole: 'Software Engineer',
        skills: ['JavaScript', 'React', 'Node', 'SQL', 'Git'],
        projects: [
          {
            title: 'Campus App',
            description: 'Built a React app used by 500 students',
            tech: ['React', 'Node'],
          },
        ],
        experience: ['Intern at Acme Corp'],
        education: ['B.Tech Computer Science'],
      });
      expect(resume.ok).toBe(true);
      expect(resume.summary).toContain('ATS score');
      expect((resume.data as any).resume.ats.score).toBeGreaterThan(0);

      const invalidResume = await call('student_actions', { action: 'resume_build' });
      expect(invalidResume).toMatchObject({ ok: false, code: 'VALIDATION' });
      expect(invalidResume.summary).toBe('Name is required');

      const mock = await call('student_actions', {
        action: 'mock_interview',
        role: 'Software Engineer',
        count: 5,
      });
      expect(mock.ok).toBe(true);
      expect((mock.data as any).interview.questions).toHaveLength(5);
      expect(mock.summary).toContain('5');

      const exported = await call('student_actions', {
        action: 'resume_export',
        name: 'Asha Rao',
        targetRole: 'Software Engineer',
        email: 'asha@example.com',
        skills: ['JavaScript', 'React', 'Node', 'SQL', 'Git'],
        projects: ['Built a React app used by 500 students'],
      });
      expect(exported.ok).toBe(true);
      expect(exported.url).toBe('/student');
      expect(exported.summary).toContain('Asha Rao');
      expect((exported.data as any).format).toBe('html');
      expect((exported.data as any).filename).toBe('asha-rao-ats-resume.html');
      expect((exported.data as any).html).toContain('<!doctype html>');
      expect((exported.data as any).html).toContain('Asha Rao');

      const exportedFromResume = await call('student_actions', {
        action: 'resume_export',
        resume: (resume.data as any).resume,
      });
      expect(exportedFromResume.ok).toBe(true);
      expect((exportedFromResume.data as any).html).toContain('Campus App');

      const invalidExport = await call('student_actions', { action: 'resume_export' });
      expect(invalidExport).toMatchObject({ ok: false, code: 'VALIDATION' });
      expect(invalidExport.summary).toBe('Name is required');

      const coverLetter = await call('student_actions', {
        action: 'cover_letter',
        name: 'Asha Rao',
        targetRole: 'Software Engineer',
        company: 'Acme Corp',
        skills: ['JavaScript', 'React', 'Node', 'SQL', 'Git'],
        projects: ['Built a React app used by 500 students'],
      });
      expect(coverLetter.ok).toBe(true);
      expect(coverLetter.summary).toContain('Software Engineer');
      expect(coverLetter.summary).toContain('Acme Corp');
      expect((coverLetter.data as any).coverLetter.subject).toBe(
        'Application for Software Engineer at Acme Corp',
      );
      expect((coverLetter.data as any).coverLetter.body.join(' ')).toContain('Asha Rao');

      const invalidCover = await call('student_actions', {
        action: 'cover_letter',
        name: 'Asha Rao',
      });
      expect(invalidCover).toMatchObject({ ok: false, code: 'VALIDATION' });
      expect(invalidCover.summary).toBe('Company is required');
    });
  });

  describe('medical_actions', () => {
    it('lists seeded and custom cases, then adds a custom case', async () => {
      const { call } = makeHarness();

      const all = await call('medical_actions', { action: 'cases' });
      expect(all.ok).toBe(true);
      expect(all.url).toBe('/medical');
      expect((all.data as any).cases.length).toBeGreaterThanOrEqual(5);
      expect(all.summary).toContain('medical case');

      const bds = await call('medical_actions', { action: 'cases', program: 'bds' });
      expect((bds.data as any).cases.length).toBeGreaterThan(0);
      expect((bds.data as any).cases.every((c: any) => c.program === 'BDS')).toBe(true);

      const added = await call('medical_actions', {
        action: 'case_add',
        title: 'Acute Febrile Illness',
        program: 'MBBS',
        casePresentation: 'A 25-year-old with high fever and chills for 3 days.',
        vivaQuestions: [
          {
            question: 'Define fever.',
            answer: 'Elevated body temperature above normal.',
            keywords: ['elevated', 'temperature'],
          },
        ],
      });
      expect(added.ok).toBe(true);
      expect(added.summary).toContain('Acute Febrile Illness');
      const customId = (added.data as any).case.id;
      expect(customId).toBeTruthy();

      const search = await call('medical_actions', { action: 'cases', q: 'Febrile' });
      expect((search.data as any).cases.map((c: any) => c.id)).toContain(customId);
    });

    it('starts and grades a viva for seeded and custom cases', async () => {
      const { call, rows } = makeHarness();

      const started = await call('medical_actions', {
        action: 'viva_start',
        caseId: 'mbbs-acs',
      });
      expect(started.ok).toBe(true);
      expect((started.data as any).case.id).toBe('mbbs-acs');
      const questions = (started.data as any).questions;
      expect(questions).toHaveLength(4);
      expect(started.summary).toContain('4 viva questions');

      const answers = questions.map((question: any) => question.keywords.join(' '));
      const graded = await call('medical_actions', {
        action: 'viva_grade',
        caseId: 'mbbs-acs',
        answers,
      });
      expect(graded.ok).toBe(true);
      expect((graded.data as any).result.percentage).toBe(100);
      expect((graded.data as any).result.passed).toBe(true);
      expect((graded.data as any).attempt).toMatchObject({
        recordType: 'attempt',
        caseId: 'mbbs-acs',
      });
      expect(graded.summary).toContain('100%');
      expect((graded.data as any).result.breakdown).toMatchObject({
        strong: 4,
        unanswered: 0,
        keyPointCoveragePercent: 100,
      });
      expect((graded.data as any).result.revisionFocus).toEqual([]);

      const attempts = [...rows.values()].filter(
        (row) => row.kind === 'india_medical_attempt' && row.data.recordType === 'attempt',
      );
      expect(attempts).toHaveLength(1);

      const missing = await call('medical_actions', {
        action: 'viva_start',
        caseId: 'ghost',
      });
      expect(missing).toMatchObject({ ok: false, code: 'NOT_FOUND' });

      const missingGrade = await call('medical_actions', {
        action: 'viva_grade',
        caseId: 'ghost',
        answers: [],
      });
      expect(missingGrade).toMatchObject({ ok: false, code: 'NOT_FOUND' });

      const added = await call('medical_actions', {
        action: 'case_add',
        title: 'Custom Viva Case',
        casePresentation: 'A patient with fever.',
        vivaQuestions: [
          {
            question: 'Define fever.',
            answer: 'Elevated body temperature.',
            keywords: ['elevated', 'temperature'],
          },
        ],
      });
      const customId = (added.data as any).case.id;
      const customStart = await call('medical_actions', {
        action: 'viva_start',
        caseId: customId,
      });
      expect(customStart.ok).toBe(true);
      expect((customStart.data as any).questions).toHaveLength(1);
      const customGrade = await call('medical_actions', {
        action: 'viva_grade',
        caseId: customId,
        answers: ['elevated temperature'],
      });
      expect(customGrade.ok).toBe(true);
      expect((customGrade.data as any).result.percentage).toBe(100);
    });

    it('searches medical references', async () => {
      const { call } = makeHarness();

      const all = await call('medical_actions', { action: 'reference' });
      expect(all.ok).toBe(true);
      expect(all.url).toBe('/medical');
      expect((all.data as any).references.length).toBeGreaterThanOrEqual(8);
      expect(all.summary).toContain('medical reference');

      const filtered = await call('medical_actions', { action: 'reference', q: 'diabetes' });
      expect(filtered.ok).toBe(true);
      expect((filtered.data as any).references.map((r: any) => r.id)).toContain('icmr-diabetes');
      expect(filtered.summary).toContain('diabetes');
    });
  });

  describe('engineering_actions', () => {
    it('generates lab reports and viva questions', async () => {
      const { call } = makeHarness();

      const report = await call('engineering_actions', {
        action: 'lab_report',
        experiment: "Ohm's law",
        branch: 'ece',
      });
      expect(report.ok).toBe(true);
      expect(report.url).toBe('/engineering');
      expect((report.data as any).report.title).toBe("Ohm's law");
      expect((report.data as any).report.branch).toBe('Electronics & Communication Engineering');
      expect(report.summary).toContain('Lab report');

      const invalidReport = await call('engineering_actions', { action: 'lab_report' });
      expect(invalidReport).toMatchObject({ ok: false, code: 'VALIDATION' });
      expect(invalidReport.summary).toBe('Experiment is required');

      const viva = await call('engineering_actions', {
        action: 'viva',
        subject: 'DBMS',
        count: 3,
      });
      expect(viva.ok).toBe(true);
      expect((viva.data as any).viva.questions).toHaveLength(3);
      expect(viva.summary).toContain('3 viva questions');
    });

    it('solves a STEM problem deterministically', async () => {
      const { call } = makeHarness();

      const solved = await call('engineering_actions', {
        action: 'solve',
        problem: 'solve 2x + 4 = 10',
      });
      expect(solved.ok).toBe(true);
      expect((solved.data as any).solution.answer).toBe('x = 3');
      expect((solved.data as any).solution.method).toBe('deterministic');
      expect(solved.summary).toContain('x = 3');
    });

    it('generates and lists coding practice sets', async () => {
      const { call } = makeHarness();

      const generated = await call('engineering_actions', {
        action: 'coding_practice',
        track: 'dsa',
        difficulty: 'easy',
        count: 2,
      });
      expect(generated.ok).toBe(true);
      expect(generated.summary).toContain('2 dsa coding questions');
      const practice = (generated.data as any).practice;
      expect(practice.id).toBeTruthy();
      expect(practice.questions).toHaveLength(2);

      const listed = await call('engineering_actions', { action: 'coding_list' });
      expect(listed.ok).toBe(true);
      expect((listed.data as any).practices).toHaveLength(1);

      const invalid = await call('engineering_actions', {
        action: 'coding_practice',
        track: 'nope',
      });
      expect(invalid).toMatchObject({ ok: false, code: 'VALIDATION' });
    });

    it('judges coding output, converts units and lists branch lab templates', async () => {
      const { call } = makeHarness();

      const passed = await call('engineering_actions', {
        action: 'coding_judge',
        questionTitle: 'Two Sum',
        actualOutput: '[0, 1]',
      });
      expect(passed.ok).toBe(true);
      expect(passed.summary).toContain('Passed');
      expect((passed.data as any).result).toMatchObject({ passed: true });

      const failed = await call('engineering_actions', {
        action: 'coding_judge',
        questionTitle: 'Two Sum',
        actualOutput: '[1, 0]',
      });
      expect(failed.ok).toBe(true);
      expect(failed.summary).toContain('Not yet');
      expect((failed.data as any).result.passed).toBe(false);

      const missingExpected = await call('engineering_actions', {
        action: 'coding_judge',
        actualOutput: '[0,1]',
      });
      expect(missingExpected).toMatchObject({ ok: false, code: 'VALIDATION' });

      const converted = await call('engineering_actions', {
        action: 'convert_units',
        value: 5,
        fromUnit: 'km',
        toUnit: 'm',
      });
      expect(converted.ok).toBe(true);
      expect(converted.summary).toBe('5 km = 5000 m');
      expect((converted.data as any).conversion).toMatchObject({
        dimension: 'length',
        converted: 5000,
      });

      const badConvert = await call('engineering_actions', {
        action: 'convert_units',
        value: 5,
        fromUnit: 'kg',
        toUnit: 'm',
      });
      expect(badConvert).toMatchObject({ ok: false, code: 'VALIDATION' });

      const templates = await call('engineering_actions', {
        action: 'lab_templates',
        branch: 'civil',
      });
      expect(templates.ok).toBe(true);
      expect(templates.summary).toContain('Civil Engineering');
      expect(
        (templates.data as any).templates.some(
          (template: { id: string }) => template.id === 'concrete-compressive-strength',
        ),
      ).toBe(true);

      const explicitReport = await call('engineering_actions', {
        action: 'lab_report',
        experiment: 'Lab exercise',
        templateId: 'thevenin-norton',
      });
      expect(explicitReport.ok).toBe(true);
      expect((explicitReport.data as any).report.templateId).toBe('thevenin-norton');
    });
  });

  it('returns VALIDATION for unknown actions on every tool', async () => {
    const { handlers } = makeHarness();
    for (const tool of ['student_actions', 'medical_actions', 'engineering_actions']) {
      const result = await handlers[tool]({ action: 'nope' }, { userId: 'u1' });
      expect(result).toMatchObject({ ok: false, code: 'VALIDATION' });
      expect(result.summary).toContain('Unknown action');
    }
  });
});
