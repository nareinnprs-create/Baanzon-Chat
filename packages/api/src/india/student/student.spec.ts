import {
  buildAtsResume,
  buildCoverLetter,
  buildExamAnalytics,
  buildMockInterview,
  buildSemesterSummary,
  buildStudyPlan,
  computeMolarMass,
  convertUnits,
  engineeringBranchKey,
  evaluateExpression,
  ExpressionError,
  findCodingQuestion,
  generateCodingPractice,
  generateExamSet,
  generateLabReport,
  generateRevisionSet,
  generateVivaQuestions,
  getMedicalReference,
  getSeededMedicalCase,
  gradeExamAttempt,
  gradeMedicalAttempt,
  judgeCodingAnswer,
  listLabReportTemplates,
  listMedicalCases,
  normalizeCodingTrack,
  normalizeExam,
  normalizeMedicalCaseInput,
  normalizePlacementJob,
  normalizeSemesterCourse,
  parsePolynomial,
  polynomialToString,
  renderAtsResumeHtml,
  solveStemProblem,
} from './index';

const NOW = new Date('2026-12-22T09:00:00.000Z');

describe('B1 semester command center', () => {
  it('normalizes and validates courses', () => {
    const course = normalizeSemesterCourse({
      code: ' CS101 ',
      name: ' Data Structures ',
      credits: 4,
      attendancePresent: 30,
      attendanceTotal: 40,
      marks: 80,
      internalMarks: 80,
      backlog: 'false',
      examDate: '2026-12-27T09:00:00.000Z',
    });
    expect(course).toMatchObject({
      code: 'CS101',
      name: 'Data Structures',
      credits: 4,
      attendancePresent: 30,
      attendanceTotal: 40,
      backlog: false,
      examDate: '2026-12-27T09:00:00.000Z',
    });
    expect(() => normalizeSemesterCourse({ name: 'No code' })).toThrow('Course code is required');
    expect(() => normalizeSemesterCourse({ code: 'X' })).toThrow('Course name is required');
    const clamped = normalizeSemesterCourse({
      code: 'X',
      name: 'Y',
      attendancePresent: 50,
      attendanceTotal: 10,
      marks: 150,
    });
    expect(clamped.attendancePresent).toBe(10);
    expect(clamped.marks).toBe(100);
  });

  it('computes attendance safety, CGPA, backlog and exam countdown', () => {
    const courses = [
      {
        id: 'c1',
        ...normalizeSemesterCourse({
          code: 'CS101',
          name: 'DSA',
          credits: 4,
          attendancePresent: 30,
          attendanceTotal: 40,
          marks: 80,
          internalMarks: 80,
          examDate: '2026-12-27T09:00:00.000Z',
        }),
      },
      {
        id: 'c2',
        ...normalizeSemesterCourse({
          code: 'CS102',
          name: 'DBMS',
          credits: 2,
          attendancePresent: 10,
          attendanceTotal: 20,
          marks: 30,
          internalMarks: 40,
          backlog: true,
          examDate: '2027-01-11T09:00:00.000Z',
        }),
      },
    ];
    const summary = buildSemesterSummary(courses, { now: NOW });
    expect(summary.courseCount).toBe(2);
    expect(summary.totalCredits).toBe(6);
    expect(summary.attendance.percent).toBe(66.7);
    expect(summary.attendance.safeToSkipTotal).toBe(0);
    expect(summary.attendance.belowMinimumCount).toBe(1);
    const dbms = summary.attendance.courses.find((course) => course.code === 'CS102');
    expect(dbms?.classesNeededForMin).toBe(20);
    expect(summary.academics.cgpa).toBe(6);
    expect(summary.academics.backlogCount).toBe(1);
    expect(summary.academics.failedCount).toBe(1);
    expect(summary.examCountdown).toMatchObject({ code: 'CS101', daysLeft: 5 });
    expect(summary.studyLoad).toMatchObject({ examsWithin14Days: 1, level: 'moderate' });

    const safe = buildSemesterSummary(
      [
        {
          ...normalizeSemesterCourse({
            code: 'A',
            name: 'Safe',
            credits: 3,
            attendancePresent: 36,
            attendanceTotal: 40,
            marks: 70,
            internalMarks: 70,
          }),
        },
      ],
      { now: NOW },
    );
    expect(safe.attendance.courses[0].safeToSkip).toBe(8);
    expect(safe.attendance.courses[0].belowMinimum).toBe(false);
  });
});

