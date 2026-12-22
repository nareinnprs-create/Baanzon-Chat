import { clamp, normalizeText, roundTo, toFiniteNumber } from './utils';

export interface SemesterCourse {
  code: string;
  name: string;
  credits: number;
  attendancePresent: number;
  attendanceTotal: number;
  marks: number;
  internalMarks: number;
  backlog: boolean;
  examDate?: string;
}

export type SemesterCourseWithId = SemesterCourse & { id?: string };

export interface SemesterCourseInput {
  code?: unknown;
  name?: unknown;
  credits?: unknown;
  attendancePresent?: unknown;
  attendanceTotal?: unknown;
  marks?: unknown;
  internalMarks?: unknown;
  backlog?: unknown;
  examDate?: unknown;
}

export interface CourseAttendanceSummary {
  id?: string;
  code: string;
  name: string;
  attendancePercent: number;
  safeToSkip: number;
  classesNeededForMin: number;
  belowMinimum: boolean;
}

export interface SemesterSummary {
  courseCount: number;
  totalCredits: number;
  attendance: {
    present: number;
    total: number;
    percent: number;
    minimumPercent: number;
    safeToSkipTotal: number;
    belowMinimumCount: number;
    courses: CourseAttendanceSummary[];
  };
  academics: {
    weightedPercentage: number;
    cgpa: number;
    backlogCount: number;
    failedCount: number;
    formula: string;
    courses: Array<{
      id?: string;
      code: string;
      combinedPercent: number;
      gradePoint: number;
      grade: string;
    }>;
  };
  examCountdown: {
    id?: string;
    code: string;
    name: string;
    examDate: string;
    daysLeft: number;
  } | null;
  exams: Array<{
    id?: string;
    code: string;
    name: string;
    examDate: string;
    daysLeft: number;
  }>;
  studyLoad: {
    totalCredits: number;
    examsWithin14Days: number;
    estimatedWeeklyHours: number;
    level: 'light' | 'moderate' | 'heavy';
  };
}

export const MIN_ATTENDANCE_PERCENT = 75;

export function normalizeSemesterCourse(input: SemesterCourseInput): SemesterCourse {
  const code = normalizeText(input?.code);
  const name = normalizeText(input?.name);
  if (!code) {
    throw new Error('Course code is required');
  }
  if (!name) {
    throw new Error('Course name is required');
  }

  const credits = roundTo(clamp(toFiniteNumber(input.credits, 3), 0, 40), 1);
  const attendanceTotal = Math.max(0, Math.floor(toFiniteNumber(input.attendanceTotal, 0)));
  const attendancePresent = Math.min(
    attendanceTotal,
    Math.max(0, Math.floor(toFiniteNumber(input.attendancePresent, 0))),
  );
  const marks = roundTo(clamp(toFiniteNumber(input.marks, 0), 0, 100), 2);
  const internalMarks = roundTo(clamp(toFiniteNumber(input.internalMarks, 0), 0, 100), 2);
  const backlog =
    typeof input.backlog === 'string'
      ? ['true', 'yes', '1'].includes(input.backlog.trim().toLowerCase())
      : Boolean(input.backlog);

  let examDate: string | undefined;
  if (typeof input.examDate === 'string' && input.examDate.trim()) {
    const parsed = new Date(input.examDate);
    if (!Number.isNaN(parsed.getTime())) {
      examDate = parsed.toISOString();
    }
  }

  return {
    code,
    name,
    credits,
    attendancePresent,
    attendanceTotal,
    marks,
    internalMarks,
    backlog,
    ...(examDate ? { examDate } : {}),
  };
}

export function courseCombinedPercent(
  course: Pick<SemesterCourse, 'marks' | 'internalMarks'>,
): number {
  return roundTo(course.marks * 0.7 + course.internalMarks * 0.3, 2);
}

export function gradePointFromPercent(percent: number): number {
  if (percent >= 90) return 10;
  if (percent >= 80) return 9;
  if (percent >= 70) return 8;
  if (percent >= 60) return 7;
  if (percent >= 50) return 6;
  if (percent >= 40) return 5;
  return 0;
}

export function gradeFromPercent(percent: number): string {
  if (percent >= 90) return 'O';
  if (percent >= 80) return 'A+';
  if (percent >= 70) return 'A';
  if (percent >= 60) return 'B+';
  if (percent >= 50) return 'B';
  if (percent >= 40) return 'C';
  if (percent >= 35) return 'P';
  return 'F';
}

/**
 * Computes attendance safety, CGPA/percentage estimate, backlogs, exam
 * countdown and a weekly study-load estimate from the saved semester courses.
 */
