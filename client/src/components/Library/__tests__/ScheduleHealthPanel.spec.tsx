import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import ScheduleHealthPanel from '../ScheduleHealthPanel';

const mockUseSchedulesQuery = jest.fn();
const mockUseScheduleRunsQuery = jest.fn();
const mockRunMutate = jest.fn();
const mockShowToast = jest.fn();
const mockLocalize = (key: string, options?: Record<string, unknown>) =>
  options ? `${key} ${Object.values(options).join(' ')}` : key;
let _runOptions: { onSuccess?: () => void; onError?: () => void } = {};

jest.mock('~/data-provider', () => ({
  useSchedulesQuery: () => mockUseSchedulesQuery(),
  useScheduleRunsQuery: () => mockUseScheduleRunsQuery(),
  useRunScheduleNowMutation: (options: typeof _runOptions) => {
    _runOptions = options ?? {};
    return { mutate: mockRunMutate, isLoading: false };
  },
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => mockLocalize,
  useHasAccess: () => true,
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

const schedule = {
  id: 's1',
  user: 'u1',
  name: 'Morning digest',
  prompt: 'Summarize',
  agent_id: 'a1',
  cadence: { frequency: 'daily', hour: 8, minute: 0 },
  timezone: 'UTC',
  target: 'new',
  enabled: true,
  runCount: 7,
  failureCount: 2,
  lastRun: {
    status: 'error',
    error: 'Agent not accessible',
    firedAt: '2026-01-02T08:00:00.000Z',
    conversationId: 'c9',
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function renderPanel() {
  return render(
    <MemoryRouter>
      <ScheduleHealthPanel />
    </MemoryRouter>,
  );
}

describe('ScheduleHealthPanel', () => {
  beforeEach(() => {
    mockRunMutate.mockReset();
    mockShowToast.mockReset();
    _runOptions = {};
    mockUseSchedulesQuery.mockReset().mockReturnValue({
      data: {
        schedules: [schedule],
        limits: { maxPerUser: 10, minIntervalMinutes: 5, requireProject: false },
      },
      isLoading: false,
      isError: false,
      refetch: jest.fn(),
    });
    mockUseScheduleRunsQuery.mockReset().mockReturnValue({
      data: {
        runs: [
          {
            id: 'run-1',
            scheduleId: 's1',
            scheduledFor: '2026-01-02T08:00:00.000Z',
            firedAt: '2026-01-02T08:00:05.000Z',
            status: 'error',
            error: 'Agent not accessible',
            conversationId: 'c9',
          },
          {
            id: 'run-2',
            scheduleId: 's1',
            scheduledFor: '2026-01-01T08:00:00.000Z',
            firedAt: '2026-01-01T08:00:02.000Z',
            status: 'success',
          },
        ],
      },
      isLoading: false,
      isError: false,
      refetch: jest.fn(),
    });
  });

  it('shows run counts, failures and the last run error with a chat link', () => {
    renderPanel();
    expect(screen.getByTestId('schedule-health-s1')).toHaveTextContent(
      'com_ui_schedule_health_runs',
    );
    expect(screen.getByTestId('schedule-health-s1')).toHaveTextContent(
      'com_ui_schedule_health_failures',
    );
    expect(screen.getByTestId('schedule-health-s1')).toHaveTextContent('Agent not accessible');
    expect(
      screen.getAllByRole('link', { name: 'com_ui_schedule_health_open_chat' })[0],
    ).toHaveAttribute('href', '/c/c9');
  });

  it('renders recent run history per schedule from the bounded runs endpoint', () => {
    renderPanel();
    const history = screen.getByTestId('schedule-runs-s1');
    expect(history).toHaveTextContent('com_ui_schedule_last_run_failed');
    expect(history).toHaveTextContent('com_ui_schedule_last_run');
    expect(history).toHaveTextContent('Agent not accessible');
    expect(history.querySelectorAll('li')).toHaveLength(2);
  });

  it('triggers run-now and toasts on success', () => {
    renderPanel();
    fireEvent.click(screen.getByTestId('schedule-health-run-s1'));
    expect(mockRunMutate).toHaveBeenCalledWith('s1', expect.any(Object));
    mockRunMutate.mock.calls[0][1].onSuccess();
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_schedule_health_run_started',
      status: 'success',
    });
  });

  it('shows an empty message when there are no schedules', () => {
    mockUseSchedulesQuery.mockReturnValue({
      data: {
        schedules: [],
        limits: { maxPerUser: 10, minIntervalMinutes: 5, requireProject: false },
      },
      isLoading: false,
      isError: false,
      refetch: jest.fn(),
    });
    renderPanel();
    expect(screen.getByTestId('schedule-health-panel')).toHaveTextContent(
      'com_ui_schedule_health_empty',
    );
  });

  it('shows a loading status while the query is pending', async () => {
    mockUseSchedulesQuery.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      refetch: jest.fn(),
    });
    renderPanel();
    await waitFor(() => expect(screen.getByRole('status')).toBeInTheDocument());
  });
});