describe('B2 exam prep engine', () => {
  it('normalizes exam aliases and rejects unsupported exams', () => {
    expect(normalizeExam('JEE Main')).toBe('jee');
    expect(normalizeExam('state-pcs')).toBe('state_pcs');
    expect(normalizeExam('finals')).toBe('finals');
    expect(() => normalizeExam('SAT')).toThrow('Unsupported exam');
  });

  it('generates deterministic MCQ sets with 4 options and explanations', () => {
    const first = generateExamSet({
      exam: 'JEE',
      subject: 'Physics',
      count: 5,
      negativeMarking: 0.25,
    });
    const second = generateExamSet({
      exam: 'jee',
      subject: 'physics',
      count: 5,
      negativeMarking: 0.25,
    });
    expect(first.questions).toHaveLength(5);
    expect(first.questions.map((q) => q.question)).toEqual(second.questions.map((q) => q.question));
    expect(first.generatedBy).toBe('mixed');
    for (const question of first.questions) {
      expect(question.options).toHaveLength(4);
      expect(question.answer).toBeGreaterThanOrEqual(0);
      expect(question.answer).toBeLessThan(4);
      expect(question.explanation.length).toBeGreaterThan(5);
      expect(['easy', 'medium', 'hard']).toContain(question.difficulty);
    }
    const upsc = generateExamSet({ exam: 'UPSC', subject: 'Polity', count: 2, negativeMarking: 0 });
    expect(upsc.generatedBy).toBe('bank');
    expect(upsc.negativeMarking).toBe(0);
    expect(upsc.questions.every((q) => q.subject === 'Polity')).toBe(true);
  });

  it('scores negative marking and builds analytics with weak topics', () => {
    const set = generateExamSet({ exam: 'NEET', subject: 'Biology', count: 3 });
    const result = gradeExamAttempt(set, [0, 1, 2], { now: NOW });
    expect(result.totalQuestions).toBe(3);
    expect(result.maxScore).toBe(3);
    expect(result.correct + result.wrong + result.unattempted).toBe(3);
    expect(result.negativeMarking).toBe(0.25);
    expect(result.score).toBeCloseTo(result.correct - result.wrong * 0.25, 2);
    expect(result.generatedAt).toBe(NOW.toISOString());

    const manualSet = {
      exam: 'jee' as const,
      subject: 'Physics',
      negativeMarking: 0.25,
      questions: [
        {
          id: 'q-1',
          question: 'Q1',
          options: ['a', 'b', 'c', 'd'],
          answer: 0,
          explanation: 'e1',
          difficulty: 'easy' as const,
          subject: 'Physics',
          topic: 'Kinematics',
          source: 'bank' as const,
        },
        {
          id: 'q-2',
          question: 'Q2',
          options: ['a', 'b', 'c', 'd'],
          answer: 1,
          explanation: 'e2',
          difficulty: 'easy' as const,
          subject: 'Physics',
          topic: 'Optics',
          source: 'bank' as const,
        },
      ],
    };
    const graded = gradeExamAttempt(manualSet, { 'q-1': 0, 'q-2': 2 }, { now: NOW });
    expect(graded.correct).toBe(1);
    expect(graded.wrong).toBe(1);
    expect(graded.score).toBe(0.75);
    expect(graded.accuracy).toBe(50);
    expect(graded.topicStats.Optics.wrong).toBe(1);

    const analytics = buildExamAnalytics([
      {
        id: 'a1',
        createdAt: '2026-12-20T09:00:00.000Z',
        exam: 'jee',
        subject: 'Physics',
        result: graded,
      },
      {
        id: 'a2',
        createdAt: '2026-12-21T09:00:00.000Z',
        exam: 'neet',
        subject: 'Biology',
        result: result,
      },
    ]);
    expect(analytics.totalAttempts).toBe(2);
    expect(analytics.recentAttempts[0].id).toBe('a2');
    expect(analytics.weakTopics.length).toBeGreaterThan(0);
    expect(analytics.byExam.map((entry) => entry.exam).sort()).toEqual(['jee', 'neet']);
    expect(analytics.studyPlan.focusTopics.length).toBeGreaterThan(0);
    expect(analytics.studyPlan.weeklySchedule).toHaveLength(7);
  });

  it('builds a deterministic study plan from weak topics and handles empty history', () => {
    const plan = buildStudyPlan({
      totalAttempts: 2,
      averageAccuracy: 50,
      weakTopics: [
        { topic: 'Optics', correct: 1, total: 4, accuracy: 25, weak: true },
        { topic: 'Kinematics', correct: 1, total: 2, accuracy: 50, weak: true },
        { topic: 'Thermodynamics', correct: 3, total: 4, accuracy: 75, weak: false },
      ],
    });
    expect(plan.focusTopics.map((item) => item.topic)).toEqual(['Optics', 'Kinematics']);
    expect(plan.focusTopics[0]).toMatchObject({
      priority: 'high',
      minutesPerDay: 45,
      accuracy: 25,
    });
    expect(plan.focusTopics[1]).toMatchObject({
      priority: 'medium',
      minutesPerDay: 30,
    });
    expect(plan.focusTopics[0].actions).toHaveLength(3);
    expect(plan.dailyMinutes).toBe(75);
    expect(plan.weeklySchedule.map((entry) => entry.day)).toEqual([
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
      'Sun',
    ]);
    expect(plan.weeklySchedule[0].focus).toContain('Optics');
    expect(plan.weeklySchedule[6].focus).toContain('Weekly review');
    expect(plan.notes.some((note) => note.includes('Optics'))).toBe(true);
    expect(plan.notes.some((note) => note.includes('50%'))).toBe(true);

    const empty = buildStudyPlan({ totalAttempts: 0, averageAccuracy: 0, weakTopics: [] });
    expect(empty.focusTopics).toEqual([]);
    expect(empty.dailyMinutes).toBe(0);
    expect(empty.weeklySchedule).toHaveLength(7);
    expect(empty.weeklySchedule.every((entry) => entry.minutes > 0)).toBe(true);
    expect(empty.notes[0]).toContain('diagnostic exam');
  });

  it('adds timed duration config and weak-topic revision sets', () => {
    const timed = generateExamSet({ exam: 'JEE', count: 4 });
    expect(timed.durationMinutes).toBe(12);
    expect(timed.negativeMarking).toBe(0.25);
    expect(timed.instructions[0]).toContain('12 minutes');
    const customTimed = generateExamSet({ exam: 'JEE', count: 4, durationMinutes: 45 });
    expect(customTimed.durationMinutes).toBe(45);
    expect(customTimed.instructions[0]).toContain('45 minutes');
    expect(generateExamSet({ exam: 'NEET', count: 2, durationMinutes: 9999 }).durationMinutes).toBe(
      300,
    );

    const analytics = {
      weakTopics: [
        { topic: 'Optics', correct: 3, total: 4, accuracy: 75, weak: false },
        { topic: 'Kinematics', correct: 1, total: 5, accuracy: 20, weak: true },
        { topic: 'Photoelectric Effect', correct: 0, total: 2, accuracy: 0, weak: true },
      ],
    };
    const first = generateRevisionSet({ exam: 'JEE', count: 3, analytics });
    const second = generateRevisionSet({ exam: 'JEE', count: 3, analytics });
    expect(first.focusTopics.map((entry) => entry.topic)).toEqual([
      'Photoelectric Effect',
      'Kinematics',
    ]);
    expect(first.questions).toHaveLength(3);
    expect(
      first.questions
        .slice(0, 2)
        .map((q) => q.topic)
        .sort(),
    ).toEqual(['Kinematics', 'Photoelectric Effect']);
    expect(first.questions.map((q) => q.question)).toEqual(second.questions.map((q) => q.question));
    expect(first.instructions.some((line) => line.includes('Revision focus'))).toBe(true);

    const diagnostic = generateRevisionSet({
      exam: 'JEE',
      count: 2,
      analytics: { weakTopics: [] },
    });
    expect(diagnostic.focusTopics).toEqual([]);
    expect(diagnostic.instructions.some((line) => line.includes('diagnostic'))).toBe(true);

    const explicit = generateRevisionSet({
      exam: 'JEE',
      count: 2,
      weakTopics: [{ topic: 'Kinematics', accuracy: 35 }],
    });
    expect(explicit.focusTopics).toEqual([{ topic: 'Kinematics', accuracy: 35 }]);
    expect(explicit.questions[0].topic).toBe('Kinematics');
  });
});