export function buildSemesterSummary(
  courses: SemesterCourseWithId[],
  options: { now?: Date; minAttendancePercent?: number } = {},
): SemesterSummary {
  const now = options.now ?? new Date();
  const minPercent = clamp(options.minAttendancePercent ?? MIN_ATTENDANCE_PERCENT, 0, 100);
  const minFraction = minPercent / 100;
  const list = Array.isArray(courses) ? courses : [];

  let present = 0;
  let total = 0;
  let totalCredits = 0;
  let weightedPercent = 0;
  let weightedGradePoints = 0;

  const attendanceCourses: CourseAttendanceSummary[] = [];
  const academicCourses: SemesterSummary['academics']['courses'] = [];
  const exams: SemesterSummary['exams'] = [];

  for (const course of list) {
    const combined = courseCombinedPercent(course);
    const gp = gradePointFromPercent(combined);
    totalCredits += course.credits;
    weightedPercent += combined * course.credits;
    weightedGradePoints += gp * course.credits;

    const coursePresent = Math.max(0, Math.floor(toFiniteNumber(course.attendancePresent, 0)));
    const courseTotal = Math.max(
      coursePresent,
      Math.floor(toFiniteNumber(course.attendanceTotal, 0)),
    );
    present += coursePresent;
    total += courseTotal;

    const coursePct = courseTotal > 0 ? roundTo((coursePresent / courseTotal) * 100, 1) : 0;
    const belowMinimum = courseTotal > 0 && coursePct < minPercent;
    let safeToSkip = 0;
    let classesNeededForMin = 0;
    if (courseTotal > 0 && minFraction > 0) {
      if (!belowMinimum) {
        safeToSkip = Math.max(0, Math.floor(coursePresent / minFraction - courseTotal));
      } else if (minFraction < 1) {
        classesNeededForMin = Math.max(
          0,
          Math.ceil((minFraction * courseTotal - coursePresent) / (1 - minFraction)),
        );
      }
    }

    attendanceCourses.push({
      ...(course.id ? { id: course.id } : {}),
      code: course.code,
      name: course.name,
      attendancePercent: coursePct,
      safeToSkip,
      classesNeededForMin,
      belowMinimum,
    });

    academicCourses.push({
      ...(course.id ? { id: course.id } : {}),
      code: course.code,
      combinedPercent: combined,
      gradePoint: gp,
      grade: gradeFromPercent(combined),
    });

    if (course.examDate) {
      const examTime = new Date(course.examDate).getTime();
      if (!Number.isNaN(examTime)) {
        const daysLeft = Math.max(0, Math.ceil((examTime - now.getTime()) / 86400000));
        exams.push({
          ...(course.id ? { id: course.id } : {}),
          code: course.code,
          name: course.name,
          examDate: course.examDate,
          daysLeft,
        });
      }
    }
  }

  exams.sort((a, b) => a.daysLeft - b.daysLeft);

  const attendancePercent = total > 0 ? roundTo((present / total) * 100, 1) : 0;
  const weightedPercentage = totalCredits > 0 ? roundTo(weightedPercent / totalCredits, 2) : 0;
  const cgpa = totalCredits > 0 ? roundTo(weightedGradePoints / totalCredits, 2) : 0;
  const backlogCount = list.filter((course) => course.backlog).length;
  const failedCount = academicCourses.filter((course) => course.combinedPercent < 40).length;
  const examsWithin14Days = exams.filter((exam) => exam.daysLeft <= 14).length;
  const estimatedWeeklyHours = roundTo(
    totalCredits * 2 + backlogCount * 3 + examsWithin14Days * 2,
    1,
  );
  let level: SemesterSummary['studyLoad']['level'] = 'heavy';
  if (estimatedWeeklyHours <= 10) {
    level = 'light';
  } else if (estimatedWeeklyHours <= 20) {
    level = 'moderate';
  }

  return {
    courseCount: list.length,
    totalCredits: roundTo(totalCredits, 1),
    attendance: {
      present,
      total,
      percent: attendancePercent,
      minimumPercent: minPercent,
      safeToSkipTotal: attendanceCourses.reduce((sum, course) => sum + course.safeToSkip, 0),
      belowMinimumCount: attendanceCourses.filter((course) => course.belowMinimum).length,
      courses: attendanceCourses,
    },
    academics: {
      weightedPercentage,
      cgpa,
      backlogCount,
      failedCount,
      formula: 'combined = 0.7 * marks + 0.3 * internalMarks; CGPA on a 10-point scale',
      courses: academicCourses,
    },
    examCountdown: exams[0] ?? null,
    exams,
    studyLoad: {
      totalCredits: roundTo(totalCredits, 1),
      examsWithin14Days,
      estimatedWeeklyHours,
      level,
    },
  };
}
