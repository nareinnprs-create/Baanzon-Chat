import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '@librechat/client';
import { Calculator, ClipboardList, Code2, FlaskConical, Mic } from 'lucide-react';
import type { WorkspaceTab } from '~/components/Workspace';
import {
  Card,
  DataView,
  ErrorAlert,
  SelectField,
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
  type Rec,
} from './shared';
import { WorkspaceShell } from '~/components/Workspace';

// listOf is used by flattenPractice for both single-set and list responses.

function LabReportPanel() {
  const [form, setForm] = useState({
    title: '',
    aim: '',
    apparatus: '',
    theory: '',
    procedure: '',
    observations: '',
    calculations: '',
    result: '',
  });
  const [branch, setBranch] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Rec | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: templateData } = useAsync(async () => {
    const res = await india.get('/student/engineering/lab-templates');
    return { templates: listOf<Rec>(res, 'templates') };
  }, []);
  const templates = templateData?.templates ?? [];

  const set = (key: keyof typeof form, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.title.trim() || !form.aim.trim()) {
      setError('Experiment title and aim are required.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await india.post('/student/engineering/lab-report', {
        title: form.title.trim(),
        experiment: form.title.trim(),
        aim: form.aim.trim(),
        apparatus: form.apparatus,
        theory: form.theory,
        procedure: form.procedure,
        observations: form.observations,
        calculations: form.calculations,
        result: form.result,
        ...(branch.trim() ? { branch: branch.trim() } : {}),
        ...(templateId ? { templateId } : {}),
      });
      const unwrapped = unwrapResult(res);
      setResult(asRec(unwrapped.report ?? unwrapped));
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="Lab report details">
        <form className="space-y-3" onSubmit={handleSubmit} noValidate>
          <TextField
            label="Experiment title"
            value={form.title}
            onChange={(v) => set('title', v)}
            required
          />
          <TextField
            label="Branch (optional)"
            value={branch}
            onChange={setBranch}
            placeholder="e.g. CSE, ECE, Civil"
          />
          <SelectField
            label="Template (optional)"
            value={templateId}
            onChange={setTemplateId}
            options={[
              { value: '', label: 'Auto-detect from experiment' },
              ...templates.map((template) => ({
                value: str(template.id),
                label: str(template.title, str(template.id)),
              })),
            ]}
          />
          <TextAreaField label="Aim" value={form.aim} onChange={(v) => set('aim', v)} rows={2} />
          <TextAreaField
            label="Apparatus"
            value={form.apparatus}
            onChange={(v) => set('apparatus', v)}
            rows={2}
          />
          <TextAreaField
            label="Theory"
            value={form.theory}
            onChange={(v) => set('theory', v)}
            rows={3}
          />
          <TextAreaField
            label="Procedure"
            value={form.procedure}
            onChange={(v) => set('procedure', v)}
            rows={3}
          />
          <TextAreaField
            label="Observations"
            value={form.observations}
            onChange={(v) => set('observations', v)}
            rows={3}
          />
          <TextAreaField
            label="Calculations"
            value={form.calculations}
            onChange={(v) => set('calculations', v)}
            rows={2}
          />
          <TextAreaField
            label="Result"
            value={form.result}
            onChange={(v) => set('result', v)}
            rows={2}
          />
          <ErrorAlert message={error} />
          <Button type="submit" disabled={busy}>
            {busy ? 'Generating…' : 'Generate lab report'}
          </Button>
        </form>
      </Card>
      <Card title="Report result">
        {result ? (
          <DataView data={result} />
        ) : (
          <p className="text-sm text-text-secondary">
            Fill the form to generate a structured lab report.
          </p>
        )}
      </Card>
    </div>
  );
}