describe('B4 placement and internship hub', () => {
  it('normalizes job tracker entries and status aliases', () => {
    const job = normalizePlacementJob({
      company: ' Acme ',
      role: 'Software Engineer Intern',
      status: 'selected',
      deadline: '2027-01-15',
    });
    expect(job).toMatchObject({
      company: 'Acme',
      role: 'Software Engineer Intern',
      type: 'internship',
      status: 'offer',
      deadline: '2027-01-15T00:00:00.000Z',
    });
    expect(() => normalizePlacementJob({ company: 'Acme' })).toThrow('Role is required');
    expect(() => normalizePlacementJob({ role: 'Dev' })).toThrow('Company is required');
  });

  it('builds a structured ATS resume with score and improvements', () => {
    const resume = buildAtsResume({
      name: 'Asha Verma',
      targetRole: 'Software Engineer',
      skills: 'JavaScript, React, Node, SQL, Git',
      projects: [
        {
          title: 'Campus Marketplace',
          description: 'Built a React store that reduced page load time by 30% for 500 students.',
          tech: ['React', 'Node'],
        },
      ],
      experience: ['Built REST APIs as an intern at Acme'],
      education: ['B.Tech CSE, 2026'],
    });
    expect(resume.name).toBe('Asha Verma');
    expect(resume.skills).toEqual(['JavaScript', 'React', 'Node', 'SQL', 'Git']);
    expect(resume.projects).toHaveLength(1);
    expect(resume.ats.score).toBeGreaterThanOrEqual(70);
    expect(resume.ats.matchedKeywords).toContain('react');
    expect(resume.ats.improvements.length).toBeGreaterThan(0);
    expect(resume.summary).toContain('Asha Verma');
    expect(() => buildAtsResume({ skills: 'x' })).toThrow('Name is required');
  });

  it('exports an ATS-safe HTML resume and builds a cover letter', () => {
    const resume = buildAtsResume({
      name: 'Asha <Verma>',
      targetRole: 'Software Engineer',
      email: 'asha@example.com',
      phone: '+91 99999 00000',
      skills: ['React', 'Node', 'SQL'],
      projects: [
        {
          title: 'Campus Marketplace',
          description: 'Built a React store used by 500 students',
          tech: ['React', 'Node'],
        },
      ],
      experience: ['Intern at Acme Corp'],
      education: ['B.Tech CSE, 2026'],
    });
    const html = renderAtsResumeHtml(resume);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('<h1>Asha &lt;Verma&gt;</h1>');
    expect(html).not.toContain('<Verma>');
    expect(html).toContain('Campus Marketplace');
    expect(html).toContain('asha@example.com');
    expect(renderAtsResumeHtml(resume)).toBe(html);
    expect(() => renderAtsResumeHtml({ ...resume, name: '' })).toThrow('Name is required');

    const letter = buildCoverLetter(
      {
        name: 'Asha Verma',
        targetRole: 'Software Engineer',
        company: 'Acme Corp',
        skills: ['React', 'Node', 'SQL', 'Git', 'Testing'],
        projects: [
          {
            title: 'Campus Marketplace',
            description: 'Built a React store used by 500 students.',
            tech: ['React', 'Node'],
          },
        ],
        education: ['B.Tech CSE, 2026'],
      },
      { now: NOW },
    );
    const repeated = buildCoverLetter(
      {
        name: 'Asha Verma',
        targetRole: 'Software Engineer',
        company: 'Acme Corp',
        skills: ['React', 'Node', 'SQL', 'Git', 'Testing'],
        projects: [
          {
            title: 'Campus Marketplace',
            description: 'Built a React store used by 500 students.',
            tech: ['React', 'Node'],
          },
        ],
        education: ['B.Tech CSE, 2026'],
      },
      { now: NOW },
    );
    expect(letter).toEqual(repeated);
    expect(letter.date).toBe('2026-12-22');
    expect(letter.subject).toBe('Application for Software Engineer at Acme Corp');
    expect(letter.body[0]).toBe('Dear Hiring Manager,');
    expect(letter.body.join(' ')).toContain('Acme Corp');
    expect(letter.body.join(' ')).toContain('Campus Marketplace');
    expect(letter.body.join(' ')).toContain('React, Node, SQL');
    expect(letter.wordCount).toBeGreaterThan(40);
    expect(letter.tips.length).toBeGreaterThan(0);
    expect(() => buildCoverLetter({ name: 'Asha' })).toThrow('Company is required');
    expect(() => buildCoverLetter({ company: 'Acme' })).toThrow('Name is required');
  });

  it('builds deterministic role-specific mock interview questions', () => {
    const first = buildMockInterview({ role: 'Data Analyst', mode: 'mixed', count: 6 });
    const second = buildMockInterview({ role: 'Data Analyst', mode: 'mixed', count: 6 });
    expect(first.questions).toHaveLength(6);
    expect(first.questions.map((q) => q.id)).toEqual(second.questions.map((q) => q.id));
    expect(first.questions.some((q) => q.type === 'hr')).toBe(true);
    expect(first.questions.some((q) => q.type === 'technical')).toBe(true);
    expect(first.questions.every((q) => q.tips.length > 0 && q.modelAnswer.length > 0)).toBe(true);
    const hrOnly = buildMockInterview({ role: 'Software Engineer', mode: 'hr', count: 4 });
    expect(hrOnly.questions.every((q) => q.type === 'hr')).toBe(true);
    expect(() => buildMockInterview({})).toThrow('Role is required');
  });
});

