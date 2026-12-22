import { useMemo, useState, type FormEvent } from 'react';
import { Button } from '@librechat/client';
import { Building2, FileSpreadsheet, Lightbulb, ShieldCheck } from 'lucide-react';
import type { WorkspaceTab } from '~/components/Workspace';
import {
  Card,
  CheckboxField,
  DataView,
  ErrorAlert,
  Notice,
  SelectField,
  Stat,
  TextAreaField,
  TextField,
  asRec,
  downloadText,
  errMsg,
  india,
  listOf,
  num,
  str,
  unwrapResult,
  useAsync,
  type Rec,
} from '../student/shared';
import { WorkspaceShell } from '~/components/Workspace';

function ValidatePanel() {
  const [idea, setIdea] = useState('');
  const [market, setMarket] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Rec | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!idea.trim()) {
      setError('Describe your business idea first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await india.post('/founder/validate', {
        idea: idea.trim(),
        ...(market.trim() ? { market: market.trim() } : {}),
        currency: 'INR',
      });
      setResult(asRec(unwrapResult(res)));
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const scorecard = asRec(result?.scorecard);
  const recommendation = asRec(result?.recommendation);
  const marketSizing = asRec(result?.marketSizing);
  const formatted = asRec(marketSizing.formatted);
  const risks = Array.isArray(result?.risks)
    ? (result?.risks as unknown[]).map((item) => asRec(item))
    : [];

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <Card title="Idea validator">
          <form className="space-y-3" onSubmit={handleSubmit} noValidate>
            <TextAreaField
              label="Business idea"
              value={idea}
              onChange={setIdea}
              rows={5}
              placeholder="Describe the customer, the problem and your solution in a few sentences."
            />
            <TextField
              label="Target market / location (optional)"
              value={market}
              onChange={setMarket}
              placeholder="e.g. Tier-2 cities in Maharashtra"
            />
            <ErrorAlert message={error} />
            <Button type="submit" disabled={busy}>
              {busy ? 'Validating…' : 'Validate idea'}
            </Button>
          </form>
        </Card>
        <Card title="How it works">
          <p className="text-sm text-text-secondary">
            Get a transparent scorecard, India market sizing (TAM/SAM/SOM), pricing suggestions,
            risks and a go / conditional-go / no-go recommendation with stated assumptions.
          </p>
        </Card>
      </div>

      {result ? (
        <Card title="Validation report">
          <div className="mb-4 grid gap-3 sm:grid-cols-4">
            <Stat label="Score" value={`${num(scorecard.total, 0)} / ${num(scorecard.max, 100)}`} />
            <Stat label="Band" value={str(scorecard.band, '—')} />
            <Stat label="Verdict" value={str(recommendation.verdict, '—')} />
            <Stat label="Confidence" value={str(recommendation.confidence, '—')} />
          </div>
          {marketSizing.formatted ? (
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <Stat label="TAM" value={str(formatted.tam, '—')} />
              <Stat label="SAM" value={str(formatted.sam, '—')} />
              <Stat label="SOM" value={str(formatted.som, '—')} />
            </div>
          ) : null}
          {risks.length > 0 ? (
            <div className="mb-4 space-y-2">
              <h3 className="text-sm font-semibold text-text-primary">Key risks</h3>
              <ul className="space-y-2">
                {risks.map((risk, index) => (
                  <li key={index} className="rounded-lg border border-border-light p-3 text-sm">
                    <div className="font-medium text-text-primary">
                      {str(risk.category)} ·{' '}
                      <span className="text-status-warning">{str(risk.severity)}</span>
                    </div>
                    <p className="mt-1 text-text-primary">{str(risk.risk)}</p>
                    <p className="mt-1 text-xs text-text-secondary">
                      Mitigation: {str(risk.mitigation)}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {result.disclaimer ? (
            <div className="mb-4">
              <Notice variant="neutral">{str(result.disclaimer)}</Notice>
            </div>
          ) : null}
          <DataView data={result} />
        </Card>
      ) : null}
    </div>
  );
}

function BusinessPlanPanel() {
  const [idea, setIdea] = useState('');
  const [includeFinancials, setIncludeFinancials] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Rec | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!idea.trim()) {
      setError('Describe your business idea first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await india.post('/founder/business-plan', {
        idea: idea.trim(),
        includeFinancials,
      });
      setResult(asRec(unwrapResult(res)));
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const sections = Array.isArray(result?.sections)
    ? (result?.sections as unknown[]).map((item) => asRec(item))
    : [];

  const downloadPlan = () => {
    if (!result) return;
    const md = [
      `# ${str(result.title, 'Business Plan')}`,
      ...sections.map((section) => `\n## ${str(section.title)}\n\n${str(section.content)}`),
    ].join('\n');
    downloadText('business-plan.md', md, 'text/markdown');
  };

  return (
    <div className="space-y-4">
      <Card title="Business plan / DPR generator">
        <form className="space-y-3" onSubmit={handleSubmit} noValidate>
          <TextAreaField
            label="Business idea"
            value={idea}
            onChange={setIdea}
            rows={4}
            placeholder="Describe what you sell, to whom and how you make money."
          />
          <CheckboxField
            label="Include financial projections"
            checked={includeFinancials}
            onChange={setIncludeFinancials}
          />
          <ErrorAlert message={error} />
          <Button type="submit" disabled={busy}>
            {busy ? 'Generating…' : 'Generate business plan'}
          </Button>
        </form>
      </Card>

      {result ? (
        <Card
          title={str(result.title, 'Business plan')}
          actions={
            <Button type="button" size="sm" variant="outline" onClick={downloadPlan}>
              Download markdown
            </Button>
          }
        >
          <div className="space-y-4">
            {sections.map((section, index) => (
              <section
                key={str(section.id, `section-${index}`)}
                className="rounded-lg border border-border-light p-3"
              >
                <h3 className="text-sm font-semibold text-text-primary">{str(section.title)}</h3>
                <p className="mt-1 whitespace-pre-wrap text-sm text-text-secondary">
                  {str(section.content)}
                </p>
              </section>
            ))}
            {result.financials ? (
              <div>
                <h3 className="mb-2 text-sm font-semibold text-text-primary">
                  Financial projections
                </h3>
                <DataView data={result.financials} />
              </div>
            ) : null}
            {result.disclaimer ? <Notice variant="neutral">{str(result.disclaimer)}</Notice> : null}
          </div>
        </Card>
      ) : null}
    </div>
  );
}

const emptyProfile = {
  entityType: 'proprietorship',
  gender: 'male',
  category: 'general',
  state: '',
  sector: '',
  stage: 'idea',
  udyamRegistered: false,
  turnoverInr: '',
  yearsInOperation: '',
};

function SchemesPanel() {
  const [profile, setProfile] = useState(emptyProfile);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [matchResult, setMatchResult] = useState<Rec | null>(null);
  const [matching, setMatching] = useState(false);

  const { data, loading, error, reload } = useAsync(async () => {
    const res = await india.get('/founder/schemes');
    return { schemes: listOf<Rec>(res, 'schemes') };
  }, []);

  const schemes = useMemo(() => data?.schemes ?? [], [data]);
  const matches = Array.isArray(matchResult?.matches)
    ? (matchResult?.matches as unknown[]).map((item) => asRec(item))
    : [];
  const summary = asRec(matchResult?.summary);

  const setField = <K extends keyof typeof emptyProfile>(key: K, value: (typeof emptyProfile)[K]) =>
    setProfile((prev) => ({ ...prev, [key]: value }));

  const handleMatch = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMatching(true);
    setMatchError(null);
    try {
      const res = await india.post('/founder/schemes/match', {
        profile: {
          entityType: profile.entityType,
          gender: profile.gender,
          category: profile.category,
          state: profile.state.trim(),
          sector: profile.sector.trim(),
          stage: profile.stage,
          udyamRegistered: profile.udyamRegistered,
          ...(profile.turnoverInr.trim() ? { turnoverInr: num(profile.turnoverInr) } : {}),
          ...(profile.yearsInOperation.trim()
            ? { yearsInOperation: num(profile.yearsInOperation) }
            : {}),
        },
      });
      setMatchResult(asRec(unwrapResult(res)));
    } catch (err) {
      setMatchError(errMsg(err));
    } finally {
      setMatching(false);
    }
  };

  return (
    <div className="space-y-4">
      <ErrorAlert message={error} />

      <div className="grid gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <Card title="Find schemes for you">
          <form className="space-y-3" onSubmit={handleMatch} noValidate>
            <SelectField
              label="Entity type"
              value={profile.entityType}
              onChange={(v) => setField('entityType', v)}
              options={[
                { value: 'individual', label: 'Individual' },
                { value: 'proprietorship', label: 'Proprietorship' },
                { value: 'partnership', label: 'Partnership' },
                { value: 'llp', label: 'LLP' },
                { value: 'pvt_ltd', label: 'Private Limited' },
                { value: 'company', label: 'Company' },
              ]}
            />
            <div className="grid grid-cols-2 gap-3">
              <SelectField
                label="Gender"
                value={profile.gender}
                onChange={(v) => setField('gender', v)}
                options={[
                  { value: 'female', label: 'Female' },
                  { value: 'male', label: 'Male' },
                  { value: 'other', label: 'Other' },
                ]}
              />
              <SelectField
                label="Category"
                value={profile.category}
                onChange={(v) => setField('category', v)}
                options={[
                  { value: 'general', label: 'General' },
                  { value: 'sc', label: 'SC' },
                  { value: 'st', label: 'ST' },
                  { value: 'obc', label: 'OBC' },
                  { value: 'minority', label: 'Minority' },
                  { value: 'women', label: 'Women' },
                ]}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="State"
                value={profile.state}
                onChange={(v) => setField('state', v)}
              />
              <TextField
                label="Sector"
                value={profile.sector}
                onChange={(v) => setField('sector', v)}
              />
            </div>
            <SelectField
              label="Stage"
              value={profile.stage}
              onChange={(v) => setField('stage', v)}
              options={[
                { value: 'idea', label: 'Idea' },
                { value: 'early', label: 'Early revenue' },
                { value: 'growth', label: 'Growth' },
              ]}
            />
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label="Annual turnover (INR)"
                type="number"
                value={profile.turnoverInr}
                onChange={(v) => setField('turnoverInr', v)}
              />
              <TextField
                label="Years in operation"
                type="number"
                value={profile.yearsInOperation}
                onChange={(v) => setField('yearsInOperation', v)}
              />
            </div>
            <CheckboxField
              label="Udyam registered"
              checked={profile.udyamRegistered}
              onChange={(v) => setField('udyamRegistered', v)}
            />
            <ErrorAlert message={matchError} />
            <Button type="submit" disabled={matching}>
              {matching ? 'Matching…' : 'Match schemes'}
            </Button>
          </form>
        </Card>

        <Card title="Scheme matches">
          {!matchResult ? (
            <p className="text-sm text-text-secondary">
              Fill your profile to see eligible government schemes and loans.
            </p>
          ) : (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-4">
                <Stat label="Eligible" value={num(summary.eligible, 0)} />
                <Stat label="Likely" value={num(summary.likely, 0)} />
                <Stat label="Needs info" value={num(summary.needsInfo, 0)} />
                <Stat label="Not eligible" value={num(summary.notEligible, 0)} />
              </div>
              <ul className="space-y-2">
                {matches.map((scheme, index) => (
                  <li
                    key={str(scheme.id, `match-${index}`)}
                    className="rounded-lg border border-border-light p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-sm font-medium text-text-primary">
                        {str(scheme.name)}
                      </div>
                      <span className="rounded bg-surface-tertiary px-2 py-0.5 text-xs text-text-secondary">
                        {str(scheme.status)}
                      </span>
                    </div>
                    <div className="text-xs text-text-secondary">{str(scheme.provider)}</div>
                    {Array.isArray(scheme.reasons) && scheme.reasons.length > 0 ? (
                      <ul className="mt-1 list-disc pl-5 text-xs text-text-secondary">
                        {(scheme.reasons as unknown[]).map((reason, reasonIndex) => (
                          <li key={reasonIndex}>{str(reason)}</li>
                        ))}
                      </ul>
                    ) : null}
                    {Array.isArray(scheme.missing) && scheme.missing.length > 0 ? (
                      <p className="mt-1 text-xs text-status-warning">
                        Missing: {(scheme.missing as unknown[]).map((item) => str(item)).join(', ')}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
              {matchResult.disclaimer ? (
                <Notice variant="neutral">{str(matchResult.disclaimer)}</Notice>
              ) : null}
            </div>
          )}
        </Card>
      </div>

      <Card
        title="Scheme catalog"
        actions={
          <Button type="button" size="sm" variant="outline" onClick={reload}>
            Refresh
          </Button>
        }
      >
        {loading && schemes.length === 0 ? (
          <p className="text-sm text-text-secondary">Loading schemes…</p>
        ) : schemes.length === 0 ? (
          <p className="text-sm text-text-secondary">No schemes available.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {schemes.map((scheme, index) => (
              <li
                key={str(scheme.id, `scheme-${index}`)}
                className="rounded-lg border border-border-light p-3"
              >
                <div className="text-sm font-medium text-text-primary">{str(scheme.name)}</div>
                <div className="text-xs text-text-secondary">
                  {str(scheme.provider)} · {str(scheme.category)}
                </div>
                <p className="mt-2 text-sm text-text-primary">{str(scheme.description)}</p>
                {Array.isArray(scheme.benefits) && scheme.benefits.length > 0 ? (
                  <ul className="mt-2 list-disc pl-5 text-xs text-text-secondary">
                    {(scheme.benefits as unknown[]).map((benefit, benefitIndex) => (
                      <li key={benefitIndex}>{str(benefit)}</li>
                    ))}
                  </ul>
                ) : null}
                {scheme.eligibilitySummary ? (
                  <p className="mt-2 text-xs text-text-secondary">
                    <span className="font-semibold text-text-primary">Eligibility: </span>
                    {str(scheme.eligibilitySummary)}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export default function FounderWorkspace() {
  const [activeTab, setActiveTab] = useState('validate');
  const tabs: WorkspaceTab[] = [
    {
      id: 'validate',
      label: 'Idea Validator',
      icon: <Lightbulb className="size-3.5" aria-hidden="true" />,
    },
    {
      id: 'business-plan',
      label: 'Business Plan',
      icon: <FileSpreadsheet className="size-3.5" aria-hidden="true" />,
    },
    {
      id: 'schemes',
      label: 'Schemes',
      icon: <ShieldCheck className="size-3.5" aria-hidden="true" />,
    },
  ];

  return (
    <WorkspaceShell
      title="Founder workspace"
      description="Validate your idea, generate a business plan/DPR and match government schemes."
      icon={<Building2 className="size-4" aria-hidden="true" />}
      tabs={tabs}
      activeTab={activeTab}
      onTabChange={setActiveTab}
    >
      <div className="p-4 sm:p-6">
        {activeTab === 'validate' ? <ValidatePanel /> : null}
        {activeTab === 'business-plan' ? <BusinessPlanPanel /> : null}
        {activeTab === 'schemes' ? <SchemesPanel /> : null}
      </div>
    </WorkspaceShell>
  );
}
