import { createStore, Provider as JotaiProvider } from 'jotai';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TOptions } from 'i18next';
import type { ResearchPlan, ResearchReport, ResearchStep } from '../types';
import type { DeepResearchExecutor } from '../api';
import { DEEP_RESEARCH_FALLBACKS, DEEP_RESEARCH_LABELS } from '../labels';
import DeepResearchView from '../DeepResearchView';
import { createInMemoryExecutor } from '../api';
import i18n from '~/locales/i18n';

jest.mock('~/utils', () => ({
  cn: (...inputs: unknown[]) => inputs.filter(Boolean).join(' '),
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), log: jest.fn(), debug: jest.fn() },
}));
jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useMediaQuery: () => false,
  useAvatar: () => ({}),
  useDelayedRender: () => false,
  useCombobox: () => ({}),
  useToast: () => ({}),
}));
jest.mock('~/store', () => ({ chatDirectionAtom: {}, fontSizeAtom: {}, toastState: {} }));
jest.mock('~/common', () => ({ ESide: {}, NotificationSeverity: {} }));

const t = i18n.t.bind(i18n) as (key: string, options?: TOptions) => string;
const L = Object.fromEntries(
  Object.entries(DEEP_RESEARCH_LABELS).map(([name, key]) => [
    name,
    t(key, { defaultValue: DEEP_RESEARCH_FALLBACKS[name as keyof typeof DEEP_RESEARCH_LABELS] }),
  ]),
) as Record<keyof typeof DEEP_RESEARCH_LABELS, string>;

function makeStep(id: string, title: string): ResearchStep {
  return { id, title, query: `${title} query`, status: 'pending', progress: 0 };
}

function makePlan(topic: string, count = 2): ResearchPlan {
  return {
    id: 'plan-1',
    topic,
    steps: Array.from({ length: count }, (_value, index) =>
      makeStep(`step-${index + 1}`, `${topic} step ${index + 1}`),
    ),
  };
}

function makeReport(plan: ResearchPlan): ResearchReport {
  return {
    planId: plan.id,
    title: `Research report: ${plan.topic}`,
    summary: 'All done.',
    sections: [],
    citations: [],
    generatedAt: '2026-01-01T00:00:00.000Z',
  };
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
}