describe('C1 clinical case and viva simulator', () => {
  it('lists seeded cases across all programmes and filters them', () => {
    const all = listMedicalCases();
    expect(all.length).toBeGreaterThanOrEqual(5);
    expect(new Set(all.map((item) => item.program))).toEqual(
      new Set(['MBBS', 'BDS', 'Nursing', 'Pharmacy', 'AYUSH']),
    );
    expect(listMedicalCases([], { program: 'Nursing' })).toHaveLength(1);
    expect(listMedicalCases([], { q: 'warfarin' })[0].id).toBe('pharmacy-warfarin');
    for (const item of all) {
      expect(item.disclaimers.length).toBeGreaterThan(0);
      expect(item.vivaQuestions.length).toBeGreaterThan(0);
    }
  });

  it('normalizes custom cases and grades viva attempts with explanations', () => {
    const custom = normalizeMedicalCaseInput({
      title: 'Community Acquired Pneumonia',
      program: 'bams',
      casePresentation: 'A 40-year-old with fever and productive cough.',
      vivaQuestions: ['What are the danger signs in pneumonia?'],
      management: ['Assess severity and start appropriate antibiotics'],
    });
    expect(custom.program).toBe('AYUSH');
    expect(custom.vivaQuestions).toHaveLength(1);
    expect(custom.disclaimers.length).toBeGreaterThan(0);
    expect(() => normalizeMedicalCaseInput({ program: 'MBBS' })).toThrow('Case title is required');

    const medicalCase = getSeededMedicalCase('mbbs-acs');
    expect(medicalCase).not.toBeNull();
    const answers = medicalCase!.vivaQuestions.map((question) => question.answer);
    const result = gradeMedicalAttempt(medicalCase!, answers);
    expect(result.percentage).toBe(100);
    expect(result.passed).toBe(true);
    expect(result.grade).toBe('A');
    expect(result.questions.every((question) => question.modelAnswer && question.explanation)).toBe(
      true,
    );
    expect(result.breakdown).toMatchObject({
      strong: 4,
      partial: 0,
      missed: 0,
      unanswered: 0,
      keyPointCoveragePercent: 100,
    });
    expect(result.breakdown.keyPointsMatched).toBe(result.breakdown.keyPointsTotal);
    expect(result.revisionFocus).toEqual([]);

    const partial = gradeMedicalAttempt(medicalCase!, ['contiguous ST elevation in V1 to V4']);
    expect(partial.questions[0].correct).toBe(true);
    expect(partial.questions[1].answer).toBe('');
    expect(partial.passed).toBe(false);
    expect(partial.disclaimers.length).toBeGreaterThan(0);
    expect(partial.breakdown).toMatchObject({
      strong: 1,
      partial: 0,
      missed: 0,
      unanswered: 3,
    });
    expect(partial.breakdown.keyPointCoveragePercent).toBeGreaterThan(0);
    expect(partial.breakdown.keyPointCoveragePercent).toBeLessThan(100);
    expect(partial.revisionFocus.length).toBeGreaterThan(0);
    const allMissing = partial.questions.flatMap((question) => question.missingKeywords);
    for (const keyword of partial.revisionFocus) {
      expect(allMissing).toContain(keyword);
    }

    const weak = gradeMedicalAttempt(medicalCase!, [
      'unrelated words',
      'unrelated words',
      'x',
      'y',
    ]);
    expect(weak.breakdown).toMatchObject({
      strong: 0,
      partial: 0,
      missed: 4,
      unanswered: 0,
      keyPointCoveragePercent: 0,
    });
  });

  it('returns cited reference summaries with study-use disclaimers', () => {
    const ref = getMedicalReference('tuberculosis');
    expect(ref.references.some((entry) => entry.id === 'ntep-tb')).toBe(true);
    expect(ref.disclaimers.join(' ')).toMatch(/not a medical diagnosis/i);
    expect(getMedicalReference('zzzznomatch').count).toBe(0);
  });
});

