export {
  MIN_ATTENDANCE_PERCENT,
  buildSemesterSummary,
  courseCombinedPercent,
  gradeFromPercent,
  gradePointFromPercent,
  normalizeSemesterCourse,
} from './semester';
export type {
  CourseAttendanceSummary,
  SemesterCourse,
  SemesterCourseInput,
  SemesterCourseWithId,
  SemesterSummary,
} from './semester';

export {
  buildExamAnalytics,
  buildStudyPlan,
  generateExamSet,
  generateRevisionSet,
  gradeExamAttempt,
  normalizeAttemptAnswers,
  normalizeExam,
} from './examPrep';
export type {
  ExamAnalytics,
  ExamAttemptRecord,
  ExamAttemptResult,
  ExamKey,
  ExamQuestion,
  ExamSet,
  ExamTopicStat,
  GenerateExamSetInput,
  QuestionDifficulty,
  RevisionExamSet,
  RevisionSetInput,
  StudyPlan as ExamStudyPlan,
  StudyPlanItem,
} from './examPrep';

export {
  PLACEMENT_JOB_STATUSES,
  buildAtsResume,
  buildCoverLetter,
  buildMockInterview,
  normalizeJobStatus,
  normalizePlacementJob,
  renderAtsResumeHtml,
} from './placement';
export type {
  AtsResume,
  CoverLetter,
  MockInterview,
  PlacementJob,
  PlacementJobStatus,
  PlacementJobType,
} from './placement';

export {
  MEDICAL_DISCLAIMERS,
  MEDICAL_REFERENCES,
  SEEDED_MEDICAL_CASES,
  getMedicalCaseById,
  getMedicalReference,
  getSeededMedicalCase,
  gradeMedicalAttempt,
  listMedicalCases,
  normalizeMedicalCaseInput,
  normalizeMedicalProgram,
} from './medical';
export type {
  MedicalAttemptResult,
  MedicalCase,
  MedicalProgram,
  MedicalReferenceEntry,
  MedicalVivaQuestion,
} from './medical';

export {
  computeMolarMass,
  convertUnits,
  engineeringBranchKey,
  generateLabReport,
  generateVivaQuestions,
  listLabReportTemplates,
  normalizeEngineeringBranch,
  solveStemProblem,
} from './engineering';
export type {
  LabReport,
  LabTemplateSummary,
  StemSolution,
  StemSolveInput,
  StemStep,
  UnitConversion,
  VivaQuestion,
} from './engineering';

export {
  findCodingQuestion,
  generateCodingPractice,
  judgeCodingAnswer,
  normalizeCodingTrack,
} from './codingPractice';
export type {
  CodingDifficulty,
  CodingJudgeInput,
  CodingJudgeResult,
  CodingPracticeInput,
  CodingPracticeSet,
  CodingQuestion,
  CodingTrack,
} from './codingPractice';

export {
  UNIVERSITY_PRESETS,
  computePresetCgpa,
  evaluatePresetAttendance,
  getUniversityPreset,
  gradeForPreset,
  listUniversityPresets,
  parseAttendanceImport,
  parseStudentImport,
  parseTimetableImport,
} from './importPresets';
export type {
  AttendanceEntry,
  GradeBand,
  PresetAttendanceResult,
  PresetCgpaResult,
  StudentImportResult,
  TimetableEntry,
  UniversityPreset,
} from './importPresets';

export {
  INDIA_STUDENT_IMPORT_KINDS,
  listStudentAttendance,
  listStudentImportHistory,
  listStudentTimetable,
  persistStudentImport,
} from './importPersistence';
export type {
  PersistedAttendanceEntry,
  PersistedStudentImport,
  PersistedTimetableEntry,
  StudentImportRecord,
  StudentImportStore,
  UpdatedCourseAttendance,
} from './importPersistence';

export {
  ExpressionError,
  evaluateExpression,
  formatStudentNumber,
  parsePolynomial,
  polynomialToString,
  polyAdd,
  polyDerivative,
  polyIntegral,
  polyMul,
  polyPow,
  polySub,
} from './math';
export type { EvaluateOptions, Polynomial } from './math';
