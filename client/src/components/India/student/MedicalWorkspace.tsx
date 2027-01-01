import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '@librechat/client';
import { BookOpen, Stethoscope } from 'lucide-react';
import type { WorkspaceTab } from '~/components/Workspace';
import {
  Card,
  DataView,
  ErrorAlert,
  Notice,
  SelectField,
  Stat,
  TextAreaField,
  TextField,
  asRec,
  errMsg,
  india,
  listOf,
  num,
  str,
  unwrapResult,
  useAsync,
  withQuery,
  type Rec,
} from './shared';
import { localizeOrFallback } from '~/components/India/shared/localize';
import { WorkspaceShell } from '~/components/Workspace';
import { useLocalize } from '~/hooks';

function lines(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function CasesPanel() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [attemptResult, setAttemptResult] = useState<Rec | null>(null);
  const [attemptError, setAttemptError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    title: '',
    program: 'MBBS',
    system: '',
    difficulty: 'medium',
    casePresentation: '',
    history: '',
    examination: '',
    investigations: '',
    management: '',
    vivaQuestions: '',
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);

  const { data, loading, error, reload } = useAsync(async () => {
    const res = await india.get('/student/medical/cases');
    return { cases: listOf<Rec>(res, 'cases') };
  }, []);

  const cases = useMemo(() => data?.cases ?? [], [data]);
  const selected = useMemo(
    () => cases.find((item) => str(item.id) === selectedId) ?? null,
    [cases, selectedId],
  );
  const vivaQuestions = useMemo(() => {
    const raw = selected?.vivaQuestions;
    return Array.isArray(raw) ? raw.map((item) => asRec(item)) : [];
  }, [selected]);

  const openCase = (item: Rec) => {
    setSelectedId(str(item.id));
    setAnswers({});
    setAttemptResult(null);
    setAttemptError(null);
  };

  const handleAttempt = async () => {
    if (!selected) return;
    setSubmitting(true);
    setAttemptError(null);
    try {
      const res = await india.post(
        `/student/medical/cases/${encodeURIComponent(str(selected.id))}/attempt`,
        { answers },
      );
      const unwrapped = unwrapResult(res);
      setAttemptResult(asRec(unwrapped.result ?? unwrapped.attempt ?? unwrapped));
    } catch (err) {
      setAttemptError(errMsg(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.title.trim() || !form.casePresentation.trim()) {
      setFormError(
        l(
          'com_ui_india_student_medical_case_required',
          'Case title and presentation are required.',
        ),
      );
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await india.post('/student/medical/cases', {
        title: form.title.trim(),
        program: form.program,
        system: form.system.trim(),
        difficulty: form.difficulty,
        casePresentation: form.casePresentation.trim(),
        history: form.history.trim(),
        examination: form.examination.trim(),
        investigations: lines(form.investigations),
        management: lines(form.management),
        vivaQuestions: lines(form.vivaQuestions),
      });
      setForm({
        title: '',
        program: 'MBBS',
        system: '',
        difficulty: 'medium',
        casePresentation: '',
        history: '',
        examination: '',
        investigations: '',
        management: '',
        vivaQuestions: '',
      });
      setShowForm(false);
      reload();
    } catch (err) {
      setFormError(errMsg(err));
    } finally {
      setSaving(false);
    }
  };

  const attemptQuestions = Array.isArray(attemptResult?.questions)
    ? (attemptResult?.questions as unknown[]).map((item) => asRec(item))
    : [];
  const disclaimers = Array.isArray(attemptResult?.disclaimers)
    ? (attemptResult?.disclaimers as unknown[])
    : [];

  return (
    <div className="space-y-4">
      <Notice variant="warning">
        {l(
          'com_ui_india_student_medical_disclaimer',
          'Educational and study use only. This is not a medical diagnosis, prescription or substitute for clinical judgement.',
        )}
      </Notice>
      <ErrorAlert message={error} />

      {selected ? (
        <Card
          title={str(selected.title)}
          actions={
            <Button type="button" variant="outline" size="sm" onClick={() => setSelectedId(null)}>
              {l('com_ui_india_student_medical_back_to_cases', 'Back to cases')}
            </Button>
          }
        >
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap gap-2 text-xs text-text-secondary">
              <span className="rounded bg-surface-tertiary px-2 py-0.5">
                {str(selected.program)}
              </span>
              <span className="rounded bg-surface-tertiary px-2 py-0.5">
                {str(selected.system)}
              </span>
              <span className="rounded bg-surface-tertiary px-2 py-0.5">
                {str(selected.difficulty)}
              </span>
            </div>
            <div>
              <h3 className="text-xs font-semibold uppercase text-text-secondary">
                {l('com_ui_india_student_medical_presentation_heading', 'Presentation')}
              </h3>
              <p className="mt-1 text-text-primary">{str(selected.casePresentation)}</p>
            </div>
            {selected.history ? (
              <div>
                <h3 className="text-xs font-semibold uppercase text-text-secondary">
                  {l('com_ui_india_student_medical_history_heading', 'History')}
                </h3>
                <p className="mt-1 text-text-primary">{str(selected.history)}</p>
              </div>
            ) : null}
            {selected.examination ? (
              <div>
                <h3 className="text-xs font-semibold uppercase text-text-secondary">
                  {l('com_ui_india_student_medical_examination_heading', 'Examination')}
                </h3>
                <p className="mt-1 text-text-primary">{str(selected.examination)}</p>
              </div>
            ) : null}
            <DataView
              data={{
                investigations: selected.investigations,
                differentialDiagnosis: selected.differentialDiagnosis,
                management: selected.management,
                learningPoints: selected.learningPoints,
              }}
            />
          </div>

          <div className="mt-4 space-y-3 border-t border-border-light pt-4">
            <h3 className="text-sm font-semibold text-text-primary">
              {l('com_ui_india_student_medical_viva_practice_heading', 'Viva practice')}
            </h3>
            {vivaQuestions.length === 0 ? (
              <p className="text-sm text-text-secondary">
                {l(
                  'com_ui_india_student_medical_no_viva_questions',
                  'No viva questions for this case.',
                )}
              </p>
            ) : (
              vivaQuestions.map((question, index) => {
                const qid = str(question.id, `q-${index}`);
                return (
                  <div key={qid} className="rounded-lg border border-border-light p-3">
                    <TextAreaField
                      label={`${index + 1}. ${str(question.question)}`}
                      value={answers[qid] ?? ''}
                      onChange={(value) => setAnswers((prev) => ({ ...prev, [qid]: value }))}
                      rows={2}
                    />
                  </div>
                );
              })
            )}
            <ErrorAlert message={attemptError} />
            <Button
              type="button"
              onClick={handleAttempt}
              disabled={submitting || vivaQuestions.length === 0}
            >
              {submitting
                ? l('com_ui_india_student_medical_grading_busy', 'Grading…')
                : l('com_ui_india_student_medical_submit_answers', 'Submit answers')}
            </Button>
          </div>

          {attemptResult ? (
            <div className="mt-4 space-y-3 border-t border-border-light pt-4">
              <h3 className="text-sm font-semibold text-text-primary">
                {l('com_ui_india_student_medical_grading_heading', 'Grading')}
              </h3>
              <div className="grid gap-3 sm:grid-cols-4">
                <Stat
                  label={l('com_ui_india_student_medical_score_label', 'Score')}
                  value={`${num(attemptResult.totalScore, 0)} / ${num(attemptResult.maxScore, 0)}`}
                />
                <Stat
                  label={l('com_ui_india_student_medical_percentage_label', 'Percentage')}
                  value={`${num(attemptResult.percentage, 0)}%`}
                />
                <Stat
                  label={l('com_ui_india_student_medical_grade_label', 'Grade')}
                  value={str(attemptResult.grade, '—')}
                />
                <Stat
                  label={l('com_ui_india_student_medical_result_label', 'Result')}
                  value={
                    attemptResult.passed
                      ? l('com_ui_india_student_medical_pass', 'Pass')
                      : l('com_ui_india_student_medical_needs_work', 'Needs work')
                  }
                />
              </div>
              {attemptResult.feedback ? (
                <p className="text-sm text-text-primary">{str(attemptResult.feedback)}</p>
              ) : null}
              <ol className="space-y-3">
                {attemptQuestions.map((question, index) => (
                  <li
                    key={str(question.questionId, `aq-${index}`)}
                    className="rounded-lg border border-border-light p-3"
                  >
                    <div className="text-sm font-medium text-text-primary">
                      {index + 1}. {str(question.question)}
                    </div>
                    <div className="mt-1 text-xs text-text-secondary">
                      {str(question.feedback)}
                      {Array.isArray(question.matchedKeywords) &&
                      question.matchedKeywords.length > 0
                        ? ` · ${l('com_ui_india_student_medical_matched', 'Matched')}: ${(question.matchedKeywords as unknown[]).join(', ')}`
                        : ''}
                      {Array.isArray(question.missingKeywords) &&
                      question.missingKeywords.length > 0
                        ? ` · ${l('com_ui_india_student_medical_missing', 'Missing')}: ${(question.missingKeywords as unknown[]).join(', ')}`
                        : ''}
                    </div>
                    {question.modelAnswer ? (
                      <p className="mt-2 text-xs text-text-secondary">
                        <span className="font-semibold text-text-primary">
                          {l('com_ui_india_student_medical_model_answer', 'Model answer')}:{' '}
                        </span>
                        {str(question.modelAnswer)}
                      </p>
                    ) : null}
                    {question.explanation ? (
                      <p className="mt-1 text-xs text-text-secondary">
                        {str(question.explanation)}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ol>
              {disclaimers.length > 0 ? (
                <ul className="list-disc pl-5 text-xs text-text-secondary">
                  {disclaimers.map((item, index) => (
                    <li key={index}>{str(item)}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </Card>
      ) : (
        <>
          <Card
            title={l('com_ui_india_student_medical_clinical_cases', 'Clinical cases')}
            actions={
              <Button type="button" size="sm" onClick={() => setShowForm((prev) => !prev)}>
                {showForm
                  ? l('com_ui_india_student_medical_close_form', 'Close form')
                  : l('com_ui_india_student_medical_add_case', 'Add case')}
              </Button>
            }
          >
            {loading && cases.length === 0 ? (
              <p className="text-sm text-text-secondary">
                {l('com_ui_india_student_medical_loading_cases', 'Loading cases…')}
              </p>
            ) : cases.length === 0 ? (
              <p className="text-sm text-text-secondary">
                {l('com_ui_india_student_medical_no_cases', 'No clinical cases available.')}
              </p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {cases.map((item, index) => (
                  <li key={str(item.id, `case-${index}`)}>
                    <button
                      type="button"
                      onClick={() => openCase(item)}
                      className="w-full rounded-lg border border-border-light p-3 text-left hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                    >
                      <div className="text-sm font-medium text-text-primary">{str(item.title)}</div>
                      <div className="mt-1 text-xs text-text-secondary">
                        {str(item.program)} · {str(item.system)} · {str(item.difficulty)}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {showForm ? (
            <Card title={l('com_ui_india_student_medical_create_case_title', 'Create clinical case')}>
              <form className="grid gap-3 sm:grid-cols-2" onSubmit={handleCreate} noValidate>
                <TextField
                  label={l('com_ui_india_student_medical_case_title_label', 'Case title')}
                  value={form.title}
                  onChange={(v) => setForm((p) => ({ ...p, title: v }))}
                  required
                />
                <SelectField
                  label={l('com_ui_india_student_medical_program_label', 'Program')}
                  value={form.program}
                  onChange={(v) => setForm((p) => ({ ...p, program: v }))}
                  options={[
                    {
                      value: 'MBBS',
                      label: l('com_ui_india_student_medical_program_mbbs', 'MBBS'),
                    },
                    { value: 'BDS', label: l('com_ui_india_student_medical_program_bds', 'BDS') },
                    {
                      value: 'Nursing',
                      label: l('com_ui_india_student_medical_program_nursing', 'Nursing'),
                    },
                    {
                      value: 'Pharmacy',
                      label: l('com_ui_india_student_medical_program_pharmacy', 'Pharmacy'),
                    },
                    {
                      value: 'AYUSH',
                      label: l('com_ui_india_student_medical_program_ayush', 'AYUSH'),
                    },
                  ]}
                />
                <TextField
                  label={l('com_ui_india_student_medical_system_label', 'System / specialty')}
                  value={form.system}
                  onChange={(v) => setForm((p) => ({ ...p, system: v }))}
                />
                <SelectField
                  label={l('com_ui_india_student_medical_difficulty_label', 'Difficulty')}
                  value={form.difficulty}
                  onChange={(v) => setForm((p) => ({ ...p, difficulty: v }))}
                  options={[
                    {
                      value: 'easy',
                      label: l('com_ui_india_student_medical_difficulty_easy', 'Easy'),
                    },
                    {
                      value: 'medium',
                      label: l('com_ui_india_student_medical_difficulty_medium', 'Medium'),
                    },
                    {
                      value: 'hard',
                      label: l('com_ui_india_student_medical_difficulty_hard', 'Hard'),
                    },
                  ]}
                />
                <div className="sm:col-span-2">
                  <TextAreaField
                    label={l(
                      'com_ui_india_student_medical_case_presentation_label',
                      'Case presentation',
                    )}
                    value={form.casePresentation}
                    onChange={(v) => setForm((p) => ({ ...p, casePresentation: v }))}
                    rows={3}
                  />
                </div>
                <TextAreaField
                  label={l('com_ui_india_student_medical_history_label', 'History')}
                  value={form.history}
                  onChange={(v) => setForm((p) => ({ ...p, history: v }))}
                  rows={2}
                />
                <TextAreaField
                  label={l('com_ui_india_student_medical_examination_label', 'Examination')}
                  value={form.examination}
                  onChange={(v) => setForm((p) => ({ ...p, examination: v }))}
                  rows={2}
                />
                <TextAreaField
                  label={l(
                    'com_ui_india_student_medical_investigations_label',
                    'Investigations (one per line)',
                  )}
                  value={form.investigations}
                  onChange={(v) => setForm((p) => ({ ...p, investigations: v }))}
                  rows={2}
                />
                <TextAreaField
                  label={l(
                    'com_ui_india_student_medical_management_label',
                    'Management (one per line)',
                  )}
                  value={form.management}
                  onChange={(v) => setForm((p) => ({ ...p, management: v }))}
                  rows={2}
                />
                <div className="sm:col-span-2">
                  <TextAreaField
                    label={l(
                      'com_ui_india_student_medical_viva_questions_label',
                      'Viva questions (one per line)',
                    )}
                    value={form.vivaQuestions}
                    onChange={(v) => setForm((p) => ({ ...p, vivaQuestions: v }))}
                    rows={2}
                  />
                </div>
                <div className="space-y-3 sm:col-span-2">
                  <ErrorAlert message={formError} />
                  <Button type="submit" disabled={saving}>
                    {saving
                      ? l('com_ui_india_student_saving', 'Saving…')
                      : l('com_ui_india_student_medical_create_case', 'Create case')}
                  </Button>
                </div>
              </form>
            </Card>
          ) : null}
        </>
      )}
    </div>
  );
}

function ReferencePanel() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const [query, setQuery] = useState('');
  const [submitted, setSubmitted] = useState('');
  const disclaimer = l(
    'com_ui_india_student_medical_disclaimer',
    'Educational and study use only. This is not a medical diagnosis, prescription or substitute for clinical judgement.',
  );

  const { data, loading, error, reload } = useAsync(async () => {
    const res = await india.get(withQuery('/student/medical/reference', { q: submitted }));
    const rec = asRec(res);
    return {
      references: listOf<Rec>(res, 'references', 'results', 'guidelines'),
      disclaimers: Array.isArray(rec.disclaimers) ? (rec.disclaimers as unknown[]) : [disclaimer],
    };
  }, [submitted]);

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (query.trim() === submitted) {
      reload();
    } else {
      setSubmitted(query.trim());
    }
  };

  return (
    <div className="space-y-4">
      <Notice variant="warning">
        {data?.disclaimers?.length
          ? data.disclaimers.map((item) => str(item)).join(' ')
          : disclaimer}
      </Notice>
      <Card
        title={l('com_ui_india_student_medical_references_title', 'Guidelines and references')}
      >
        <form className="mb-3 flex flex-wrap items-end gap-2" onSubmit={handleSearch}>
          <div className="min-w-48 flex-1">
            <TextField
              label={l('com_ui_india_student_medical_search_label', 'Search guidelines')}
              value={query}
              onChange={setQuery}
              placeholder={l(
                'com_ui_india_student_medical_search_placeholder',
                'e.g. diabetes, antibiotics',
              )}
            />
          </div>
          <Button type="submit">
            {l('com_ui_india_student_medical_search_button', 'Search')}
          </Button>
        </form>
        <ErrorAlert message={error} />
        {loading ? (
          <p className="text-sm text-text-secondary">
            {l('com_ui_india_student_medical_searching', 'Searching…')}
          </p>
        ) : (data?.references ?? []).length === 0 ? (
          <p className="text-sm text-text-secondary">
            {l('com_ui_india_student_medical_no_references', 'No matching references.')}
          </p>
        ) : (
          <ul className="space-y-3">
            {(data?.references ?? []).map((entry, index) => (
              <li
                key={str(entry.id, `ref-${index}`)}
                className="rounded-lg border border-border-light p-3"
              >
                <div className="text-sm font-medium text-text-primary">{str(entry.title)}</div>
                <div className="text-xs text-text-secondary">
                  {str(entry.organization)}
                  {entry.year ? ` · ${str(entry.year)}` : ''}
                </div>
                <p className="mt-2 text-sm text-text-primary">{str(entry.summary)}</p>
                {Array.isArray(entry.keyPoints) && entry.keyPoints.length > 0 ? (
                  <ul className="mt-2 list-disc pl-5 text-xs text-text-secondary">
                    {(entry.keyPoints as unknown[]).map((point, pointIndex) => (
                      <li key={pointIndex}>{str(point)}</li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export default function MedicalWorkspace() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const [activeTab, setActiveTab] = useState('cases');
  const tabs: WorkspaceTab[] = [
    {
      id: 'cases',
      label: l('com_ui_india_student_medical_clinical_cases', 'Clinical cases'),
      icon: <Stethoscope className="size-3.5" aria-hidden="true" />,
    },
    {
      id: 'reference',
      label: l('com_ui_india_student_medical_references_tab', 'References'),
      icon: <BookOpen className="size-3.5" aria-hidden="true" />,
    },
  ];

  return (
    <WorkspaceShell
      title={l('com_ui_india_student_medical_title', 'Medical studies')}
      description={l(
        'com_ui_india_student_medical_description',
        'Clinical case practice, viva grading and guideline references for Indian medical programs.',
      )}
      icon={<Stethoscope className="size-4" aria-hidden="true" />}
      tabs={tabs}
      activeTab={activeTab}
      onTabChange={setActiveTab}
    >
      <div className="p-4 sm:p-6">
        {activeTab === 'cases' ? <CasesPanel /> : <ReferencePanel />}
      </div>
    </WorkspaceShell>
  );
}
