import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '@librechat/client';
import {
  Card,
  DataView,
  ErrorAlert,
  Notice,
  SelectField,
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
  type Rec,
} from './shared';

function optionsOf(question: Rec): string[] {
  const raw = question.options ?? question.choices ?? question.opts;
  if (!Array.isArray(raw)) return [];
  return raw.map((option) => {
    if (option && typeof option === 'object') {
      const rec = asRec(option);
      return str(rec.text ?? rec.label ?? rec.value ?? rec.option ?? option);
    }
    return str(option);
  });
}

function promptOf(question: Rec, index: number): string {
  return str(
    question.question ?? question.prompt ?? question.text ?? question.title,
    `Question ${index + 1}`,
  );
}

function correctAnswerOf(question: Rec): string {
  const raw =
    question.correctAnswer ??
    question.answer ??
    question.correctOption ??
    question.correct ??
    question.answerIndex ??
    question.answerKey;
  const options = optionsOf(question);
  if (typeof raw === 'number' && options[raw] != null) return options[raw];
  if (typeof raw === 'string' && /^\d+$/.test(raw) && options[Number(raw)] != null) {
    return options[Number(raw)];
  }
  if (typeof raw === 'string' && raw.length === 1 && options.length > 0) {
    const letterIndex = raw.toUpperCase().charCodeAt(0) - 65;
    if (letterIndex >= 0 && letterIndex < options.length) return options[letterIndex];
  }
  return str(raw);
}

function questionsOf(set: Rec): Rec[] {
  const raw = set.questions ?? set.items ?? set.mcqs;
  return Array.isArray(raw) ? raw.map((item) => asRec(item)) : [];
}

