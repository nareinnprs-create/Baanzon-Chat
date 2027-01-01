const express = require('express');
const {
  MEDICAL_DISCLAIMERS,
  buildAtsResume,
  buildExamAnalytics,
  buildMockInterview,
  buildSemesterSummary,
  computePresetCgpa,
  convertUnits,
  createIndiaCreditEnforcement,
  evaluatePresetAttendance,
  createDeepResearchLlm,
  generateCodingPractice,
  generateExamSet,
  generateLabReport,
  generateVivaQuestions,
  getMedicalCaseById,
  getMedicalReference,
  getSeededMedicalCase,
  gradeExamAttempt,
  gradeMedicalAttempt,
  judgeCodingAnswer,
  listLabReportTemplates,
  listMedicalCases,
  listStudentAttendance,
  listStudentImportHistory,
  listStudentTimetable,
  listUniversityPresets,
  normalizeMedicalCaseInput,
  normalizePlacementJob,
  normalizeSemesterCourse,
  parseStudentImport,
  persistStudentImport,
  runIndiaCreditedAction,
  solveStemProblem,
} = require('@librechat/api');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const configMiddleware = require('~/server/middleware/config/app');
const { resolveModelChain } = require('~/server/services/billing/modelRouter');
const db = require('~/models');

const router = express.Router();

/**
 * Student / Medical / Engineering group for the India-first packs.
 * Pure deterministic logic lives in packages/api/src/india/student; this file
 * only wires auth, persistence through the generic India record store, and the
 * optional Opraiz LLM fallback for STEM solving.
 */
const llmBaseUrl = process.env.OPRAIZ_BASEURL;
const llmApiKey = process.env.OPRAIZ_API_KEY;
const llm =
  llmBaseUrl && llmApiKey
    ? createDeepResearchLlm({
        baseUrl: llmBaseUrl,
        apiKey: llmApiKey,
        model: process.env.STUDENT_MODEL || resolveModelChain('lite', 'baanzon-intelligence')[0],
      })
    : undefined;

const KINDS = {
  course: 'india_course',
  examSet: 'india_exam_set',
  examAttempt: 'india_exam_attempt',
  job: 'india_job',
  medical: 'india_medical_attempt',
  coding: 'india_coding_practice',
};

function resolveUserId(req) {
  const user = req.user;
  if (!user) return null;
  return (user._id && user._id.toString()) || user.id || null;
}

function withId(record) {
  return { id: record.id, ...record.data };
}

function customCaseFromRecord(record) {
  const { recordType: _recordType, ...data } = record.data || {};
  return { id: record.id, ...data };
}

const route = (handler) => async (req, res) => {
  try {
    await handler(req, res);
  } catch (error) {
    const status = error && error.status ? error.status : 400;
    res.status(status).json({ error: error && error.message ? error.message : 'Request failed' });
  }
};

const requestIndiaConfig = (req) => req.config?.india ?? req.config?.config?.india;

const credited = (req, action, metadata, execute) =>
  runIndiaCreditedAction({
    db,
    userId: req.indiaUserId,
    action,
    metadata,
    config: requestIndiaConfig(req),
    enforcement: createIndiaCreditEnforcement({
      db,
      env: process.env,
      config: requestIndiaConfig(req),
    }),
    execute,
  });

router.use(requireJwtAuth, configMiddleware);
router.use((req, res, next) => {
  const userId = resolveUserId(req);
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  req.indiaUserId = userId;
  return next();
});

// ---------------- B1: Semester Command Center ----------------
router.get(
  '/student/semester/courses',
  route(async (req, res) => {
    const records = await db.listIndiaRecords(req.indiaUserId, KINDS.course, { limit: 200 });
    res.json({ courses: records.map(withId) });
  }),
);

router.post(
  '/student/semester/courses',
  route(async (req, res) => {
    const course = normalizeSemesterCourse(req.body || {});
    const record = await db.createIndiaRecord(req.indiaUserId, KINDS.course, course);
    res.status(201).json({ course: withId(record) });
  }),
);

router.patch(
  '/student/semester/courses/:id',
  route(async (req, res) => {
    const existing = await db.getIndiaRecord(req.indiaUserId, KINDS.course, req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Course not found' });
    }
    const course = normalizeSemesterCourse({ ...existing.data, ...(req.body || {}) });
    const record = await db.updateIndiaRecord(req.indiaUserId, KINDS.course, req.params.id, course);
    if (!record) {
      return res.status(404).json({ error: 'Course not found' });
    }
    return res.json({ course: withId(record) });
  }),
);

router.delete(
  '/student/semester/courses/:id',
  route(async (req, res) => {
    const deleted = await db.deleteIndiaRecord(req.indiaUserId, KINDS.course, req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Course not found' });
    }
    return res.json({ ok: true });
  }),
);

router.get(
  '/student/semester/summary',
  route(async (req, res) => {
    const records = await db.listIndiaRecords(req.indiaUserId, KINDS.course, { limit: 200 });
    const summary = buildSemesterSummary(records.map(withId));
    res.json({ summary });
  }),
);