function VivaPanel() {
  const [subject, setSubject] = useState('');
  const [topic, setTopic] = useState('');
  const [count, setCount] = useState('5');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Rec | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!subject.trim()) {
      setError('Subject is required.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await india.post('/student/engineering/viva', {
        subject: subject.trim(),
        ...(topic.trim() ? { topic: topic.trim() } : {}),
        count: num(count, 5),
      });
      const unwrapped = unwrapResult(res);
      setResult(asRec(unwrapped.viva ?? unwrapped));
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const questions = result ? listOf<Rec>(result, 'questions') : [];

  return (
    <div className="grid gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <Card title="Viva generator">
        <form className="space-y-3" onSubmit={handleSubmit} noValidate>
          <TextField label="Subject" value={subject} onChange={setSubject} required />
          <TextField label="Topic (optional)" value={topic} onChange={setTopic} />
          <TextField label="Question count" type="number" value={count} onChange={setCount} />
          <ErrorAlert message={error} />
          <Button type="submit" disabled={busy}>
            {busy ? 'Generating…' : 'Generate viva questions'}
          </Button>
        </form>
      </Card>
      <Card title="Viva questions">
        {!result ? (
          <p className="text-sm text-text-secondary">
            Generate questions to practise viva answers.
          </p>
        ) : questions.length === 0 ? (
          <DataView data={result} />
        ) : (
          <ol className="space-y-3">
            {questions.map((question, index) => (
              <li
                key={str(question.id, `vq-${index}`)}
                className="rounded-lg border border-border-light p-3"
              >
                <div className="text-sm font-medium text-text-primary">
                  {index + 1}. {str(question.question ?? question.prompt ?? question.text)}
                </div>
                {question.answer ? (
                  <details className="mt-2 text-xs text-text-secondary">
                    <summary className="cursor-pointer text-text-primary">Expected answer</summary>
                    <p className="mt-1 whitespace-pre-wrap">{str(question.answer)}</p>
                  </details>
                ) : null}
                {question.explanation ? (
                  <p className="mt-1 text-xs text-text-secondary">{str(question.explanation)}</p>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}

function SolverPanel() {
  const [problem, setProblem] = useState('');
  const [subject, setSubject] = useState('auto');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Rec | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!problem.trim()) {
      setError('Enter a problem to solve.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await india.post('/student/engineering/solve', {
        problem: problem.trim(),
        subject,
      });
      const unwrapped = unwrapResult(res);
      setResult(asRec(unwrapped.solution ?? unwrapped));
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title="STEM solver">
        <form className="space-y-3" onSubmit={handleSubmit} noValidate>
          <SelectField
            label="Subject"
            value={subject}
            onChange={setSubject}
            options={[
              { value: 'auto', label: 'Auto-detect' },
              { value: 'mathematics', label: 'Mathematics' },
              { value: 'physics', label: 'Physics' },
              { value: 'chemistry', label: 'Chemistry' },
              { value: 'unit_conversion', label: 'Unit conversion' },
            ]}
          />
          <TextAreaField
            label="Problem"
            value={problem}
            onChange={setProblem}
            rows={5}
            placeholder="e.g. Solve 2x + 5 = 17, integrate x^2 dx, or 5 km to m"
          />
          <ErrorAlert message={error} />
          <Button type="submit" disabled={busy}>
            {busy ? 'Solving…' : 'Solve problem'}
          </Button>
        </form>
      </Card>
      <Card title="Solution">
        {result ? (
          <DataView data={result} />
        ) : (
          <p className="text-sm text-text-secondary">Step-by-step working will appear here.</p>
        )}
      </Card>
    </div>
  );
}

function flattenPractice(res: unknown): Rec[] {
  const raw = unwrapResult(res);
  const sets = listOf<Rec>(res, 'practices', 'sets', 'practice', 'problems', 'items');
  if (sets.length === 0 && Array.isArray(raw.questions)) {
    sets.push(raw);
  }
  const out: Rec[] = [];
  for (const set of sets) {
    if (Array.isArray(set.questions)) {
      for (const question of set.questions as unknown[]) {
        out.push({ ...asRec(question), track: set.track, setTopic: set.topic });
      }
    } else {
      out.push(set);
    }
  }
  return out;
}

function PracticeJudge({ title, track }: { title: string; track?: string }) {
  const [output, setOutput] = useState('');
  const [result, setResult] = useState<Rec | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleCheck = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await india.post('/student/engineering/coding-practice/judge', {
        questionTitle: title,
        ...(track ? { track } : {}),
        actualOutput: output,
      });
      const unwrapped = unwrapResult(res);
      setResult(asRec(unwrapped.result ?? unwrapped));
    } catch (err) {
      setResult(null);
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={handleCheck} noValidate>
      <div className="min-w-[10rem] flex-1">
        <TextField
          label="Your output"
          value={output}
          onChange={setOutput}
          placeholder="e.g. [0,1]"
        />
      </div>
      <Button type="submit" size="sm" variant="outline" disabled={busy}>
        {busy ? 'Checking…' : 'Check output'}
      </Button>
      {error ? <p className="text-xs text-text-secondary">{error}</p> : null}
      {result ? (
        <p className="text-xs text-text-primary">
          {result.passed === true ? 'Passed' : 'Not yet'}
          {typeof result.reason === 'string' && result.reason !== '' ? `: ${result.reason}` : ''}
        </p>
      ) : null}
    </form>
  );
}

function PracticePanel() {
  const [topic, setTopic] = useState('');
  const [track, setTrack] = useState('dsa');
  const [difficulty, setDifficulty] = useState('medium');
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const {
    data,
    loading,
    error: loadError,
    reload,
  } = useAsync(async () => {
    const res = await india.get('/student/engineering/coding-practice');
    return { problems: flattenPractice(res) };
  }, []);

  const problems = useMemo(() => data?.problems ?? [], [data]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setActionError(null);
    try {
      await india.post('/student/engineering/coding-practice', {
        track,
        ...(topic.trim() ? { topic: topic.trim() } : {}),
        difficulty,
      });
      setTopic('');
      reload();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <ErrorAlert message={loadError ?? actionError} />
      <div className="grid gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <Card title="New practice problem">
          <form className="space-y-3" onSubmit={handleSubmit} noValidate>
            <TextField
              label="Topic (optional)"
              value={topic}
              onChange={setTopic}
              placeholder="e.g. Arrays, SQL joins"
            />
            <SelectField
              label="Track"
              value={track}
              onChange={setTrack}
              options={[
                { value: 'dsa', label: 'DSA / Coding' },
                { value: 'sql', label: 'SQL' },
                { value: 'dbms', label: 'DBMS' },
                { value: 'gate', label: 'GATE' },
                { value: 'placement', label: 'Placement / Aptitude' },
              ]}
            />
            <SelectField
              label="Difficulty"
              value={difficulty}
              onChange={setDifficulty}
              options={[
                { value: 'easy', label: 'Easy' },
                { value: 'medium', label: 'Medium' },
                { value: 'hard', label: 'Hard' },
              ]}
            />
            <ErrorAlert message={error} />
            <Button type="submit" disabled={busy}>
              {busy ? 'Generating…' : 'Generate practice'}
            </Button>
          </form>
        </Card>
        <Card title="Practice problems">
          {loading && problems.length === 0 ? (
            <p className="text-sm text-text-secondary">Loading practice problems…</p>
          ) : problems.length === 0 ? (
            <p className="text-sm text-text-secondary">No practice problems yet.</p>
          ) : (
            <ul className="space-y-3">
              {problems.map((problem, index) => (
                <li
                  key={str(problem.id, `prob-${index}`)}
                  className="rounded-lg border border-border-light p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-sm font-medium text-text-primary">
                      {str(problem.title ?? problem.topic ?? problem.name, `Problem ${index + 1}`)}
                    </div>
                    <div className="text-xs text-text-secondary">
                      {[str(problem.exam), str(problem.difficulty), str(problem.topic)]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  {problem.prompt || problem.question || problem.statement ? (
                    <p className="mt-2 whitespace-pre-wrap text-sm text-text-primary">
                      {str(problem.prompt ?? problem.question ?? problem.statement)}
                    </p>
                  ) : null}
                  {problem.sampleInput ? (
                    <p className="mt-1 text-xs text-text-secondary">
                      Input: {str(problem.sampleInput)}
                      {problem.sampleOutput ? ` → ${str(problem.sampleOutput)}` : ''}
                    </p>
                  ) : null}
                  {str(problem.title) ? (
                    <PracticeJudge title={str(problem.title)} track={str(problem.track)} />
                  ) : null}
                  {problem.hint || problem.hints ? (
                    <details className="mt-2 text-xs text-text-secondary">
                      <summary className="cursor-pointer text-text-primary">Hint</summary>
                      <div className="mt-1">
                        <DataView data={problem.hints ?? problem.hint} />
                      </div>
                    </details>
                  ) : null}
                  {problem.approach ||
                  problem.solutionOutline ||
                  problem.solution ||
                  problem.answer ? (
                    <details className="mt-1 text-xs text-text-secondary">
                      <summary className="cursor-pointer text-text-primary">Solution</summary>
                      <div className="mt-1 space-y-2">
                        {problem.approach ? <DataView data={problem.approach} /> : null}
                        {problem.solutionOutline ? (
                          <DataView data={problem.solutionOutline} />
                        ) : null}
                        {problem.complexity ? <DataView data={problem.complexity} /> : null}
                        {problem.solution || problem.answer ? (
                          <DataView data={problem.solution ?? problem.answer} />
                        ) : null}
                      </div>
                    </details>
                  ) : null}
                  {!problem.prompt && !problem.question && !problem.statement ? (
                    <div className="mt-2">
                      <DataView data={problem} />
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function EngineeringWorkspace() {
  const [activeTab, setActiveTab] = useState('lab-report');
  const tabs: WorkspaceTab[] = [
    {
      id: 'lab-report',
      label: 'Lab Report',
      icon: <FlaskConical className="size-3.5" aria-hidden="true" />,
    },
    { id: 'viva', label: 'Viva', icon: <Mic className="size-3.5" aria-hidden="true" /> },
    {
      id: 'solver',
      label: 'STEM Solver',
      icon: <Calculator className="size-3.5" aria-hidden="true" />,
    },
    { id: 'practice', label: 'Practice', icon: <Code2 className="size-3.5" aria-hidden="true" /> },
  ];

  return (
    <WorkspaceShell
      title="Engineering toolkit"
      description="Lab reports, viva practice, STEM problem solving and coding/DSA/GATE practice."
      icon={<ClipboardList className="size-4" aria-hidden="true" />}
      tabs={tabs}
      activeTab={activeTab}
      onTabChange={setActiveTab}
    >
      <div className="p-4 sm:p-6">
        {activeTab === 'lab-report' ? <LabReportPanel /> : null}
        {activeTab === 'viva' ? <VivaPanel /> : null}
        {activeTab === 'solver' ? <SolverPanel /> : null}
        {activeTab === 'practice' ? <PracticePanel /> : null}
      </div>
    </WorkspaceShell>
  );
}