describe('D1 engineering lab, viva and STEM solver', () => {
  it('generates lab reports and viva questions', () => {
    const report = generateLabReport({ experiment: "Verification of Ohm's Law", branch: 'ECE' });
    expect(report.branch).toBe('Electronics & Communication Engineering');
    expect(report.apparatus.join(' ')).toMatch(/resistor/i);
    expect(report.theory).toMatch(/V = I/);
    expect(report.vivaQuestions.length).toBeGreaterThanOrEqual(3);
    expect(report.generatedBy).toBe('template');
    const custom = generateLabReport({
      experiment: 'Verification of Ohm’s law',
      aim: 'Custom aim',
    });
    expect(custom.aim).toBe('Custom aim');
    expect(custom.generatedBy).toBe('mixed');
    expect(() => generateLabReport({})).toThrow('Experiment is required');

    const viva = generateVivaQuestions({ topic: 'DBMS normalization', count: 5 });
    expect(viva.questions).toHaveLength(5);
    expect(viva.questions.some((question) => /3NF|ACID|primary key/i.test(question.question))).toBe(
      true,
    );
    const generic = generateVivaQuestions({ topic: 'Underwater Basket Weaving', count: 3 });
    expect(generic.questions).toHaveLength(3);
    expect(generic.questions[0].question).toContain('Underwater Basket Weaving');
    expect(() => generateVivaQuestions({})).toThrow('Topic or subject is required');
  });

  it('evaluates expressions and polynomials safely without eval', () => {
    expect(evaluateExpression('2 + 3 * 4')).toBe(14);
    expect(evaluateExpression('sqrt(16) + 2^3')).toBe(12);
    expect(evaluateExpression('sin(30)', { angleMode: 'deg' })).toBeCloseTo(0.5, 6);
    expect(evaluateExpression('2x + 1', { variables: { x: 3 } })).toBe(7);
    expect(() => evaluateExpression('unknownVar + 1')).toThrow(ExpressionError);
    expect(() => evaluateExpression('process.exit(1)')).toThrow(ExpressionError);
    expect(() => evaluateExpression('1/0')).toThrow('Division by zero');
    const poly = parsePolynomial('2x^2 - 3x + 5');
    expect(poly).toEqual([5, -3, 2]);
    expect(polynomialToString(poly!)).toBe('2x^2 - 3x + 5');
    expect(parsePolynomial('sin(x)')).toBeNull();
  });

  it('solves algebra, calculus, physics, chemistry and unit conversions deterministically', async () => {
    const linear = await solveStemProblem({ problem: 'solve 2x + 3 = 11' });
    expect(linear).toMatchObject({ subject: 'algebra', method: 'deterministic', answerNumeric: 4 });

    const quadratic = await solveStemProblem({ problem: 'solve x^2 - 5x + 6 = 0' });
    expect(quadratic.answer).toContain('3');
    expect(quadratic.answer).toContain('2');

    const derivative = await solveStemProblem({ problem: 'differentiate x^3 + 2x' });
    expect(derivative.subject).toBe('calculus');
    expect(derivative.answer).toBe('3x^2 + 2');

    const integral = await solveStemProblem({ problem: 'integrate 3x^2 + 2x dx' });
    expect(integral.subject).toBe('calculus');
    expect(integral.answer).toBe('x^3 + x^2 + C');

    const unit = await solveStemProblem({ problem: '5 km to m' });
    expect(unit).toMatchObject({ subject: 'unit_conversion', answerNumeric: 5000, unit: 'm' });

    const temp = await solveStemProblem({ problem: '100 celsius to fahrenheit' });
    expect(temp.answerNumeric).toBe(212);

    const physics = await solveStemProblem({
      problem: 'A force of 20 N acts on a mass of 5 kg. Find the acceleration.',
    });
    expect(physics.subject).toBe('physics');
    expect(physics.answerNumeric).toBe(4);
    expect(physics.unit).toBe('m/s²');

    const kinematics = await solveStemProblem({
      problem: 'u=5 m/s, a=2 m/s^2, t=3 s. Find final velocity.',
    });
    expect(kinematics.answerNumeric).toBe(11);
    expect(kinematics.unit).toBe('m/s');

    const ph = await solveStemProblem({ problem: 'Find the pH of 0.01 M HCl solution.' });
    expect(ph.subject).toBe('chemistry');
    expect(ph.answer).toBe('pH = 2');

    expect(computeMolarMass('H2SO4')).toBeCloseTo(98.072, 3);
    const molarMass = await solveStemProblem({ problem: 'What is the molar mass of H2SO4?' });
    expect(molarMass.answer).toContain('g/mol');
    expect(molarMass.answerNumeric).toBeCloseTo(98.072, 3);

    const llm = {
      complete: jest.fn().mockResolvedValue('Use dimensional analysis to derive the result.'),
    };
    const llmSolved = await solveStemProblem(
      {
        problem: 'Explain the Navier-Stokes existence and smoothness problem in physics.',
        subject: 'physics',
      },
      { llm },
    );
    expect(llmSolved.method).toBe('llm');
    expect(llmSolved.answer).toContain('dimensional analysis');

    const failingLlm = { complete: jest.fn().mockRejectedValue(new Error('gateway down')) };
    const fallback = await solveStemProblem(
      { problem: 'Some unparseable physics question about quarks', subject: 'physics' },
      { llm: failingLlm },
    );
    expect(fallback.method).toBe('fallback');
  });
});

