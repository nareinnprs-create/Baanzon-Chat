import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { DeepResearchHistoryApi } from '../history';
import DeepResearchHistory from '../DeepResearchHistory';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
  Spinner: () => <span data-testid="spinner" />,
}));

const mockDownload = jest.fn();
jest.mock('../exportDocument', () => {
  const actual = jest.requireActual('../exportDocument');
  return {
    ...actual,
    downloadReportFile: (...args: unknown[]) => mockDownload(...args),
  };
});

const report = {
  planId: 'plan-1',
  title: 'Research report: Fusion',
  summary: 'Demand is rising.',
  generatedAt: '2026-01-01T00:00:00.000Z',
  sections: [
    {
      id: 'section-1',
      heading: 'Demand',
      body: 'Buyers are piloting systems.',
      citations: [],
    },
  ],
  citations: [],
};

function makeApi(overrides: Partial<DeepResearchHistoryApi> = {}): DeepResearchHistoryApi {
  return {
    list: jest.fn(async () => [
      { id: 'run-1', topic: 'Fusion', status: 'completed', createdAt: '2026-12-27T00:00:00.000Z' },
    ]),
    get: jest.fn(async () => ({
      id: 'run-1',
      topic: 'Fusion',
      status: 'completed',
      report,
    })),
    remove: jest.fn(async () => true),
    save: jest.fn(),
    update: jest.fn(async (id, patch) => ({
      id,
      topic: 'Fusion',
      status: patch.status ?? 'paused',
      ...patch,
    })),
    exportRun: jest.fn(async () => '# Research report: Fusion\n'),
    ...overrides,
  };
}

describe('DeepResearchHistory', () => {
  beforeEach(() => {
    mockDownload.mockClear();
  });

  it('lists runs, opens detail and exports markdown from the server', async () => {
    const api = makeApi();
    render(<DeepResearchHistory api={api} />);

    expect(await screen.findByText('Fusion')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Fusion'));

    expect(await screen.findByTestId('deep-research-history-detail')).toHaveTextContent(
      'Research report: Fusion',
    );
    expect(api.get).toHaveBeenCalledWith('run-1');

    fireEvent.click(screen.getByTestId('deep-research-history-export-md'));
    await waitFor(() => {
      expect(api.exportRun).toHaveBeenCalledWith('run-1', 'markdown');
    });
    expect(mockDownload).toHaveBeenCalledWith(
      'research-run-1.md',
      '# Research report: Fusion\n',
      'text/markdown',
    );
  });

  it('resumes a saved plan through onResume', async () => {
    const api = makeApi({
      get: jest.fn(async () => ({
        id: 'run-2',
        topic: 'Fusion',
        status: 'in_progress',
        plan: {
          id: 'plan-2',
          topic: 'Fusion',
          steps: [
            {
              id: 'step-1',
              title: 'Demand',
              query: 'fusion demand',
              status: 'completed' as const,
              progress: 1,
            },
            {
              id: 'step-2',
              title: 'Supply',
              query: 'fusion supply',
              status: 'pending' as const,
              progress: 0,
            },
          ],
        },
        stepCursor: { activeStepId: 'step-2', completedStepIds: ['step-1'] },
      })),
    });
    const onResume = jest.fn();
    render(<DeepResearchHistory api={api} initialRunId="run-2" onResume={onResume} />);

    fireEvent.click(await screen.findByTestId('deep-research-history-resume'));
    expect(onResume).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'run-2',
        stepCursor: expect.objectContaining({ activeStepId: 'step-2' }),
      }),
    );
  });

  it('deletes a run and shows the empty state', async () => {
    const api = makeApi();
    render(<DeepResearchHistory api={api} />);

    await screen.findByText('Fusion');
    fireEvent.click(screen.getByTestId('deep-research-history-delete-run-1'));

    await waitFor(() => {
      expect(api.remove).toHaveBeenCalledWith('run-1');
      expect(screen.getByTestId('deep-research-history-empty')).toBeInTheDocument();
    });
  });

  it('opens the initial run directly and shows list errors', async () => {
    const api = makeApi();
    render(<DeepResearchHistory api={api} initialRunId="run-1" />);
    expect(await screen.findByTestId('deep-research-history-detail')).toHaveTextContent('Fusion');

    const failing = makeApi({
      list: jest.fn(async () => {
        throw new Error('history down');
      }),
    });
    render(<DeepResearchHistory api={failing} />);
    expect(await screen.findByTestId('deep-research-history-error')).toHaveTextContent(
      'history down',
    );
  });
});
