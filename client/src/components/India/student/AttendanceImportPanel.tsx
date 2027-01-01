import { useState, type FormEvent } from 'react';
import { Button } from '@librechat/client';
import {
  Card,
  ErrorAlert,
  Notice,
  SelectField,
  TextAreaField,
  asRec,
  errMsg,
  india,
  listOf,
  num,
  str,
  unwrapResult,
  useAsync,
  type Rec,
} from './shared';
import { localizeOrFallback } from '~/components/India/shared/localize';
import { useLocalize } from '~/hooks';

const HISTORY_PAGE_SIZE = 5;
const TIMETABLE_PAGE_SIZE = 10;

function asStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => str(item)).filter(Boolean) : [];
}

export default function AttendanceImportPanel({ onImported }: { onImported: () => void }) {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const [kind, setKind] = useState('auto');
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [result, setResult] = useState<Rec | null>(null);
  const [historyPage, setHistoryPage] = useState(0);
  const [timetablePage, setTimetablePage] = useState(0);

  const { data, loading, error, reload } = useAsync(async () => {
    const [timetableRes, historyRes] = await Promise.all([
      india.get('/student/timetable'),
      india.get('/student/import/history'),
    ]);
    return {
      timetable: listOf<Rec>(timetableRes, 'entries'),
      history: listOf<Rec>(historyRes, 'history'),
    };
  }, []);

  const timetable = data?.timetable ?? [];
  const history = data?.history ?? [];
  const timetablePages = Math.max(1, Math.ceil(timetable.length / TIMETABLE_PAGE_SIZE));
  const historyPages = Math.max(1, Math.ceil(history.length / HISTORY_PAGE_SIZE));
  const safeTimetablePage = Math.min(timetablePage, timetablePages - 1);
  const safeHistoryPage = Math.min(historyPage, historyPages - 1);
  const visibleTimetable = timetable.slice(
    safeTimetablePage * TIMETABLE_PAGE_SIZE,
    (safeTimetablePage + 1) * TIMETABLE_PAGE_SIZE,
  );
  const visibleHistory = history.slice(
    safeHistoryPage * HISTORY_PAGE_SIZE,
    (safeHistoryPage + 1) * HISTORY_PAGE_SIZE,
  );

  const handleImport = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!content.trim()) {
      setImportError(
        l(
          'com_ui_india_student_attendance_import_required',
          'Paste timetable or attendance CSV/JSON first.',
        ),
      );
      return;
    }
    setBusy(true);
    setImportError(null);
    try {
      const res = await india.post('/student/import', {
        content: content.trim(),
        ...(kind !== 'auto' ? { kind } : {}),
      });
      setResult(asRec(unwrapResult(res)));
      setContent('');
      setHistoryPage(0);
      reload();
      onImported();
    } catch (err) {
      setImportError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const warnings = asStrings(result?.warnings);
  const unmatched = asStrings(result?.unmatchedAttendance);
  const updatedCourses = Array.isArray(result?.updatedCourses)
    ? (result?.updatedCourses as unknown[]).map((item) => asRec(item))
    : [];

  return (
    <div className="space-y-4">
      <Card
        title={l('com_ui_india_student_attendance_import_title', 'Import timetable or attendance')}
      >
        <form className="space-y-3" onSubmit={handleImport} noValidate>
          <SelectField
            label={l('com_ui_india_student_attendance_import_kind', 'What are you importing?')}
            value={kind}
            onChange={setKind}
            options={[
              {
                value: 'auto',
                label: l(
                  'com_ui_india_student_attendance_import_kind_auto',
                  'Detect automatically',
                ),
              },
              {
                value: 'timetable',
                label: l('com_ui_india_student_attendance_import_kind_timetable', 'Timetable'),
              },
              {
                value: 'attendance',
                label: l('com_ui_india_student_attendance_import_kind_attendance', 'Attendance'),
              },
            ]}
          />
          <TextAreaField
            label={l('com_ui_india_student_attendance_import_content', 'CSV or JSON data')}
            value={content}
            onChange={setContent}
            rows={6}
            placeholder={l(
              'com_ui_india_student_attendance_import_placeholder',
              'Paste CSV with a header row, or JSON rows/arrays.',
            )}
          />
          <ErrorAlert message={importError} />
          <Button type="submit" disabled={busy}>
            {busy
              ? l('com_ui_india_student_attendance_importing', 'Importing.')
              : l('com_ui_india_student_attendance_import_button', 'Import')}
          </Button>
        </form>

        {result ? (
          <div className="mt-4 space-y-2">
            <Notice variant="success">
              {l(
                'com_ui_india_student_attendance_import_done',
                'Imported {{timetable}} timetable and {{attendance}} attendance row(s); skipped {{skipped}}.',
              )
                .replace('{{timetable}}', String(num(result.timetableCount, 0)))
                .replace('{{attendance}}', String(num(result.attendanceCount, 0)))
                .replace('{{skipped}}', String(num(result.skipped, 0)))}
            </Notice>
            {updatedCourses.length > 0 ? (
              <p className="text-xs text-text-secondary">
                {l(
                  'com_ui_india_student_attendance_import_updated',
                  'Updated attendance for {{count}} course(s).',
                ).replace('{{count}}', String(updatedCourses.length))}
              </p>
            ) : null}
            {unmatched.length > 0 ? (
              <p className="text-xs text-status-warning">
                {l('com_ui_india_student_attendance_import_unmatched', 'No matching course for:')}{' '}
                {unmatched.join(', ')}
              </p>
            ) : null}
            {warnings.length > 0 ? (
              <ul className="list-disc space-y-1 pl-5 text-xs text-text-secondary">
                {warnings.map((warning, index) => (
                  <li key={index}>{warning}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </Card>

      <Card
        title={l('com_ui_india_student_timetable_title', 'Timetable')}
        actions={
          <Button type="button" size="sm" variant="outline" onClick={reload}>
            {l('com_ui_india_student_timetable_refresh', 'Refresh')}
          </Button>
        }
      >
        <ErrorAlert message={error} />
        {loading && timetable.length === 0 ? (
          <p className="text-sm text-text-secondary">
            {l('com_ui_india_student_timetable_loading', 'Loading timetable.')}
          </p>
        ) : timetable.length === 0 ? (
          <p className="text-sm text-text-secondary">
            {l('com_ui_india_student_timetable_empty', 'No timetable entries imported yet.')}
          </p>
        ) : (
          <>
            <ul className="space-y-2">
              {visibleTimetable.map((entry, index) => (
                <li
                  key={str(entry.id, `timetable-${safeTimetablePage}-${index}`)}
                  className="rounded-lg border border-border-light p-3 text-sm"
                >
                  <div className="font-medium text-text-primary">
                    {str(entry.courseCode)} · {str(entry.courseName)}
                  </div>
                  <div className="text-xs text-text-secondary">
                    {str(entry.day)} {str(entry.startTime)}
                    {entry.endTime ? `–${str(entry.endTime)}` : ''}
                    {entry.room ? ` · ${str(entry.room)}` : ''}
                    {entry.faculty ? ` · ${str(entry.faculty)}` : ''}
                  </div>
                </li>
              ))}
            </ul>
            {timetablePages > 1 ? (
              <div className="mt-3 flex items-center justify-between gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={safeTimetablePage === 0}
                  onClick={() => setTimetablePage(Math.max(0, safeTimetablePage - 1))}
                >
                  {l('com_ui_india_student_pagination_previous', 'Previous')}
                </Button>
                <span className="text-xs text-text-secondary">
                  {l('com_ui_india_student_pagination_page', 'Page {{page}} of {{pages}}')
                    .replace('{{page}}', String(safeTimetablePage + 1))
                    .replace('{{pages}}', String(timetablePages))}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={safeTimetablePage >= timetablePages - 1}
                  onClick={() =>
                    setTimetablePage(Math.min(timetablePages - 1, safeTimetablePage + 1))
                  }
                >
                  {l('com_ui_india_student_pagination_next', 'Next')}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </Card>

      <Card title={l('com_ui_india_student_import_history_title', 'Import history')}>
        {history.length === 0 ? (
          <p className="text-sm text-text-secondary">
            {l('com_ui_india_student_import_history_empty', 'No imports yet.')}
          </p>
        ) : (
          <>
            <ul className="space-y-2">
              {visibleHistory.map((item, index) => (
                <li
                  key={str(item.id, `history-${safeHistoryPage}-${index}`)}
                  className="rounded-lg border border-border-light p-3 text-sm"
                >
                  <div className="font-medium text-text-primary">
                    {str(item.kind, '—')} · {str(item.format, '—')}
                  </div>
                  <div className="text-xs text-text-secondary">
                    {str(item.createdAt)} ·{' '}
                    {l(
                      'com_ui_india_student_import_history_counts',
                      '{{timetable}} timetable, {{attendance}} attendance, {{skipped}} skipped',
                    )
                      .replace('{{timetable}}', String(num(item.timetableCount, 0)))
                      .replace('{{attendance}}', String(num(item.attendanceCount, 0)))
                      .replace('{{skipped}}', String(num(item.skipped, 0)))}
                  </div>
                </li>
              ))}
            </ul>
            {historyPages > 1 ? (
              <div className="mt-3 flex items-center justify-between gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={safeHistoryPage === 0}
                  onClick={() => setHistoryPage(Math.max(0, safeHistoryPage - 1))}
                >
                  {l('com_ui_india_student_pagination_previous', 'Previous')}
                </Button>
                <span className="text-xs text-text-secondary">
                  {l('com_ui_india_student_pagination_page', 'Page {{page}} of {{pages}}')
                    .replace('{{page}}', String(safeHistoryPage + 1))
                    .replace('{{pages}}', String(historyPages))}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={safeHistoryPage >= historyPages - 1}
                  onClick={() => setHistoryPage(Math.min(historyPages - 1, safeHistoryPage + 1))}
                >
                  {l('com_ui_india_student_pagination_next', 'Next')}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </Card>
    </div>
  );
}
