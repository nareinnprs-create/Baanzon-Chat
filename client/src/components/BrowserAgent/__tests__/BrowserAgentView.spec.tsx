import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { BrowserAction, BrowserAgentStatus, BrowserRunRecord, BrowserRunStep } from '../types';
import type { BrowserAgentClient } from '../api';
import { BROWSER_AGENT_I18N as T } from '../labels';
import BrowserAgentView from '../BrowserAgentView';

jest.mock('~/utils', () => ({
  cn: (...inputs: unknown[]) => inputs.filter(Boolean).join(' '),
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), log: jest.fn(), debug: jest.fn() },
}));

jest.mock('~/hooks', () => {
  const localize = (key: string, options?: Record<string, unknown>) => {
    const i18n = jest.requireActual('~/locales/i18n').default;
    return i18n.t(key, options);
  };
  return { useLocalize: () => localize };
});

jest.mock('~/hooks/useLocalize', () => {
  const localize = (key: string, options?: Record<string, unknown>) => {
    const i18n = jest.requireActual('~/locales/i18n').default;
    return i18n.t(key, options);
  };
  return { __esModule: true, default: () => localize };
});

const STATUS: BrowserAgentStatus = {
  enabled: true,
  allowedOrigins: ['https://example.com'],
  allowPrivateNetwork: false,
  maxSteps: 20,
  stepTimeoutMs: 15000,
  runTimeoutMs: 120000,
  maxOutputChars: 20000,
  engineAvailable: true,
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function makeSteps(actions?: BrowserAction[]): BrowserRunStep[] {
  const list: BrowserAction[] =
    actions && actions.length > 0
      ? actions
      : [{ type: 'navigate', url: 'https://example.com' }, { type: 'extractText' }];
  return list.map((action, index) => ({
    id: `step-${index + 1}`,
    index,
    title: action.type === 'navigate' ? `Navigate to ${action.url}` : `Step ${index + 1}`,
    action,
    status: 'pending',
    result: null,
    error: null,
    logs: [],
  }));
}

function makeRun(
  id: string,
  goal: string,
  actions?: BrowserAction[],
  overrides: Partial<BrowserRunRecord> = {},
): BrowserRunRecord {
  return {
    id,
    goal,
    status: 'pending_approval',
    steps: makeSteps(actions),
    approvals: [],
    results: null,
    error: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function buildStepResult(
  runId: string,
  stepId: string,
  action: BrowserAction,
): NonNullable<BrowserRunStep['result']> {
  if (action.type === 'extractText') {
    return { url: 'https://example.com', title: 'Example', text: 'Extracted body text' };
  }
  if (action.type === 'screenshot') {
    return {
      url: 'https://example.com',
      title: 'Example',
      screenshotUrl: `/api/browser-agent/runs/${runId}/steps/${stepId}/screenshot`,
      screenshotPath: `${runId}/${stepId}.png`,
    };
  }
  return { url: action.url ?? 'https://example.com', title: 'Example' };
}

interface FakeClient extends BrowserAgentClient {
  runs: BrowserRunRecord[];
  setRun: (run: BrowserRunRecord) => void;
  getStatus: jest.Mock;
  createRun: jest.Mock;
  listRuns: jest.Mock;
  getRun: jest.Mock;
  approveRun: jest.Mock;
  rejectRun: jest.Mock;
  cancelRun: jest.Mock;
  executeStep: jest.Mock;
  getScreenshot: jest.Mock;
}

function createFakeClient(
  options: {
    status?: BrowserAgentStatus;
    initialRuns?: BrowserRunRecord[];
    overrides?: Partial<BrowserAgentClient>;
  } = {},
): FakeClient {
  let sequence = 0;
  let runs = options.initialRuns ? options.initialRuns.map(clone) : [];
  const status = options.status ?? STATUS;

  const updateRun = (id: string, updater: (run: BrowserRunRecord) => BrowserRunRecord) => {
    const index = runs.findIndex((run) => run.id === id);
    if (index < 0) {
      throw new Error('run not found');
    }
    const next = updater(clone(runs[index]));
    runs = runs.map((run, i) => (i === index ? next : run));
    return clone(next);
  };

  const client = {
    runs,
    setRun: (run: BrowserRunRecord) => {
      runs = [clone(run), ...runs.filter((entry) => entry.id !== run.id)];
    },
    getStatus: jest.fn(async () => status),
    createRun: jest.fn(
      async (input: { goal: string; startUrl?: string; actions?: BrowserAction[] }) => {
        sequence += 1;
        const run = makeRun(`run-${sequence}`, input.goal, input.actions);
        if (input.startUrl) {
          run.startUrl = input.startUrl;
        }
        runs = [clone(run), ...runs];
        return clone(run);
      },
    ),
    listRuns: jest.fn(async () => clone(runs)),
    getRun: jest.fn(async (id: string) => {
      const run = runs.find((entry) => entry.id === id);
      if (!run) {
        throw new Error('not found');
      }
      return clone(run);
    }),
    approveRun: jest.fn(async (id: string) =>
      updateRun(id, (run) => ({
        ...run,
        status: 'approved',
        approvals: [
          ...run.approvals,
          {
            id: 'approval-1',
            decision: 'approved',
            userId: 'user-1',
            at: '2026-01-01T00:00:00.000Z',
          },
        ],
      })),
    ),
    rejectRun: jest.fn(async (id: string) =>
      updateRun(id, (run) => ({
        ...run,
        status: 'rejected',
        error: 'Rejected by user',
        approvals: [
          ...run.approvals,
          {
            id: 'approval-2',
            decision: 'rejected',
            userId: 'user-1',
            at: '2026-01-01T00:00:00.000Z',
          },
        ],
      })),
    ),
    cancelRun: jest.fn(async (id: string) =>
      updateRun(id, (run) => ({
        ...run,
        status: 'cancelled',
        error: 'Cancelled by user',
      })),
    ),
    executeStep: jest.fn(async (id: string, stepId: string) =>
      updateRun(id, (run) => {
        const steps = run.steps.map((step) => {
          if (step.id !== stepId) {
            return step;
          }
          const result = buildStepResult(id, stepId, step.action);
          return {
            ...step,
            status: 'completed' as const,
            result,
            logs: [{ at: '2026-01-01T00:00:00.000Z', level: 'info' as const, message: 'done' }],
          };
        });
        const hasPending = steps.some((step) => step.status === 'pending');
        const text = steps.find((step) => step.result?.text)?.result?.text;
        const screenshots = steps
          .map((step) => step.result?.screenshotUrl)
          .filter((value): value is string => Boolean(value));
        return {
          ...run,
          steps,
          status: hasPending ? 'running' : 'completed',
          results: hasPending
            ? null
            : {
                text,
                finalUrl: 'https://example.com',
                title: 'Example',
                links: [{ text: 'Second', href: 'https://example.com/second' }],
                tables: [{ headers: ['Name', 'Value'], rows: [['Alpha', '1']] }],
                ...(screenshots.length > 0 ? { screenshots } : {}),
              },
        };
      }),
    ),
    getScreenshot: jest.fn(async () => new Blob(['png'], { type: 'image/png' })),
    ...options.overrides,
  };
  Object.defineProperty(client, 'runs', {
    get: () => runs,
    configurable: true,
  });
  return client as unknown as FakeClient;
}

describe('BrowserAgentView', () => {
  beforeAll(() => {
    if (typeof URL.createObjectURL !== 'function') {
      Object.defineProperty(URL, 'createObjectURL', {
        value: jest.fn(() => 'blob:mock'),
        writable: true,
      });
    }
    if (typeof URL.revokeObjectURL !== 'function') {
      Object.defineProperty(URL, 'revokeObjectURL', {
        value: jest.fn(),
        writable: true,
      });
    }
  });

  it('shows the safety notice with allowlist, private-network policy and engine readiness', async () => {
    const client = createFakeClient();
    render(<BrowserAgentView client={client} />);

    expect(screen.getByText(T.com_ui_browser_agent_title)).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('browser-agent-allowlist')).toHaveTextContent(
        'https://example.com',
      );
    });
    expect(screen.getByText(T.com_ui_browser_agent_safety_text)).toBeInTheDocument();
    expect(screen.getByText(T.com_ui_browser_agent_private_blocked)).toBeInTheDocument();
    expect(screen.getByTestId('browser-agent-engine-ready')).toHaveTextContent(
      T.com_ui_browser_agent_engine_available,
    );
    expect(screen.getByTestId('browser-agent-empty')).toHaveTextContent(
      T.com_ui_browser_agent_plan_empty,
    );
  });

  it('warns when no origins are allowlisted and when the browser engine is unavailable', async () => {
    const client = createFakeClient({
      status: {
        ...STATUS,
        allowedOrigins: [],
        engineAvailable: false,
        allowPrivateNetwork: true,
      },
    });
    render(<BrowserAgentView client={client} />);
    await waitFor(() => {
      expect(screen.getByTestId('browser-agent-allowlist-empty')).toHaveTextContent(
        T.com_ui_browser_agent_allowlist_empty,
      );
    });
    expect(screen.getByTestId('browser-agent-engine-unavailable')).toHaveTextContent(
      T.com_ui_browser_agent_engine_unavailable,
    );
    expect(screen.getByText(T.com_ui_browser_agent_private_allowed)).toBeInTheDocument();
  });

  it('creates a plan, requires approval, and executes approved steps into results', async () => {
    const client = createFakeClient();
    render(<BrowserAgentView client={client} />);
    await waitFor(() => expect(client.getStatus).toHaveBeenCalled());

    fireEvent.change(screen.getByLabelText(T.com_ui_browser_agent_goal_label), {
      target: { value: 'Read https://example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: T.com_ui_browser_agent_create_plan }));

    await waitFor(() => {
      expect(screen.getByTestId('browser-agent-timeline')).toBeInTheDocument();
    });
    expect(client.createRun).toHaveBeenCalledWith({ goal: 'Read https://example.com' });
    expect(screen.getByTestId('browser-agent-run-status')).toHaveTextContent(
      T.com_ui_browser_agent_status_pending_approval,
    );
    expect(screen.getByTestId('browser-agent-approval-notice')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: T.com_ui_browser_agent_run_plan })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: T.com_ui_browser_agent_approve }));
    await waitFor(() => {
      expect(screen.getByTestId('browser-agent-run-status')).toHaveTextContent(
        T.com_ui_browser_agent_status_approved,
      );
    });
    expect(client.approveRun).toHaveBeenCalledWith('run-1');

    fireEvent.click(screen.getByRole('button', { name: T.com_ui_browser_agent_run_plan }));
    await waitFor(() => {
      expect(screen.getByTestId('browser-agent-run-status')).toHaveTextContent(
        T.com_ui_browser_agent_status_completed,
      );
    });
    expect(client.executeStep).toHaveBeenNthCalledWith(
      1,
      'run-1',
      'step-1',
      expect.any(AbortSignal),
    );
    expect(client.executeStep).toHaveBeenNthCalledWith(
      2,
      'run-1',
      'step-2',
      expect.any(AbortSignal),
    );
    expect(screen.getByTestId('browser-agent-result-text')).toHaveTextContent(
      'Extracted body text',
    );
    expect(screen.getByTestId('browser-agent-result-links')).toHaveTextContent('Second');
    expect(screen.getByTestId('browser-agent-table-0')).toHaveTextContent('Alpha');
  });

  it('rejects a pending plan and blocks execution controls', async () => {
    const client = createFakeClient();
    render(<BrowserAgentView client={client} />);
    await waitFor(() => expect(client.getStatus).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText(T.com_ui_browser_agent_goal_label), {
      target: { value: 'Read https://example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: T.com_ui_browser_agent_create_plan }));
    await waitFor(() => expect(screen.getByTestId('browser-agent-timeline')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: T.com_ui_browser_agent_reject }));
    await waitFor(() => {
      expect(screen.getByTestId('browser-agent-run-status')).toHaveTextContent(
        T.com_ui_browser_agent_status_rejected,
      );
    });
    expect(client.rejectRun).toHaveBeenCalledWith('run-1');
    expect(screen.queryByRole('button', { name: T.com_ui_browser_agent_run_plan })).toBeNull();
  });

  it('validates the goal, surfaces create errors and supports adding/removing draft actions', async () => {
    const client = createFakeClient();
    render(<BrowserAgentView client={client} />);
    await waitFor(() => expect(client.getStatus).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: T.com_ui_browser_agent_create_plan }));
    expect(await screen.findByTestId('browser-agent-error')).toHaveTextContent(
      T.com_ui_browser_agent_goal_required,
    );
    fireEvent.click(screen.getByRole('button', { name: T.com_ui_browser_agent_error_dismiss }));
    expect(screen.queryByTestId('browser-agent-error')).toBeNull();

    fireEvent.change(screen.getByLabelText(T.com_ui_browser_agent_action_type_label), {
      target: { value: 'click' },
    });
    fireEvent.change(screen.getByLabelText(T.com_ui_browser_agent_action_target_label), {
      target: { value: '#submit' },
    });
    fireEvent.click(screen.getByRole('button', { name: T.com_ui_browser_agent_add_step }));
    expect(screen.getByTestId('browser-agent-draft-actions')).toHaveTextContent('#submit');

    fireEvent.click(screen.getByLabelText(T.com_ui_browser_agent_action_target_label));
    fireEvent.change(screen.getByLabelText(T.com_ui_browser_agent_action_type_label), {
      target: { value: 'switchTab' },
    });
    fireEvent.change(screen.getByLabelText(T.com_ui_browser_agent_action_target_label), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: T.com_ui_browser_agent_add_step }));
    expect(screen.getByText(T.com_ui_browser_agent_action_invalid)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(T.com_ui_browser_agent_goal_label), {
      target: { value: 'Click submit on https://example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: T.com_ui_browser_agent_create_plan }));
    await waitFor(() => expect(client.createRun).toHaveBeenCalled());
    expect(client.createRun).toHaveBeenCalledWith({
      goal: 'Click submit on https://example.com',
      actions: [{ type: 'click', selector: '#submit' }],
    });
  });

  it('stops an in-flight run through cancel and shows the cancelled status', async () => {
    let rejectStep: ((error: Error) => void) | undefined;
    const client = createFakeClient({
      overrides: {
        executeStep: jest.fn(
          (_id: string, _stepId: string, signal?: AbortSignal) =>
            new Promise<BrowserRunRecord>((_resolve, reject) => {
              rejectStep = reject;
              signal?.addEventListener('abort', () => {
                const error = new Error('aborted');
                error.name = 'AbortError';
                reject(error);
              });
            }),
        ),
      },
    });
    render(<BrowserAgentView client={client} />);
    await waitFor(() => expect(client.getStatus).toHaveBeenCalled());
    fireEvent.change(screen.getByLabelText(T.com_ui_browser_agent_goal_label), {
      target: { value: 'Read https://example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: T.com_ui_browser_agent_create_plan }));
    await waitFor(() => expect(screen.getByTestId('browser-agent-timeline')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: T.com_ui_browser_agent_approve }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: T.com_ui_browser_agent_run_plan })).toBeEnabled(),
    );
    fireEvent.click(screen.getByRole('button', { name: T.com_ui_browser_agent_run_plan }));
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: T.com_ui_browser_agent_running_plan }),
      ).toBeDisabled(),
    );
    expect(rejectStep).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: T.com_ui_browser_agent_stop }));
    await waitFor(() => {
      expect(screen.getByTestId('browser-agent-run-status')).toHaveTextContent(
        T.com_ui_browser_agent_status_cancelled,
      );
    });
    expect(client.cancelRun).toHaveBeenCalledWith('run-1');
    expect(screen.queryByTestId('browser-agent-error')).toBeNull();
  });

  it('opens screenshots through the authenticated client and displays the blob image', async () => {
    const completed = makeRun('run-shot', 'Take a screenshot', undefined, {
      status: 'completed',
      steps: [
        {
          ...makeSteps()[0],
          status: 'completed',
          result: { url: 'https://example.com', title: 'Example' },
        },
        {
          id: 'step-2',
          index: 1,
          title: 'Screenshot',
          action: { type: 'screenshot', fullPage: true },
          status: 'completed',
          result: {
            url: 'https://example.com',
            title: 'Example',
            screenshotUrl: '/api/browser-agent/runs/run-shot/steps/step-2/screenshot',
            screenshotPath: 'run-shot/step-2.png',
          },
          logs: [],
        },
      ],
      results: {
        finalUrl: 'https://example.com',
        title: 'Example',
        screenshots: ['/api/browser-agent/runs/run-shot/steps/step-2/screenshot'],
      },
    });
    const client = createFakeClient({ initialRuns: [completed] });
    render(<BrowserAgentView client={client} />);
    await waitFor(() => expect(client.listRuns).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('tab', { name: T.com_ui_browser_agent_history_tab }));
    await waitFor(() => expect(screen.getByTestId('browser-agent-history')).toBeInTheDocument());
    const history = screen.getByTestId('browser-agent-history');
    const openButton = await within(history).findByTestId('browser-agent-history-run-run-shot');
    fireEvent.click(openButton);
    await waitFor(() => expect(screen.getByTestId('browser-agent-timeline')).toBeInTheDocument());

    const screenshotButtons = screen.getAllByRole('button', {
      name: T.com_ui_browser_agent_open_screenshot,
    });
    fireEvent.click(screenshotButtons[0]);
    await waitFor(() => {
      expect(screen.getByTestId('browser-agent-screenshot-image')).toBeInTheDocument();
    });
    expect(client.getScreenshot).toHaveBeenCalledWith(
      '/api/browser-agent/runs/run-shot/steps/step-2/screenshot',
      expect.any(AbortSignal),
    );
    fireEvent.click(screen.getByRole('button', { name: T.com_ui_browser_agent_close_screenshot }));
    expect(screen.queryByTestId('browser-agent-screenshot-viewer')).toBeNull();
  });

  it('shows run history, selects a run, and resets for a new run', async () => {
    const first = makeRun('run-a', 'First goal', undefined, { status: 'completed' });
    const second = makeRun('run-b', 'Second goal', undefined, { status: 'pending_approval' });
    const client = createFakeClient({ initialRuns: [second, first] });
    render(<BrowserAgentView client={client} />);
    await waitFor(() => expect(client.listRuns).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('tab', { name: T.com_ui_browser_agent_history_tab }));
    await waitFor(() =>
      expect(screen.getByTestId('browser-agent-history-run-run-a')).toBeInTheDocument(),
    );
    expect(screen.getByTestId('browser-agent-history-run-run-b')).toHaveTextContent('Second goal');
    fireEvent.click(screen.getByTestId('browser-agent-history-run-run-a'));
    await waitFor(() => {
      expect(screen.getByTestId('browser-agent-timeline')).toBeInTheDocument();
    });
    expect(screen.getByTestId('browser-agent-run-status')).toHaveTextContent(
      T.com_ui_browser_agent_status_completed,
    );

    fireEvent.click(screen.getByRole('button', { name: T.com_ui_browser_agent_new_run }));
    expect(screen.getByTestId('browser-agent-empty')).toBeInTheDocument();
  });
});