describe('D2 coding practice generator', () => {
  it('generates deterministic practice sets with hints, approach and complexity', () => {
    const first = generateCodingPractice({ track: 'dsa', topic: 'hashing', count: 2 });
    const second = generateCodingPractice({ track: 'dsa', topic: 'hashing', count: 2 });
    expect(first.questions.length).toBeGreaterThan(0);
    expect(first.questions.map((q) => q.title)).toEqual(second.questions.map((q) => q.title));
    for (const question of first.questions) {
      expect(question.hints.length).toBeGreaterThan(0);
      expect(question.approach.length).toBeGreaterThan(10);
      expect(question.solutionOutline.length).toBeGreaterThan(10);
      expect(question.complexity.time.length).toBeGreaterThan(0);
    }
    const sql = generateCodingPractice({ track: 'sql', topic: 'window', count: 2 });
    expect(sql.questions.every((q) => q.tags.includes('sql'))).toBe(true);
    expect(sql.questions.some((q) => /Window|Rank|Running/i.test(q.title + q.topic))).toBe(true);
    expect(normalizeCodingTrack('data structures')).toBe('dsa');
    expect(() => generateCodingPractice({ track: 'quantum' })).toThrow('Unsupported track');
  });

  it('judges coding output deterministically across JSON, numeric, SQL and text forms', () => {
    expect(findCodingQuestion('two sum')?.title).toBe('Two Sum');
    const byTitle = judgeCodingAnswer({ questionTitle: 'Two Sum', actualOutput: '[0, 1]' });
    expect(byTitle.passed).toBe(true);
    expect(byTitle.question).toMatchObject({ title: 'Two Sum', track: 'dsa', topic: 'Hashing' });
    expect(byTitle.normalizedExpected).toBe('[0,1]');

    expect(
      judgeCodingAnswer({
        questionTitle: 'Two Sum',
        actualOutput: [0, 1],
      }).passed,
    ).toBe(true);
    expect(judgeCodingAnswer({ questionTitle: 'Two Sum', actualOutput: '[1,0]' }).passed).toBe(
      false,
    );

    expect(
      judgeCodingAnswer({
        expectedOutput: '[0,1]',
        actualOutput: '[0, 1]',
      }).passed,
    ).toBe(true);
    expect(
      judgeCodingAnswer({
        expectedOutput: { a: 1, b: [2, 3] },
        actualOutput: '{"b":[2,3],"a":1}',
      }).passed,
    ).toBe(true);
    expect(
      judgeCodingAnswer({ expectedOutput: '0.333333', actualOutput: '0.3333331' }).passed,
    ).toBe(true);
    expect(judgeCodingAnswer({ expectedOutput: '0.333333', actualOutput: '0.34' }).passed).toBe(
      false,
    );
    expect(
      judgeCodingAnswer({
        expectedOutput: '3 -> 2 -> 1 -> null',
        actualOutput: '3  ->  2 -> 1 -> null',
      }).passed,
    ).toBe(true);

    const sql = judgeCodingAnswer({
      track: 'sql',
      expectedOutput: 'SELECT email FROM Person GROUP BY email HAVING COUNT(*) > 1;',
      actualOutput: 'select  email\nfrom person group by email having count (*) > 1',
    });
    expect(sql.passed).toBe(true);
    expect(sql.normalizedActual).toBe('select email from person group by email having count(*)> 1');

    expect(() => judgeCodingAnswer({ actualOutput: '[0,1]' })).toThrow(
      'Expected output is required',
    );
    expect(() => judgeCodingAnswer({ expectedOutput: '[0,1]', actualOutput: undefined })).toThrow(
      'Actual output is required',
    );
    expect(() =>
      judgeCodingAnswer({ questionTitle: 'Two Sum', track: 'quantum', actualOutput: 'x' }),
    ).toThrow('Unsupported track');
  });
});

