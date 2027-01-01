import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '@librechat/client';
import {
  Card,
  CheckboxField,
  ErrorAlert,
  Notice,
  Stat,
  TextField,
  asRec,
  errMsg,
  india,
  listOf,
  num,
  str,
  unwrapResult,
  useAsync,
} from './shared';
import { localizeOrFallback } from '~/components/India/shared/localize';
import AttendanceImportPanel from './AttendanceImportPanel';
import { useLocalize } from '~/hooks';

interface Course {
  id: string;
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

const emptyForm = {
  code: '',
  name: '',
  credits: '3',
  attendancePresent: '0',
  attendanceTotal: '0',
  marks: '0',
  internalMarks: '0',
  backlog: false,
  examDate: '',
};

type CourseForm = typeof emptyForm;

function toCourse(rec: Record<string, unknown>): Course {
  return {
    id: str(rec.id),
    code: str(rec.code),
    name: str(rec.name),
    credits: num(rec.credits),
    attendancePresent: num(rec.attendancePresent),
    attendanceTotal: num(rec.attendanceTotal),
    marks: num(rec.marks),
    internalMarks: num(rec.internalMarks),
    backlog: Boolean(rec.backlog),
    examDate: str(rec.examDate) || undefined,
  };
}

function attendancePercent(course: Course): number {
  if (course.attendanceTotal <= 0) return 0;
  return Math.round((course.attendancePresent / course.attendanceTotal) * 1000) / 10;
}

function formFromCourse(course: Course): CourseForm {
  return {
    code: course.code,
    name: course.name,
    credits: String(course.credits),
    attendancePresent: String(course.attendancePresent),
    attendanceTotal: String(course.attendanceTotal),
    marks: String(course.marks),
    internalMarks: String(course.internalMarks),
    backlog: course.backlog,
    examDate: course.examDate ? course.examDate.slice(0, 10) : '',
  };
}

export default function SemesterTab() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const [form, setForm] = useState<CourseForm>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { data, loading, error, reload } = useAsync(async () => {
    const [coursesRes, summaryRes] = await Promise.all([
      india.get('/student/semester/courses'),
      india.get('/student/semester/summary'),
    ]);
    const summaryRaw = asRec(unwrapResult(summaryRes));
    return {
      courses: listOf<Record<string, unknown>>(coursesRes, 'courses').map(toCourse),
      summary: asRec(summaryRaw.summary ?? summaryRaw),
    };
  }, []);

  const courses = useMemo(() => data?.courses ?? [], [data]);
  const summary = data?.summary ?? {};

