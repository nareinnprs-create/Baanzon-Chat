import type { ChatFirstActionHandlerMap, ChatFirstActionResult } from './types';
import {
  MEDICAL_DISCLAIMERS,
  buildAtsResume,
  buildCoverLetter,
  buildExamAnalytics,
  buildMockInterview,
  buildSemesterSummary,
  convertUnits,
  generateCodingPractice,
  generateExamSet,
  generateLabReport,
  generateRevisionSet,
  generateVivaQuestions,
  getMedicalCaseById,
  getMedicalReference,
  getSeededMedicalCase,
  gradeExamAttempt,
  gradeMedicalAttempt,
  judgeCodingAnswer,
  listLabReportTemplates,
  listMedicalCases,
  normalizeEngineeringBranch,
  normalizeMedicalCaseInput,
  normalizePlacementJob,
  normalizeSemesterCourse,
  renderAtsResumeHtml,
  solveStemProblem,
} from '../../india/student';

const KINDS = {
  course: 'india_course',
  examSet: 'india_exam_set',
  examAttempt: 'india_exam_attempt',
  job: 'india_job',
  medical: 'india_medical_attempt',
  coding: 'india_coding_practice',
};

const STUDENT_URL = '/student';
const MEDICAL_URL = '/medical';
const ENGINEERING_URL = '/engineering';

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value != null && typeof value === 'object' && !Array.isArray(value);

const withId = (record: { id: string; data: Record<string, unknown> }) => ({
  id: record.id,
  ...record.data,
});

const customCaseFromRecord = (record: { id: string; data: Record<string, unknown> }) => {
  const { recordType: _recordType, ...data } = record.data || {};
  return { id: record.id, ...data };
};

const patchFrom = (input: Record<string, unknown>, omitKeys: string[]): Record<string, unknown> => {
  if (isPlainObject(input.patch)) {
    return input.patch;
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!omitKeys.includes(key)) out[key] = value;
  }
  return out;
};

const ok = (
  title: string,
  summary: string,
  data: Record<string, unknown>,
  url: string,
): ChatFirstActionResult => ({ ok: true, title, summary, data, url });

const notFound = (summary: string, url: string): ChatFirstActionResult => ({
  ok: false,
  code: 'NOT_FOUND',
  summary,
  url,
});

const validationError = (error: unknown): ChatFirstActionResult => ({
  ok: false,
  code: 'VALIDATION',
  summary: error instanceof Error ? error.message : 'Request failed',
});