describe('D1 engineering depth: unit conversion and branch lab templates', () => {
  it('converts units deterministically with dimension checks', () => {
    expect(convertUnits('5', 'km', 'm')).toMatchObject({
      from: 'km',
      to: 'm',
      dimension: 'length',
      converted: 5000,
    });
    expect(convertUnits(100, 'celsius', 'fahrenheit').converted).toBe(212);
    expect(convertUnits(212, '°F', '°C').converted).toBe(100);
    expect(convertUnits(1, 'kwh', 'j').converted).toBe(3600000);
    expect(convertUnits(2, 'm/s', 'km/h').converted).toBeCloseTo(7.2, 6);
    expect(() => convertUnits('abc', 'm', 'km')).toThrow('finite numeric value');
    expect(() => convertUnits(1, 'kg', 'm')).toThrow('different dimensions');
    expect(() => convertUnits(1, 'parsec', 'm')).toThrow('Unknown unit');
    expect(() => convertUnits(1, '', 'm')).toThrow('Both from and to units are required');
  });

  it('lists lab report templates by branch and selects explicit templates', () => {
    expect(engineeringBranchKey('ECE')).toBe('ece');
    expect(engineeringBranchKey('Computer Science & Engineering')).toBe('cse');
    expect(engineeringBranchKey('Mechanical')).toBe('mech');
    expect(engineeringBranchKey('')).toBe('general');

    const civil = listLabReportTemplates('civil').map((template) => template.id);
    expect(civil).toContain('concrete-compressive-strength');
    expect(civil).toContain('youngs-modulus');
    expect(civil).not.toContain('programming-lab');

    const cse = listLabReportTemplates('CSE').map((template) => template.id);
    expect(cse).toEqual(expect.arrayContaining(['programming-lab', 'sql-dbms-lab']));
    expect(cse).not.toContain('concrete-compressive-strength');

    const ece = listLabReportTemplates('ece').map((template) => template.id);
    expect(ece).toEqual(expect.arrayContaining(['logic-gates', 'thevenin-norton']));

    expect(listLabReportTemplates().length).toBeGreaterThanOrEqual(10);
    expect(listLabReportTemplates('unknown branch').length).toBeGreaterThanOrEqual(10);

    const civilReport = generateLabReport({
      experiment: 'Concrete cube test',
      branch: 'Civil',
    });
    expect(civilReport.templateId).toBe('concrete-compressive-strength');
    expect(civilReport.branch).toBe('Civil Engineering');
    expect(civilReport.calculations.join(' ')).toMatch(/f_ck = P \/ A/);

    const explicit = generateLabReport({
      experiment: 'Lab exercise',
      templateId: 'thevenin-norton',
      branch: 'ECE',
    });
    expect(explicit.templateId).toBe('thevenin-norton');
    expect(explicit.aim).toMatch(/Thevenin/i);
    expect(explicit.apparatus.join(' ')).toMatch(/multimeter/i);

    const generic = generateLabReport({ experiment: 'Underwater basket weaving' });
    expect(generic.templateId).toBe('generic');
    expect(() => generateLabReport({ experiment: 'x', templateId: 'nope' })).toThrow(
      'Unknown lab template: nope',
    );
  });
});
