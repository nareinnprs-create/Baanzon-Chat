import { render, screen, waitFor } from '@testing-library/react';
import type { TUser } from 'librechat-data-provider';
import LibrarySchedules from '../LibrarySchedules';
import { AuthContext } from '~/hooks';

const mockUseSchedulesQuery = jest.fn();

jest.mock('~/data-provider', () => ({
  useSchedulesQuery: () => mockUseSchedulesQuery(),
  useScheduleRunsQuery: () => ({
    data: { runs: [] },
    isLoading: false,
    isError: false,
    refetch: jest.fn(),
  }),
  useRunScheduleNowMutation: () => ({ mutate: jest.fn(), isLoading: false }),
}));

jest.mock('~/components/SidePanel/Schedules/SchedulePanel', () => ({
  __esModule: true,
  default: () => {
    const React = jest.requireActual<typeof import('react')>('react');
    return React.createElement('div', { 'data-testid': 'schedule-panel' }, 'Schedule panel');
  },
}));

const makeUser = (): TUser => ({
  id: 'user-1',
  username: 'user-1',
  email: 'user-1@example.com',
  name: 'User One',
  avatar: '',
  role: 'USER',
  provider: 'local',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

function renderPanel({
  onCountChange = jest.fn(),
  useAccess = true,
}: { onCountChange?: jest.Mock; useAccess?: boolean } = {}) {
  return render(
    <AuthContext.Provider
      value={{
        user: makeUser(),
        token: 'token',
        isAuthenticated: true,
        isAuthReady: true,
        error: undefined,
        login: jest.fn(),
        logout: jest.fn(),
        setError: jest.fn(),
        roles: {
          USER: { permissions: { SCHEDULES: { USE: useAccess } } },
        } as never,
      }}
    >
      <LibrarySchedules onCountChange={onCountChange} />
    </AuthContext.Provider>,
  );
}

beforeEach(() => {
  mockUseSchedulesQuery.mockReset();
});

describe('LibrarySchedules', () => {
  it('embeds SchedulePanel and reports the schedule count', async () => {
    const onCountChange = jest.fn();
    mockUseSchedulesQuery.mockReturnValue({
      data: { schedules: [{ id: 's1' }, { id: 's2' }, { id: 's3' }] },
    });
    renderPanel({ onCountChange });

    expect(screen.getByTestId('schedule-panel')).toBeInTheDocument();
    expect(screen.getByTestId('schedule-health-panel')).toBeInTheDocument();
    await waitFor(() => expect(onCountChange).toHaveBeenCalledWith(3));
  });

  it('shows an empty state instead of the panel without schedules permission', async () => {
    const onCountChange = jest.fn();
    renderPanel({ onCountChange, useAccess: false });

    expect(screen.getByText('No scheduled chats yet')).toBeInTheDocument();
    expect(screen.queryByTestId('schedule-panel')).not.toBeInTheDocument();
    expect(mockUseSchedulesQuery).not.toHaveBeenCalled();
    await waitFor(() => expect(onCountChange).toHaveBeenCalledWith(null));
  });
});