  const setField = <K extends keyof CourseForm>(key: K, value: CourseForm[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
    setFormError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.code.trim() || !form.name.trim()) {
      setFormError(
        l(
          'com_ui_india_student_semester_course_required',
          'Course code and course name are required.',
        ),
      );
      return;
    }
    setSaving(true);
    setFormError(null);
    setActionError(null);
    const payload = {
      code: form.code.trim(),
      name: form.name.trim(),
      credits: num(form.credits),
      attendancePresent: num(form.attendancePresent),
      attendanceTotal: num(form.attendanceTotal),
      marks: num(form.marks),
      internalMarks: num(form.internalMarks),
      backlog: form.backlog,
      ...(form.examDate ? { examDate: form.examDate } : {}),
    };
    try {
      if (editingId) {
        await india.patch(`/student/semester/courses/${encodeURIComponent(editingId)}`, payload);
      } else {
        await india.post('/student/semester/courses', payload);
      }
      resetForm();
      reload();
    } catch (err) {
      setFormError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (course: Course) => {
    setEditingId(course.id);
    setForm(formFromCourse(course));
    setFormError(null);
    setActionError(null);
  };

  const handleDelete = async (course: Course) => {
    setActionError(null);
    try {
      await india.del(`/student/semester/courses/${encodeURIComponent(course.id)}`);
      if (editingId === course.id) resetForm();
      reload();
    } catch (err) {
      setActionError(errMsg(err));
    }
  };

  const attendance = asRec(summary.attendance);
  const academics = asRec(summary.academics);
  const load = asRec(summary.studyLoad);
  const examCountdown = asRec(summary.examCountdown);

  if (loading && !data) {
    return (
      <p className="text-sm text-text-secondary">
        {l('com_ui_india_student_semester_loading', 'Loading semester…')}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <ErrorAlert message={error ?? actionError} />

      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat
          label={l('com_ui_india_student_semester_courses', 'Courses')}
          value={num(summary.courseCount, courses.length)}
        />
        <Stat
          label={l('com_ui_india_student_semester_total_credits', 'Total credits')}
          value={num(
            summary.totalCredits,
            courses.reduce((sum, c) => sum + c.credits, 0),
          )}
        />
        <Stat
          label={l('com_ui_india_student_semester_attendance', 'Attendance')}
          value={`${num(attendance.percent, 0)}%`}
        />
        <Stat
          label={l('com_ui_india_student_semester_cgpa', 'CGPA')}
          value={num(academics.cgpa, 0)}
        />
        <Stat
          label={l('com_ui_india_student_semester_backlogs', 'Backlogs')}
          value={num(academics.backlogCount, 0)}
        />
        <Stat
          label={l('com_ui_india_student_semester_safe_to_skip', 'Safe to skip')}
          value={num(attendance.safeToSkipTotal, 0)}
        />
      </div>

      {num(attendance.belowMinimumCount, 0) > 0 ? (
        <Notice variant="warning">
          {num(attendance.belowMinimumCount, 0)}{' '}
          {l('com_ui_india_student_semester_courses_below_minimum', 'course(s) below the')}{' '}
          {num(attendance.minimumPercent, 75)}%{' '}
          {l('com_ui_india_student_semester_attendance_minimum', 'attendance minimum.')}
        </Notice>
      ) : null}
      {examCountdown.name ? (
        <Notice variant="info">
          {l('com_ui_india_student_semester_next_exam', 'Next exam:')} {str(examCountdown.name)}{' '}
          {l('com_ui_india_student_semester_in', 'in')} {num(examCountdown.daysLeft, 0)}{' '}
          {l('com_ui_india_student_semester_days', 'day(s).')}
          {load.level
            ? ` ${l('com_ui_india_student_semester_study_load', 'Study load:')} ${str(load.level)}.`
            : ''}
        </Notice>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card title={l('com_ui_india_student_semester_courses', 'Courses')}>
          {courses.length === 0 ? (
            <p className="text-sm text-text-secondary">
              {l('com_ui_india_student_semester_no_courses', 'No courses added yet.')}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border-light text-xs uppercase text-text-secondary">
                  <tr>
                    <th className="py-2 pr-3">
                      {l('com_ui_india_student_semester_course_column', 'Course')}
                    </th>
                    <th className="py-2 pr-3">
                      {l('com_ui_india_student_semester_credits_column', 'Credits')}
                    </th>
                    <th className="py-2 pr-3">
                      {l('com_ui_india_student_semester_attendance', 'Attendance')}
                    </th>
                    <th className="py-2 pr-3">
                      {l('com_ui_india_student_semester_marks_column', 'Marks')}
                    </th>
                    <th className="py-2 pr-3">
                      {l('com_ui_india_student_semester_actions_column', 'Actions')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {courses.map((course) => (
                    <tr key={course.id} className="border-b border-border-light last:border-0">
                      <td className="py-2 pr-3">
                        <div className="font-medium text-text-primary">{course.name}</div>
                        <div className="text-xs text-text-secondary">{course.code}</div>
                      </td>
                      <td className="py-2 pr-3">{course.credits}</td>
                      <td className="py-2 pr-3">
                        {attendancePercent(course)}%{' '}
                        <span className="text-xs text-text-secondary">
                          ({course.attendancePresent}/{course.attendanceTotal})
                        </span>
                      </td>
                      <td className="py-2 pr-3">
                        {course.marks} / {course.internalMarks}
                        {course.backlog ? (
                          <span className="ml-1 rounded bg-status-error-subtle px-1.5 py-0.5 text-xs text-status-error">
                            {l('com_ui_india_student_semester_backlog_badge', 'Backlog')}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2 pr-3">
                        <div className="flex gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleEdit(course)}
                          >
                            {l('com_ui_india_student_semester_edit', 'Edit')}
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            onClick={() => handleDelete(course)}
                            aria-label={l(
                              'com_ui_india_student_semester_delete_course',
                              `Delete ${course.name}`,
                            )}
                          >
                            {l('com_ui_india_student_semester_delete', 'Delete')}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card
          title={
            editingId
              ? l('com_ui_india_student_semester_edit_course', 'Edit course')
              : l('com_ui_india_student_semester_add_course', 'Add course')
          }
        >
          <form className="space-y-3" onSubmit={handleSubmit} noValidate>
            <TextField
              label={l('com_ui_india_student_semester_course_code_label', 'Course code')}
              value={form.code}
              onChange={(v) => setField('code', v)}
              required
            />
            <TextField
              label={l('com_ui_india_student_semester_course_name_label', 'Course name')}
              value={form.name}
              onChange={(v) => setField('name', v)}
              required
            />
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label={l('com_ui_india_student_semester_credits_label', 'Credits')}
                type="number"
                value={form.credits}
                onChange={(v) => setField('credits', v)}
              />
              <TextField
                label={l('com_ui_india_student_semester_exam_date_label', 'Exam date')}
                type="date"
                value={form.examDate}
                onChange={(v) => setField('examDate', v)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label={l(
                  'com_ui_india_student_semester_classes_attended_label',
                  'Classes attended',
                )}
                type="number"
                value={form.attendancePresent}
                onChange={(v) => setField('attendancePresent', v)}
              />
              <TextField
                label={l('com_ui_india_student_semester_total_classes_label', 'Total classes')}
                type="number"
                value={form.attendanceTotal}
                onChange={(v) => setField('attendanceTotal', v)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label={l('com_ui_india_student_semester_marks_label', 'Marks (%)')}
                type="number"
                value={form.marks}
                onChange={(v) => setField('marks', v)}
              />
              <TextField
                label={l(
                  'com_ui_india_student_semester_internal_marks_label',
                  'Internal marks (%)',
                )}
                type="number"
                value={form.internalMarks}
                onChange={(v) => setField('internalMarks', v)}
              />
            </div>
            <CheckboxField
              label={l('com_ui_india_student_semester_backlog_label', 'Backlog')}
              checked={form.backlog}
              onChange={(v) => setField('backlog', v)}
            />
            <ErrorAlert message={formError} />
            <div className="flex gap-2">
              <Button type="submit" disabled={saving}>
                {saving
                  ? l('com_ui_india_student_saving', 'Saving…')
                  : editingId
                    ? l('com_ui_india_student_semester_update_course', 'Update course')
                    : l('com_ui_india_student_semester_add_course', 'Add course')}
              </Button>
              {editingId ? (
                <Button type="button" variant="outline" onClick={resetForm}>
                  {l('com_ui_india_student_semester_cancel', 'Cancel')}
                </Button>
              ) : null}
            </div>
          </form>
        </Card>
      </div>

      <AttendanceImportPanel onImported={reload} />
    </div>
  );
}