// ---------------- B2: Exam Prep Engine ----------------
router.post(
  '/student/exam-prep/generate',
  route(async (req, res) => {
    const payload = await credited(
      req,
      'student.exam.generate',
      { exam: req.body?.exam, subject: req.body?.subject },
      async () => {
        const set = generateExamSet(req.body || {});
        const record = await db.createIndiaRecord(req.indiaUserId, KINDS.examSet, set);
        return { set: withId(record) };
      },
    );
    res.status(201).json(payload);
  }),
);

router.get(
  '/student/exam-prep/analytics',
  route(async (req, res) => {
    const records = await db.listIndiaRecords(req.indiaUserId, KINDS.examAttempt, { limit: 200 });
    const attempts = records.map((record) => ({
      id: record.id,
      createdAt: record.createdAt,
      ...record.data,
    }));
    res.json({ analytics: buildExamAnalytics(attempts) });
  }),
);

router.get(
  '/student/exam-prep',
  route(async (req, res) => {
    const records = await db.listIndiaRecords(req.indiaUserId, KINDS.examSet, { limit: 100 });
    res.json({ sets: records.map(withId) });
  }),
);

router.post(
  '/student/exam-prep/:id/attempt',
  route(async (req, res) => {
    const setRecord = await db.getIndiaRecord(req.indiaUserId, KINDS.examSet, req.params.id);
    if (!setRecord) {
      return res.status(404).json({ error: 'Exam set not found' });
    }
    const payload = await credited(
      req,
      'student.exam.attempt',
      { setId: setRecord.id },
      async () => {
        const result = gradeExamAttempt(setRecord.data, (req.body || {}).answers);
        const attemptRecord = await db.createIndiaRecord(req.indiaUserId, KINDS.examAttempt, {
          setId: setRecord.id,
          exam: setRecord.data.exam,
          subject: setRecord.data.subject,
          result,
        });
        return {
          attempt: withId(attemptRecord),
          result,
        };
      },
    );
    return res.status(201).json(payload);
  }),
);

// ---------------- B4: Placement & Internship Hub ----------------
router.get(
  '/student/placement/jobs',
  route(async (req, res) => {
    const records = await db.listIndiaRecords(req.indiaUserId, KINDS.job, { limit: 200 });
    res.json({ jobs: records.map(withId) });
  }),
);

router.post(
  '/student/placement/jobs',
  route(async (req, res) => {
    const job = normalizePlacementJob(req.body || {});
    const record = await db.createIndiaRecord(req.indiaUserId, KINDS.job, job);
    res.status(201).json({ job: withId(record) });
  }),
);

router.patch(
  '/student/placement/jobs/:id',
  route(async (req, res) => {
    const existing = await db.getIndiaRecord(req.indiaUserId, KINDS.job, req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Job not found' });
    }
    const job = normalizePlacementJob({ ...existing.data, ...(req.body || {}) });
    const record = await db.updateIndiaRecord(req.indiaUserId, KINDS.job, req.params.id, job);
    if (!record) {
      return res.status(404).json({ error: 'Job not found' });
    }
    return res.json({ job: withId(record) });
  }),
);

router.post(
  '/student/placement/resume',
  route(async (req, res) => {
    const payload = await credited(req, 'student.placement.resume', {}, async () => ({
      resume: buildAtsResume(req.body || {}),
    }));
    res.json(payload);
  }),
);

router.post(
  '/student/placement/mock-interview',
  route(async (req, res) => {
    const payload = await credited(req, 'student.placement.mock_interview', {}, async () => ({
      interview: buildMockInterview(req.body || {}),
    }));
    res.json(payload);
  }),
);

// ---------------- C1: Clinical Case & Viva Simulator ----------------
router.get(
  '/student/medical/cases',
  route(async (req, res) => {
    const records = await db.listIndiaRecords(req.indiaUserId, KINDS.medical, {
      filter: { recordType: 'case' },
      limit: 200,
    });
    const customCases = records.map(customCaseFromRecord);
    const cases = listMedicalCases(customCases, {
      program: req.query.program,
      q: req.query.q,
    });
    res.json({ cases, count: cases.length, disclaimers: MEDICAL_DISCLAIMERS });
  }),
);

router.post(
  '/student/medical/cases',
  route(async (req, res) => {
    const normalized = normalizeMedicalCaseInput(req.body || {});
    const record = await db.createIndiaRecord(req.indiaUserId, KINDS.medical, {
      recordType: 'case',
      ...normalized,
    });
    res.status(201).json({ case: { id: record.id, ...normalized } });
  }),
);