export function createIndiaStudentActionHandlers(deps: {
  db: any;
  llm?: any;
  env?: Record<string, string | undefined>;
}): ChatFirstActionHandlerMap {
  const { db } = deps;

  const resolveMedicalCase = async (userId: string, caseId: string) => {
    let medicalCase = getSeededMedicalCase(caseId);
    if (!medicalCase) {
      const records = await db.listIndiaRecords(userId, KINDS.medical, {
        filter: { recordType: 'case' },
        limit: 200,
      });
      medicalCase = getMedicalCaseById(caseId, records.map(customCaseFromRecord));
    }
    return medicalCase;
  };

  const studentActions: ChatFirstActionHandlerMap[string] = async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    try {
      switch (action) {
        case 'semester_summary': {
          const records = await db.listIndiaRecords(ctx.userId, KINDS.course, { limit: 200 });
          const courses = records.map(withId);
          const summary = ctx.now
            ? buildSemesterSummary(courses, { now: ctx.now() })
            : buildSemesterSummary(courses);
          return ok(
            'Semester summary',
            `Courses: ${summary.courseCount}, attendance ${summary.attendance.percent}%, CGPA ${summary.academics.cgpa}`,
            { summary },
            STUDENT_URL,
          );
        }
        case 'course_list': {
          const records = await db.listIndiaRecords(ctx.userId, KINDS.course, { limit: 200 });
          const courses = records.map(withId);
          return ok('Courses', `${courses.length} course(s) saved`, { courses }, STUDENT_URL);
        }
        case 'course_add': {
          const course = normalizeSemesterCourse(input);
          const record = await db.createIndiaRecord(ctx.userId, KINDS.course, course);
          return ok(
            'Course added',
            `Added ${course.code} — ${course.name} (${course.credits} credits)`,
            { course: withId(record) },
            STUDENT_URL,
          );
        }
        case 'course_update': {
          const courseId = str(input.courseId);
          if (!courseId) throw new Error('courseId is required');
          const existing = await db.getIndiaRecord(ctx.userId, KINDS.course, courseId);
          if (!existing) return notFound(`Course ${courseId} not found`, STUDENT_URL);
          const patch = patchFrom(input, ['action', 'courseId', 'patch']);
          const course = normalizeSemesterCourse({ ...existing.data, ...patch });
          const record = await db.updateIndiaRecord(ctx.userId, KINDS.course, courseId, course);
          if (!record) return notFound(`Course ${courseId} not found`, STUDENT_URL);
          return ok(
            'Course updated',
            `Updated ${course.code} — ${course.name} (${course.credits} credits)`,
            { course: withId(record) },
            STUDENT_URL,
          );
        }
        case 'course_delete': {
          const courseId = str(input.courseId);
          if (!courseId) throw new Error('courseId is required');
          const deleted = await db.deleteIndiaRecord(ctx.userId, KINDS.course, courseId);
          if (!deleted) return notFound(`Course ${courseId} not found`, STUDENT_URL);
          return ok(
            'Course deleted',
            `Deleted course ${courseId}`,
            { deleted: true, courseId },
            STUDENT_URL,
          );
        }
        case 'exam_generate': {
          const set = generateExamSet(input);
          const record = await db.createIndiaRecord(ctx.userId, KINDS.examSet, set);
          return ok(
            'Exam set generated',
            `${set.examLabel} ${set.subject}: ${set.count} questions generated`,
            { set: withId(record) },
            STUDENT_URL,
          );
        }
        case 'exam_list': {
          const records = await db.listIndiaRecords(ctx.userId, KINDS.examSet, { limit: 100 });
          const sets = records.map(withId);
          return ok('Exam sets', `${sets.length} exam set(s) saved`, { sets }, STUDENT_URL);
        }
        case 'exam_attempt': {
          const setId = str(input.setId);
          if (!setId) throw new Error('setId is required');
          const setRecord = await db.getIndiaRecord(ctx.userId, KINDS.examSet, setId);
          if (!setRecord) return notFound(`Exam set ${setId} not found`, STUDENT_URL);
          const result = gradeExamAttempt(setRecord.data, input.answers);
          const attemptRecord = await db.createIndiaRecord(ctx.userId, KINDS.examAttempt, {
            setId: setRecord.id,
            exam: setRecord.data.exam,
            subject: setRecord.data.subject,
            result,
          });
          return ok(
            'Exam attempted',
            `Score ${result.score}/${result.maxScore} (${result.percentage}%) · ${result.correct} correct, ${result.wrong} wrong`,
            { attempt: withId(attemptRecord), result },
            STUDENT_URL,
          );
        }
        case 'exam_analytics': {
          const records = await db.listIndiaRecords(ctx.userId, KINDS.examAttempt, { limit: 200 });
          const attempts = records.map(
            (record: { id: string; createdAt?: string; data: Record<string, unknown> }) => ({
              id: record.id,
              createdAt: record.createdAt,
              ...record.data,
            }),
          );
          const analytics = buildExamAnalytics(attempts);
          return ok(
            'Exam analytics',
            `Attempts: ${analytics.totalAttempts}, average accuracy ${analytics.averageAccuracy}%, average score ${analytics.averageScorePercent}%`,
            { analytics },
            STUDENT_URL,
          );
        }
        case 'exam_revision': {
          const records = await db.listIndiaRecords(ctx.userId, KINDS.examAttempt, { limit: 200 });
          const attempts = records.map(
            (record: { id: string; createdAt?: string; data: Record<string, unknown> }) => ({
              id: record.id,
              createdAt: record.createdAt,
              ...record.data,
            }),
          );
          const analytics = buildExamAnalytics(attempts);
          const revision = generateRevisionSet({ ...input, analytics });
          const record = await db.createIndiaRecord(ctx.userId, KINDS.examSet, revision);
          const focusLabel =
            revision.focusTopics.length > 0
              ? revision.focusTopics.map((entry) => entry.topic).join(', ')
              : 'diagnostic mix';
          return ok(
            'Revision exam set',
            `${revision.examLabel} revision set: ${revision.count} questions in ${revision.durationMinutes} min focused on ${focusLabel}`,
            { set: withId(record), focusTopics: revision.focusTopics },
            STUDENT_URL,
          );
        }
        case 'job_list': {
          const records = await db.listIndiaRecords(ctx.userId, KINDS.job, { limit: 200 });
          const jobs = records.map(withId);
          return ok('Jobs', `${jobs.length} job(s) tracked`, { jobs }, STUDENT_URL);
        }
        case 'job_add': {
          const job = normalizePlacementJob(input);
          const record = await db.createIndiaRecord(ctx.userId, KINDS.job, job);
          return ok(
            'Job added',
            `Added ${job.role} at ${job.company} (${job.status})`,
            { job: withId(record) },
            STUDENT_URL,
          );
        }
        case 'job_update': {
          const jobId = str(input.jobId);
          if (!jobId) throw new Error('jobId is required');
          const existing = await db.getIndiaRecord(ctx.userId, KINDS.job, jobId);
          if (!existing) return notFound(`Job ${jobId} not found`, STUDENT_URL);
          const patch = patchFrom(input, ['action', 'jobId', 'patch']);
          const job = normalizePlacementJob({ ...existing.data, ...patch });
          const record = await db.updateIndiaRecord(ctx.userId, KINDS.job, jobId, job);
          if (!record) return notFound(`Job ${jobId} not found`, STUDENT_URL);
          return ok(
            'Job updated',
            `Updated ${job.role} at ${job.company} (${job.status})`,
            { job: withId(record) },
            STUDENT_URL,
          );
        }
        case 'resume_build': {
          const resume = buildAtsResume(input);
          return ok(
            'ATS resume',
            `ATS score ${resume.ats.score}/100 (${resume.ats.grade}) for ${resume.name} — ${resume.targetRole}`,
            { resume },
            STUDENT_URL,
          );
        }
        case 'resume_export': {
          const resume = isPlainObject(input.resume)
            ? (input.resume as unknown as ReturnType<typeof buildAtsResume>)
            : buildAtsResume(input);
          const html = renderAtsResumeHtml(resume);
          const slug =
            resume.name
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '') || 'resume';
          return ok(
            'ATS resume export',
            `ATS-ready HTML resume for ${resume.name} (${resume.ats?.score ?? 0}/100)`,
            { format: 'html', filename: `${slug}-ats-resume.html`, html },
            STUDENT_URL,
          );
        }
        case 'cover_letter': {
          const coverLetter = buildCoverLetter(input, ctx.now ? { now: ctx.now() } : undefined);
          return ok(
            'Cover letter',
            `Cover letter for ${coverLetter.role} at ${coverLetter.company} (${coverLetter.wordCount} words)`,
            { coverLetter },
            STUDENT_URL,
          );
        }
        case 'mock_interview': {
          const interview = buildMockInterview(input);
          return ok(
            'Mock interview',
            `${interview.questions.length} ${interview.mode} interview questions for ${interview.role}`,
            { interview },
            STUDENT_URL,
          );
        }
        default:
          return {
            ok: false,
            code: 'VALIDATION',
            summary: `Unknown action "${action || str(input.action)}"`,
          };
      }
    } catch (error) {
      return validationError(error);
    }
  };

  const medicalActions: ChatFirstActionHandlerMap[string] = async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    try {
      switch (action) {
        case 'cases': {
          const records = await db.listIndiaRecords(ctx.userId, KINDS.medical, {
            filter: { recordType: 'case' },
            limit: 200,
          });
          const customCases = records.map(customCaseFromRecord);
          const cases = listMedicalCases(customCases, { program: input.program, q: input.q });
          return ok(
            'Medical cases',
            `${cases.length} medical case(s) found`,
            { cases, count: cases.length, disclaimers: MEDICAL_DISCLAIMERS },
            MEDICAL_URL,
          );
        }
        case 'case_add': {
          const normalized = normalizeMedicalCaseInput(input);
          const record = await db.createIndiaRecord(ctx.userId, KINDS.medical, {
            recordType: 'case',
            ...normalized,
          });
          return ok(
            'Medical case added',
            `Added medical case "${normalized.title}" (${normalized.program})`,
            { case: { id: record.id, ...normalized } },
            MEDICAL_URL,
          );
        }
        case 'viva_start': {
          const caseId = str(input.caseId);
          if (!caseId) throw new Error('caseId is required');
          const medicalCase = await resolveMedicalCase(ctx.userId, caseId);
          if (!medicalCase) return notFound(`Medical case ${caseId} not found`, MEDICAL_URL);
          return ok(
            'Medical viva',
            `Case "${medicalCase.title}" (${medicalCase.program}) — ${medicalCase.vivaQuestions.length} viva questions`,
            { case: medicalCase, questions: medicalCase.vivaQuestions },
            MEDICAL_URL,
          );
        }
        case 'viva_grade': {
          const caseId = str(input.caseId);
          if (!caseId) throw new Error('caseId is required');
          const medicalCase = await resolveMedicalCase(ctx.userId, caseId);
          if (!medicalCase) return notFound(`Medical case ${caseId} not found`, MEDICAL_URL);
          const result = gradeMedicalAttempt(medicalCase, input.answers);
          const attemptRecord = await db.createIndiaRecord(ctx.userId, KINDS.medical, {
            recordType: 'attempt',
            caseId: medicalCase.id,
            program: medicalCase.program,
            title: medicalCase.title,
            result,
          });
          return ok(
            'Medical viva graded',
            `Score ${result.percentage}% (${result.grade}) on "${result.title}" — ${result.passed ? 'passed' : 'needs revision'}`,
            { attempt: withId(attemptRecord), result },
            MEDICAL_URL,
          );
        }
        case 'reference': {
          const reference = getMedicalReference(input.q);
          return ok(
            'Medical references',
            `${reference.count} medical reference(s)${reference.query ? ` for "${reference.query}"` : ''}`,
            { ...reference },
            MEDICAL_URL,
          );
        }
        default:
          return {
            ok: false,
            code: 'VALIDATION',
            summary: `Unknown action "${action || str(input.action)}"`,
          };
      }
    } catch (error) {
      return validationError(error);
    }
  };

  const engineeringActions: ChatFirstActionHandlerMap[string] = async (input, ctx) => {
    const action = str(input.action).toLowerCase();
    try {
      switch (action) {
        case 'lab_report': {
          const report = generateLabReport(input);
          return ok(
            'Lab report',
            `Lab report for "${report.title}" (${report.branch}) with ${report.vivaQuestions.length} viva questions`,
            { report },
            ENGINEERING_URL,
          );
        }
        case 'viva': {
          const viva = generateVivaQuestions(input);
          return ok(
            'Engineering viva',
            `${viva.questions.length} viva questions on ${viva.topic} (${viva.subject})`,
            { viva },
            ENGINEERING_URL,
          );
        }
        case 'solve': {
          const solution = await solveStemProblem(input, { llm: deps.llm });
          return ok(
            'STEM solution',
            `Solution (${solution.method}): ${solution.answer}`,
            { solution },
            ENGINEERING_URL,
          );
        }
        case 'coding_practice': {
          const practice = generateCodingPractice(input);
          const record = await db.createIndiaRecord(ctx.userId, KINDS.coding, practice);
          return ok(
            'Coding practice',
            `${practice.count} ${practice.track} coding questions on ${practice.topic}`,
            { practice: withId(record) },
            ENGINEERING_URL,
          );
        }
        case 'coding_list': {
          const records = await db.listIndiaRecords(ctx.userId, KINDS.coding, { limit: 100 });
          const practices = records.map(withId);
          return ok(
            'Coding practice sets',
            `${practices.length} coding practice set(s) saved`,
            { practices },
            ENGINEERING_URL,
          );
        }
        case 'coding_judge': {
          const result = judgeCodingAnswer(input);
          const label = result.question?.title ?? (str(input.questionTitle) || 'problem');
          return ok(
            'Coding answer checked',
            result.passed
              ? `Passed: output matches expected output for ${label}.`
              : `Not yet: ${result.reason} for ${label}.`,
            { result },
            ENGINEERING_URL,
          );
        }
        case 'lab_templates': {
          const templates = listLabReportTemplates(input.branch);
          return ok(
            'Lab report templates',
            `${templates.length} lab template(s)${
              input.branch ? ` for ${normalizeEngineeringBranch(input.branch)}` : ''
            }`,
            { templates },
            ENGINEERING_URL,
          );
        }
        case 'convert_units': {
          const conversion = convertUnits(
            input.value,
            input.fromUnit ?? input.from,
            input.toUnit ?? input.to,
          );
          return ok('Unit conversion', conversion.answer, { conversion }, ENGINEERING_URL);
        }
        default:
          return {
            ok: false,
            code: 'VALIDATION',
            summary: `Unknown action "${action || str(input.action)}"`,
          };
      }
    } catch (error) {
      return validationError(error);
    }
  };

  return {
    student_actions: studentActions,
    medical_actions: medicalActions,
    engineering_actions: engineeringActions,
  };
}