function deferred<T = void>(): Deferred<T> {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function renderView(executor: DeepResearchExecutor) {
  const store = createStore();
  const result = render(
    <JotaiProvider store={store}>
      <DeepResearchView executor={executor} />
    </JotaiProvider>,
  );
  return { store, ...result };
}

/** Types a topic and clicks Generate plan (the plan is still pending on its gate). */
function startPlanning() {
  fireEvent.change(screen.getByLabelText(L.topicLabel), { target: { value: 'Quantum' } });
  fireEvent.click(screen.getByRole('button', { name: L.generatePlan }));
}

/** Resolves the plan gate and waits for the editor to appear. */
async function resolvePlan(gate: Deferred<ResearchPlan>, plan: ResearchPlan) {
  await act(async () => {
    gate.resolve(plan);
  });
  await screen.findByDisplayValue('Quantum step 1');
}

describe('DeepResearchView', () => {
  it('renders the empty state: a topic form with a disabled generate action', () => {
    renderView({
      createPlan: jest.fn(),
      runStep: jest.fn(),
      buildReport: jest.fn(),
      askReport: jest.fn(),
    });

    expect(screen.getByRole('heading', { name: L.featureTitle })).toBeInTheDocument();
    expect(screen.getByLabelText(L.topicLabel)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: L.generatePlan })).toBeDisabled();
  });

  it('shows a planning state while the planner builds the plan', () => {
    const gate = deferred<ResearchPlan>();
    renderView({
      createPlan: jest.fn(() => gate.promise),
      runStep: jest.fn(),
      buildReport: jest.fn(),
      askReport: jest.fn(),
    });

    startPlanning();

    expect(screen.getByRole('status')).toHaveTextContent(L.planning);
    expect(screen.queryByRole('button', { name: L.generatePlan })).not.toBeInTheDocument();
  });

  it('runs a plan with live progress, announces it, then renders the report', async () => {
    const planGate = deferred<ResearchPlan>();
    const stepGate = deferred();
    const plan = makePlan('Quantum');
    const report = makeReport(plan);
    const runStep = jest.fn(async () => {
      await stepGate.promise;
      return { detail: 'done' };
    });
    const buildReport = jest.fn(async () => report);
    const executor: DeepResearchExecutor = {
      createPlan: jest.fn(() => planGate.promise),
      runStep,
      buildReport,
      askReport: jest.fn(),
    };

    renderView(executor);
    startPlanning();
    await resolvePlan(planGate, plan);

    fireEvent.click(screen.getByRole('button', { name: L.runPlan }));

    expect(screen.getByRole('button', { name: L.pause })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Running step 1 of 2');
    expect(screen.getByTestId('deep-research-step-step-1')).toBeInTheDocument();

    await act(async () => {
      stepGate.resolve();
    });

    expect(await screen.findByRole('heading', { name: L.reportHeading })).toBeInTheDocument();
    expect(screen.getByText(report.title)).toBeInTheDocument();
    expect(runStep).toHaveBeenCalledTimes(2);
    expect(buildReport).toHaveBeenCalledTimes(1);
  });

  it('pauses and resumes a running plan', async () => {
    const planGate = deferred<ResearchPlan>();
    const plan = makePlan('Quantum');
    const runStep = jest.fn(() => new Promise<{ detail?: string }>(() => undefined));
    const executor: DeepResearchExecutor = {
      createPlan: jest.fn(() => planGate.promise),
      runStep,
      buildReport: jest.fn(),
      askReport: jest.fn(),
    };

    renderView(executor);
    startPlanning();
    await resolvePlan(planGate, plan);

    fireEvent.click(screen.getByRole('button', { name: L.runPlan }));
    fireEvent.click(screen.getByRole('button', { name: L.pause }));

    expect(screen.getByRole('button', { name: L.resume })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Research paused at step 1 of 2');

    fireEvent.click(screen.getByRole('button', { name: L.resume }));

    expect(screen.getByRole('button', { name: L.pause })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Running step 1 of 2');
  });

  it('cancels a run and offers retry and start over', async () => {
    const planGate = deferred<ResearchPlan>();
    const plan = makePlan('Quantum');
    const executor: DeepResearchExecutor = {
      createPlan: jest.fn(() => planGate.promise),
      runStep: jest.fn(() => new Promise<{ detail?: string }>(() => undefined)),
      buildReport: jest.fn(),
      askReport: jest.fn(),
    };

    renderView(executor);
    startPlanning();
    await resolvePlan(planGate, plan);

    fireEvent.click(screen.getByRole('button', { name: L.runPlan }));
    fireEvent.click(screen.getByRole('button', { name: L.cancel }));

    expect(screen.getByText(L.cancelledTitle)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: L.retry })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: L.startOver })).toBeInTheDocument();
  });

  it('surfaces a failed run with the executor error and a retry', async () => {
    const planGate = deferred<ResearchPlan>();
    const failGate = deferred();
    const plan = makePlan('Quantum');
    const executor: DeepResearchExecutor = {
      createPlan: jest.fn(() => planGate.promise),
      runStep: jest.fn(async () => {
        await failGate.promise;
        throw new Error('Boom');
      }),
      buildReport: jest.fn(),
      askReport: jest.fn(),
    };

    renderView(executor);
    startPlanning();
    await resolvePlan(planGate, plan);

    fireEvent.click(screen.getByRole('button', { name: L.runPlan }));
    await act(async () => {
      failGate.resolve();
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('Boom');
    expect(screen.getByRole('button', { name: L.retry })).toBeInTheDocument();
  });

  it('starts a new research from the workspace header', async () => {
    const planGate = deferred<ResearchPlan>();
    const plan = makePlan('Quantum');
    renderView({
      createPlan: jest.fn(() => planGate.promise),
      runStep: jest.fn(),
      buildReport: jest.fn(),
      askReport: jest.fn(),
    });
    startPlanning();
    await resolvePlan(planGate, plan);

    fireEvent.click(screen.getByRole('button', { name: L.newResearch }));

    expect(screen.getByLabelText(L.topicLabel)).toHaveValue('');
    expect(screen.getByRole('button', { name: L.generatePlan })).toBeDisabled();
  });

  it('edits step queries and regenerates with the selected template and scope', async () => {
    const planGate = deferred<ResearchPlan>();
    let calls = 0;
    const createPlan = jest.fn(() => {
      calls += 1;
      return calls === 1 ? planGate.promise : new Promise<ResearchPlan>(() => undefined);
    });
    const plan = makePlan('Quantum');
    renderView({
      createPlan,
      runStep: jest.fn(),
      buildReport: jest.fn(),
      askReport: jest.fn(),
    });
    startPlanning();
    await resolvePlan(planGate, plan);

    fireEvent.change(screen.getByLabelText(`${L.stepQueryLabel} 1`), {
      target: { value: 'Updated query' },
    });
    expect(screen.getByLabelText(`${L.stepQueryLabel} 1`)).toHaveValue('Updated query');

    fireEvent.change(screen.getByLabelText(t('com_ui_deep_research_template')), {
      target: { value: 'academic' },
    });
    fireEvent.change(screen.getByTestId('deep-research-scope-region'), {
      target: { value: 'US' },
    });
    fireEvent.click(screen.getByTestId('deep-research-regenerate'));

    expect(createPlan).toHaveBeenCalledTimes(2);
    expect(createPlan).toHaveBeenLastCalledWith(
      'Quantum',
      expect.any(AbortSignal),
      'academic',
      expect.objectContaining({ region: 'US' }),
    );
    expect(screen.getByRole('status')).toHaveTextContent(L.planning);
  });

  it('shows search then synthesis phases and announces synthesis', async () => {
    const planGate = deferred<ResearchPlan>();
    const buildGate = deferred<ResearchReport>();
    const plan = makePlan('Quantum');
    const report = makeReport(plan);
    renderView({
      createPlan: jest.fn(() => planGate.promise),
      runStep: jest.fn(async () => ({ detail: 'done' })),
      buildReport: jest.fn(() => buildGate.promise),
      askReport: jest.fn(),
    });
    startPlanning();
    await resolvePlan(planGate, plan);

    fireEvent.click(screen.getByRole('button', { name: L.runPlan }));
    expect(screen.getByTestId('deep-research-phase-search')).toHaveAttribute(
      'aria-current',
      'step',
    );

    await waitFor(() =>
      expect(screen.getByTestId('deep-research-phase-synthesis')).toHaveAttribute(
        'aria-current',
        'step',
      ),
    );
    expect(screen.getByRole('status')).toHaveTextContent(L.synthesisAnnouncement);

    await act(async () => {
      buildGate.resolve(report);
    });
    expect(await screen.findByRole('heading', { name: L.reportHeading })).toBeInTheDocument();
  });

  it('retries only the failed step and finishes the report', async () => {
    const planGate = deferred<ResearchPlan>();
    const plan = makePlan('Quantum', 2);
    const report = makeReport(plan);
    let attempts = 0;
    const runStep = jest.fn(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('Boom');
      }
      return { detail: 'done' };
    });
    renderView({
      createPlan: jest.fn(() => planGate.promise),
      runStep,
      buildReport: jest.fn(async () => report),
      askReport: jest.fn(),
    });
    startPlanning();
    await resolvePlan(planGate, plan);

    fireEvent.click(screen.getByRole('button', { name: L.runPlan }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Boom');

    fireEvent.click(screen.getByTestId('deep-research-retry-step-step-1'));

    expect(await screen.findByRole('heading', { name: L.reportHeading })).toBeInTheDocument();
    expect(runStep).toHaveBeenCalledTimes(3);
  });

  it('shows report header actions and focuses the follow-up input', async () => {
    renderView(createInMemoryExecutor({ stepDelayMs: 0 }));
    startPlanning();
    await screen.findByDisplayValue('Research Quantum (step 1)');

    fireEvent.click(screen.getByRole('button', { name: L.runPlan }));
    await screen.findByRole('heading', { name: L.reportHeading });

    expect(screen.getByTestId('deep-research-new')).toBeInTheDocument();
    expect(screen.getByTestId('deep-research-header-export')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('deep-research-header-ask'));

    expect(document.getElementById('deep-research-ask-input')).toHaveFocus();
  });
});