export default function ExamPrepTab() {
  const [exam, setExam] = useState('JEE');
  const [subject, setSubject] = useState('');
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState('5');
  const [negativeMarking, setNegativeMarking] = useState('0.25');
  const [formError, setFormError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [attemptResult, setAttemptResult] = useState<Rec | null>(null);
  const [attemptError, setAttemptError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const { data, loading, error, reload } = useAsync(async () => {
    const [setsRes, analyticsRes] = await Promise.all([
      india.get('/student/exam-prep'),
      india.get('/student/exam-prep/analytics').catch(() => null),
    ]);
    const analyticsRaw = analyticsRes ? unwrapResult(analyticsRes) : {};
    return {
      sets: listOf<Rec>(setsRes, 'exams', 'sets', 'examPrep'),
      analytics: analyticsRes ? asRec(asRec(analyticsRaw).analytics ?? analyticsRaw) : null,
    };
  }, []);

  const sets = useMemo(() => data?.sets ?? [], [data]);
  const activeSet = useMemo(
    () => sets.find((set) => str(set.id) === activeId) ?? null,
    [sets, activeId],
  );
  const questions = useMemo(() => (activeSet ? questionsOf(activeSet) : []), [activeSet]);
  const analytics = asRec(data?.analytics);

  const handleGenerate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!subject.trim()) {
      setFormError('Subject is required.');
      return;
    }
    setGenerating(true);
    setFormError(null);
    try {
      const res = await india.post('/student/exam-prep/generate', {
        exam,
        subject: subject.trim(),
        ...(topic.trim() ? { topic: topic.trim() } : {}),
        count: num(count, 5),
        negativeMarking: num(negativeMarking, 0),
      });
      const created = unwrapResult(res);
      const createdSet = asRec(created.exam ?? created.set ?? created);
      if (str(createdSet.id)) {
        setActiveId(str(createdSet.id));
      }
      setAnswers({});
      setAttemptResult(null);
      reload();
    } catch (err) {
      setFormError(errMsg(err));
    } finally {
      setGenerating(false);
    }
  };

  const openSet = (set: Rec) => {
    setActiveId(str(set.id));
    setAnswers({});
    setAttemptResult(null);
    setAttemptError(null);
  };

  const handleSubmitAttempt = async () => {
    if (!activeSet) return;
    if (Object.keys(answers).length === 0) {
      setAttemptError('Select at least one answer before submitting.');
      return;
    }
    setSubmitting(true);
    setAttemptError(null);
    try {
      const res = await india.post(
        `/student/exam-prep/${encodeURIComponent(str(activeSet.id))}/attempt`,
        { answers },
      );
      const unwrapped = unwrapResult(res);
      setAttemptResult(asRec(unwrapped.result ?? unwrapped.attempt ?? unwrapped));
      reload();
    } catch (err) {
      setAttemptError(errMsg(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <ErrorAlert message={error} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card title="Generated exam sets">
          {loading && sets.length === 0 ? (
            <p className="text-sm text-text-secondary">Loading exam sets…</p>
          ) : sets.length === 0 ? (
            <p className="text-sm text-text-secondary">
              No exam sets yet. Generate one from the form.
            </p>
          ) : (
            <ul className="space-y-2">
              {sets.map((set, index) => {
                const id = str(set.id, `set-${index}`);
                const selected = id === activeId;
                return (
                  <li
                    key={id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 ${
                      selected ? 'border-border-heavy bg-surface-tertiary' : 'border-border-light'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-text-primary">
                        {str(set.examLabel ?? set.exam)} · {str(set.subject)}
                        {set.topic ? ` · ${str(set.topic)}` : ''}
                      </div>
                      <div className="text-xs text-text-secondary">
                        {questionsOf(set).length} questions
                        {num(set.negativeMarking, 0) > 0
                          ? ` · negative marking ${num(set.negativeMarking, 0)}`
                          : ''}
                      </div>
                    </div>
                    <Button type="button" size="sm" variant="outline" onClick={() => openSet(set)}>
                      {selected ? 'Selected' : 'Open'}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="Generate exam">
          <form className="space-y-3" onSubmit={handleGenerate} noValidate>
            <SelectField
              label="Exam"
              value={exam}
              onChange={setExam}
              options={[
                { value: 'JEE', label: 'JEE' },
                { value: 'NEET', label: 'NEET' },
                { value: 'UPSC', label: 'UPSC' },
                { value: 'GATE', label: 'GATE' },
                { value: 'CAT', label: 'CAT' },
                { value: 'CA', label: 'CA (ICAI)' },
                { value: 'finals', label: 'University Finals' },
                { value: 'state_pcs', label: 'State PCS' },
              ]}
            />
            <TextField label="Subject" value={subject} onChange={setSubject} required />
            <TextField label="Topic (optional)" value={topic} onChange={setTopic} />
            <TextField label="Question count" type="number" value={count} onChange={setCount} />
            <SelectField
              label="Negative marking per wrong answer"
              value={negativeMarking}
              onChange={setNegativeMarking}
              options={[
                { value: '0', label: 'None' },
                { value: '0.25', label: '1/4 (0.25)' },
                { value: '0.33', label: '1/3 (0.33)' },
              ]}
            />
            <ErrorAlert message={formError} />
            <Button type="submit" disabled={generating}>
              {generating ? 'Generating…' : 'Generate exam'}
            </Button>
          </form>
        </Card>
      </div>

      {activeSet ? (
        <Card
          title={`${str(activeSet.exam)} · ${str(activeSet.subject)}`}
          actions={
            <Button type="button" onClick={handleSubmitAttempt} disabled={submitting}>
              {submitting ? 'Submitting…' : 'Submit attempt'}
            </Button>
          }
        >
          <ErrorAlert message={attemptError} />
          <ol className="space-y-4">
            {questions.map((question, index) => {
              const qid = str(question.id, `q-${index}`);
              const options = optionsOf(question);
              const correct = correctAnswerOf(question);
              const explanation = str(question.explanation ?? question.rationale);
              return (
                <li key={qid} className="rounded-lg border border-border-light p-3">
                  <fieldset>
                    <legend className="mb-2 text-sm font-medium text-text-primary">
                      {index + 1}. {promptOf(question, index)}
                    </legend>
                    <div className="space-y-1.5">
                      {options.map((option, optionIndex) => (
                        <label
                          key={optionIndex}
                          className="flex items-center gap-2 text-sm text-text-primary"
                        >
                          <input
                            type="radio"
                            name={`question-${qid}`}
                            value={optionIndex}
                            checked={answers[qid] === optionIndex}
                            onChange={() => setAnswers((prev) => ({ ...prev, [qid]: optionIndex }))}
                          />
                          <span>{option}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  {attemptResult && correct ? (
                    <div className="mt-2 space-y-1 border-t border-border-light pt-2 text-xs text-text-secondary">
                      <p className="text-status-success">Correct answer: {correct}</p>
                      {explanation ? <p>{explanation}</p> : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </Card>
      ) : null}

      {attemptResult ? (
        <Card title="Attempt result">
          <div className="mb-3 grid gap-3 sm:grid-cols-3">
            <Stat
              label="Score"
              value={`${num(attemptResult.score ?? attemptResult.marks, 0)}${
                attemptResult.total != null || attemptResult.maxScore != null
                  ? ` / ${num(attemptResult.total ?? attemptResult.maxScore, 0)}`
                  : ''
              }`}
            />
            <Stat
              label="Accuracy"
              value={`${num(attemptResult.accuracy ?? attemptResult.percent ?? attemptResult.percentage, 0)}%`}
            />
            <Stat
              label="Correct"
              value={num(attemptResult.correct ?? attemptResult.correctCount, 0)}
            />
          </div>
          <DataView data={attemptResult} />
        </Card>
      ) : null}

      {Object.keys(analytics).length > 0 ? (
        <Card title="Analytics">
          <DataView data={analytics} />
        </Card>
      ) : null}

      {!activeSet &&
      sets.length === 0 &&
      !loading &&
      analytics &&
      Object.keys(analytics).length === 0 ? (
        <Notice variant="neutral">Generate a set to start practising.</Notice>
      ) : null}
    </div>
  );
}
