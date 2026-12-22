import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '@librechat/client';
import {
  Card,
  DataView,
  ErrorAlert,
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
  type Rec,
} from './shared';

const STATUS_OPTIONS = [
  { value: 'saved', label: 'Saved' },
  { value: 'applied', label: 'Applied' },
  { value: 'screening', label: 'Screening' },
  { value: 'interview', label: 'Interview' },
  { value: 'offer', label: 'Offer' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'withdrawn', label: 'Withdrawn' },
];

const emptyJob = {
  company: '',
  role: '',
  type: 'job',
  status: 'saved',
  location: '',
  ctc: '',
  notes: '',
};

export default function PlacementTab() {
  const [jobForm, setJobForm] = useState(emptyJob);
  const [jobError, setJobError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [savingJob, setSavingJob] = useState(false);

  const [resumeForm, setResumeForm] = useState({
    name: '',
    targetRole: '',
    email: '',
    phone: '',
    skills: '',
    projects: '',
    experience: '',
    education: '',
  });
  const [resumeError, setResumeError] = useState<string | null>(null);
  const [resumeResult, setResumeResult] = useState<Rec | null>(null);
  const [buildingResume, setBuildingResume] = useState(false);

  const [interviewRole, setInterviewRole] = useState('');
  const [interviewMode, setInterviewMode] = useState('mixed');
  const [interviewError, setInterviewError] = useState<string | null>(null);
  const [interviewResult, setInterviewResult] = useState<Rec | null>(null);
  const [generatingInterview, setGeneratingInterview] = useState(false);

  const { data, loading, error, reload } = useAsync(async () => {
    const res = await india.get('/student/placement/jobs');
    return { jobs: listOf<Rec>(res, 'jobs', 'applications') };
  }, []);

  const jobs = useMemo(() => data?.jobs ?? [], [data]);

  const handleJobSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!jobForm.company.trim() || !jobForm.role.trim()) {
      setJobError('Company and role are required.');
      return;
    }
    setSavingJob(true);
    setJobError(null);
    setActionError(null);
    try {
      await india.post('/student/placement/jobs', {
        company: jobForm.company.trim(),
        role: jobForm.role.trim(),
        type: jobForm.type,
        status: jobForm.status,
        ...(jobForm.location.trim() ? { location: jobForm.location.trim() } : {}),
        ...(jobForm.ctc.trim() ? { ctc: jobForm.ctc.trim() } : {}),
        ...(jobForm.notes.trim() ? { notes: jobForm.notes.trim() } : {}),
      });
      setJobForm(emptyJob);
      reload();
    } catch (err) {
      setJobError(errMsg(err));
    } finally {
      setSavingJob(false);
    }
  };

  const updateJobStatus = async (job: Rec, status: string) => {
    setActionError(null);
    try {
      await india.patch(`/student/placement/jobs/${encodeURIComponent(str(job.id))}`, { status });
      reload();
    } catch (err) {
      setActionError(errMsg(err));
    }
  };

  const handleResumeSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!resumeForm.name.trim()) {
      setResumeError('Name is required.');
      return;
    }
    setBuildingResume(true);
    setResumeError(null);
    try {
      const res = await india.post('/student/placement/resume', {
        name: resumeForm.name.trim(),
        targetRole: resumeForm.targetRole.trim(),
        email: resumeForm.email.trim(),
        phone: resumeForm.phone.trim(),
        skills: resumeForm.skills,
        projects: resumeForm.projects,
        experience: resumeForm.experience,
        education: resumeForm.education,
      });
      const unwrapped = unwrapResult(res);
      setResumeResult(asRec(unwrapped.resume ?? unwrapped));
    } catch (err) {
      setResumeError(errMsg(err));
    } finally {
      setBuildingResume(false);
    }
  };

  const handleInterviewSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!interviewRole.trim()) {
      setInterviewError('Role is required.');
      return;
    }
    setGeneratingInterview(true);
    setInterviewError(null);
    try {
      const res = await india.post('/student/placement/mock-interview', {
        role: interviewRole.trim(),
        mode: interviewMode,
      });
      const unwrapped = unwrapResult(res);
      setInterviewResult(asRec(unwrapped.interview ?? unwrapped));
    } catch (err) {
      setInterviewError(errMsg(err));
    } finally {
      setGeneratingInterview(false);
    }
  };

  const ats = asRec(resumeResult?.ats);
  const interviewQuestions = Array.isArray(interviewResult?.questions)
    ? (interviewResult?.questions as unknown[]).map((item) => asRec(item))
    : [];
  const prepTips = Array.isArray(interviewResult?.preparationTips)
    ? (interviewResult?.preparationTips as unknown[])
    : [];

  return (
    <div className="space-y-4">
      <ErrorAlert message={error ?? actionError} />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card title="Job tracker">
          {loading && jobs.length === 0 ? (
            <p className="text-sm text-text-secondary">Loading jobs…</p>
          ) : jobs.length === 0 ? (
            <p className="text-sm text-text-secondary">No jobs tracked yet.</p>
          ) : (
            <ul className="space-y-2">
              {jobs.map((job, index) => (
                <li
                  key={str(job.id, `job-${index}`)}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border-light p-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-text-primary">
                      {str(job.role)} · {str(job.company)}
                    </div>
                    <div className="text-xs text-text-secondary">
                      {str(job.type, 'job')}
                      {job.location ? ` · ${str(job.location)}` : ''}
                      {job.ctc ? ` · ${str(job.ctc)}` : ''}
                      {job.stipend ? ` · ${str(job.stipend)}` : ''}
                      {job.notes ? ` · ${str(job.notes)}` : ''}
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-text-secondary">
                    <span className="sr-only">Status for {str(job.role)}</span>
                    <select
                      aria-label={`Status for ${str(job.role)}`}
                      value={str(job.status, 'saved')}
                      onChange={(event) => updateJobStatus(job, event.target.value)}
                      className="h-8 rounded-lg border border-border-light bg-surface-secondary px-2 text-xs text-text-primary"
                    >
                      {STATUS_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Add job">
          <form className="space-y-3" onSubmit={handleJobSubmit} noValidate>
            <TextField
              label="Company"
              value={jobForm.company}
              onChange={(v) => setJobForm((prev) => ({ ...prev, company: v }))}
              required
            />
            <TextField
              label="Role"
              value={jobForm.role}
              onChange={(v) => setJobForm((prev) => ({ ...prev, role: v }))}
              required
            />
            <div className="grid grid-cols-2 gap-3">
              <SelectField
                label="Type"
                value={jobForm.type}
                onChange={(v) => setJobForm((prev) => ({ ...prev, type: v }))}
                options={[
                  { value: 'job', label: 'Job' },
                  { value: 'internship', label: 'Internship' },
                ]}
              />
              <SelectField
                label="Status"
                value={jobForm.status}
                onChange={(v) => setJobForm((prev) => ({ ...prev, status: v }))}
                options={STATUS_OPTIONS}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="Location"
                value={jobForm.location}
                onChange={(v) => setJobForm((prev) => ({ ...prev, location: v }))}
              />
              <TextField
                label="CTC / stipend"
                value={jobForm.ctc}
                onChange={(v) => setJobForm((prev) => ({ ...prev, ctc: v }))}
              />
            </div>
            <TextField
              label="Notes"
              value={jobForm.notes}
              onChange={(v) => setJobForm((prev) => ({ ...prev, notes: v }))}
            />
            <ErrorAlert message={jobError} />
            <Button type="submit" disabled={savingJob}>
              {savingJob ? 'Saving…' : 'Add job'}
            </Button>
          </form>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="ATS resume builder">
          <form className="space-y-3" onSubmit={handleResumeSubmit} noValidate>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label="Full name"
                value={resumeForm.name}
                onChange={(v) => setResumeForm((prev) => ({ ...prev, name: v }))}
                required
              />
              <TextField
                label="Target role"
                value={resumeForm.targetRole}
                onChange={(v) => setResumeForm((prev) => ({ ...prev, targetRole: v }))}
              />
              <TextField
                label="Email"
                value={resumeForm.email}
                onChange={(v) => setResumeForm((prev) => ({ ...prev, email: v }))}
              />
              <TextField
                label="Phone"
                value={resumeForm.phone}
                onChange={(v) => setResumeForm((prev) => ({ ...prev, phone: v }))}
              />
            </div>
            <TextAreaField
              label="Skills (comma separated)"
              value={resumeForm.skills}
              onChange={(v) => setResumeForm((prev) => ({ ...prev, skills: v }))}
              rows={2}
            />
            <TextAreaField
              label="Projects (one per line)"
              value={resumeForm.projects}
              onChange={(v) => setResumeForm((prev) => ({ ...prev, projects: v }))}
              rows={3}
            />
            <TextAreaField
              label="Experience (one per line)"
              value={resumeForm.experience}
              onChange={(v) => setResumeForm((prev) => ({ ...prev, experience: v }))}
              rows={2}
            />
            <TextAreaField
              label="Education (one per line)"
              value={resumeForm.education}
              onChange={(v) => setResumeForm((prev) => ({ ...prev, education: v }))}
              rows={2}
            />
            <ErrorAlert message={resumeError} />
            <Button type="submit" disabled={buildingResume}>
              {buildingResume ? 'Building…' : 'Build ATS resume'}
            </Button>
          </form>
          {resumeResult ? (
            <div className="mt-4 space-y-3 border-t border-border-light pt-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat label="ATS score" value={num(ats.score, 0)} />
                <Stat label="Grade" value={str(ats.grade, '—')} />
                <Stat label="Keyword match" value={`${num(ats.keywordMatchPercent, 0)}%`} />
              </div>
              {resumeResult.summary ? (
                <p className="text-sm text-text-primary">{str(resumeResult.summary)}</p>
              ) : null}
              <DataView data={resumeResult} />
            </div>
          ) : null}
        </Card>

        <Card title="Mock interview">
          <form className="space-y-3" onSubmit={handleInterviewSubmit} noValidate>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                label="Role"
                value={interviewRole}
                onChange={setInterviewRole}
                placeholder="e.g. Software Engineer"
                required
              />
              <SelectField
                label="Mode"
                value={interviewMode}
                onChange={setInterviewMode}
                options={[
                  { value: 'mixed', label: 'Mixed' },
                  { value: 'hr', label: 'HR' },
                  { value: 'technical', label: 'Technical' },
                ]}
              />
            </div>
            <ErrorAlert message={interviewError} />
            <Button type="submit" disabled={generatingInterview}>
              {generatingInterview ? 'Preparing…' : 'Generate mock interview'}
            </Button>
          </form>
          {interviewResult ? (
            <div className="mt-4 space-y-3 border-t border-border-light pt-4">
              <div className="text-sm text-text-secondary">
                {str(interviewResult.role)} · {str(interviewResult.mode)} ·{' '}
                {interviewQuestions.length} questions
              </div>
              <ol className="space-y-3">
                {interviewQuestions.map((question, index) => (
                  <li
                    key={str(question.id, `iq-${index}`)}
                    className="rounded-lg border border-border-light p-3"
                  >
                    <div className="text-xs uppercase text-text-secondary">
                      {str(question.type, 'question')}
                    </div>
                    <div className="text-sm font-medium text-text-primary">
                      {index + 1}. {str(question.question)}
                    </div>
                    {Array.isArray(question.tips) && question.tips.length > 0 ? (
                      <ul className="mt-1 list-disc pl-5 text-xs text-text-secondary">
                        {(question.tips as unknown[]).map((tip, tipIndex) => (
                          <li key={tipIndex}>{str(tip)}</li>
                        ))}
                      </ul>
                    ) : null}
                    {question.modelAnswer ? (
                      <details className="mt-2 text-xs text-text-secondary">
                        <summary className="cursor-pointer text-text-primary">Model answer</summary>
                        <p className="mt-1 whitespace-pre-wrap">{str(question.modelAnswer)}</p>
                      </details>
                    ) : null}
                  </li>
                ))}
              </ol>
              {prepTips.length > 0 ? (
                <div>
                  <h3 className="text-xs font-semibold uppercase text-text-secondary">
                    Preparation tips
                  </h3>
                  <ul className="mt-1 list-disc pl-5 text-sm text-text-primary">
                    {prepTips.map((tip, index) => (
                      <li key={index}>{str(tip)}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