router.post(
  '/student/medical/cases/:id/attempt',
  route(async (req, res) => {
    let medicalCase = getSeededMedicalCase(req.params.id);
    if (!medicalCase) {
      const records = await db.listIndiaRecords(req.indiaUserId, KINDS.medical, {
        filter: { recordType: 'case' },
        limit: 200,
      });
      medicalCase = getMedicalCaseById(req.params.id, records.map(customCaseFromRecord));
    }
    if (!medicalCase) {
      return res.status(404).json({ error: 'Medical case not found' });
    }
    const payload = await credited(
      req,
      'student.medical.attempt',
      { caseId: medicalCase.id, program: medicalCase.program },
      async () => {
        const result = gradeMedicalAttempt(medicalCase, (req.body || {}).answers);
        const attemptRecord = await db.createIndiaRecord(req.indiaUserId, KINDS.medical, {
          recordType: 'attempt',
          caseId: medicalCase.id,
          program: medicalCase.program,
          title: medicalCase.title,
          result,
        });
        return {
          attempt: withId(attemptRecord),
          result,
        };
      },
    );
    return res.status(201).json(payload);
  }),
);

router.get(
  '/student/medical/reference',
  route(async (req, res) => {
    res.json(getMedicalReference(req.query.q));
  }),
);

// ---------------- D1: Engineering Lab & Viva Studio ----------------
router.get(
  '/student/engineering/lab-templates',
  route(async (req, res) => {
    res.json({ templates: listLabReportTemplates(req.query.branch) });
  }),
);

router.post(
  '/student/engineering/lab-report',
  route(async (req, res) => {
    const payload = await credited(
      req,
      'student.engineering.lab_report',
      { branch: req.body?.branch, experiment: req.body?.experiment },
      async () => ({ report: generateLabReport(req.body || {}) }),
    );
    res.json(payload);
  }),
);

router.post(
  '/student/engineering/convert',
  route(async (req, res) => {
    const body = req.body || {};
    res.json({
      conversion: convertUnits(body.value, body.fromUnit ?? body.from, body.toUnit ?? body.to),
    });
  }),
);

router.post(
  '/student/engineering/viva',
  route(async (req, res) => {
    const payload = await credited(
      req,
      'student.engineering.viva',
      { branch: req.body?.branch, topic: req.body?.topic },
      async () => ({ viva: generateVivaQuestions(req.body || {}) }),
    );
    res.json(payload);
  }),
);

router.post(
  '/student/engineering/solve',
  route(async (req, res) => {
    const payload = await credited(
      req,
      'student.engineering.solve',
      { subject: req.body?.subject },
      async () => ({ solution: await solveStemProblem(req.body || {}, { llm }) }),
    );
    res.json(payload);
  }),
);

// ---------------- D2: Coding / DSA / GATE / Placement Lab ----------------
router.get(
  '/student/engineering/coding-practice',
  route(async (req, res) => {
    const records = await db.listIndiaRecords(req.indiaUserId, KINDS.coding, { limit: 100 });
    res.json({ practices: records.map(withId) });
  }),
);

router.post(
  '/student/engineering/coding-practice',
  route(async (req, res) => {
    const payload = await credited(req, 'student.coding.practice', {}, async () => {
      const practice = generateCodingPractice(req.body || {});
      const record = await db.createIndiaRecord(req.indiaUserId, KINDS.coding, practice);
      return { practice: withId(record) };
    });
    res.status(201).json(payload);
  }),
);

router.post(
  '/student/engineering/coding-practice/judge',
  route(async (req, res) => {
    const payload = await credited(req, 'student.coding.judge', {}, async () => ({
      result: judgeCodingAnswer(req.body || {}),
    }));
    res.json(payload);
  }),
);

// ---------------- Timetable/attendance import + university presets ----------------
router.post(
  '/student/import',
  route(async (req, res) => {
    const body = req.body || {};
    const parsed = parseStudentImport(body);
    const result = await persistStudentImport({
      db,
      userId: req.indiaUserId,
      parsed,
      now: new Date(),
    });
    res.json({ result });
  }),
);

router.get(
  '/student/timetable',
  route(async (req, res) => {
    const entries = await listStudentTimetable({ db, userId: req.indiaUserId });
    res.json({ entries });
  }),
);

router.get(
  '/student/attendance',
  route(async (req, res) => {
    const entries = await listStudentAttendance({ db, userId: req.indiaUserId });
    res.json({ entries });
  }),
);

router.get(
  '/student/import/history',
  route(async (req, res) => {
    const history = await listStudentImportHistory({ db, userId: req.indiaUserId });
    res.json({ history });
  }),
);

router.get(
  '/student/presets',
  route(async (req, res) => {
    res.json({ presets: listUniversityPresets() });
  }),
);

router.post(
  '/student/presets/cgpa',
  route(async (req, res) => {
    const body = req.body || {};
    res.json({ result: computePresetCgpa(body.courses, body.presetId ?? body.preset) });
  }),
);

router.post(
  '/student/presets/attendance',
  route(async (req, res) => {
    const body = req.body || {};
    res.json({
      result: evaluatePresetAttendance(body.entries ?? body.courses, body.presetId ?? body.preset),
    });
  }),
);

module.exports = router;
