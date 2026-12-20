import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TUser } from 'librechat-data-provider';
import LibraryMemories from '../LibraryMemories';
import { AuthContext } from '~/hooks';

const mockUseMemoriesQuery = jest.fn();

jest.mock('~/data-provider', () => ({
  useMemoriesQuery: () => mockUseMemoriesQuery(),
}));

jest.mock('~/components/SidePanel/Memories/MemoryPanel', () => ({
  __esModule: true,
  default: () => {
    const React = jest.requireActual<typeof import('react')>('react');
    return React.createElement('div', { 'data-testid': 'memory-panel' }, 'Memory panel');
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
  readAccess = true,
}: { onCountChange?: jest.Mock; readAccess?: boolean } = {}) {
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
          USER: { permissions: { MEMORIES: { READ: readAccess } } },
        } as never,
      }}
    >
      <LibraryMemories onCountChange={onCountChange} />
    </AuthContext.Provider>,
  );
}

beforeEach(() => {
  mockUseMemoriesQuery.mockReset();
});

describe('LibraryMemories', () => {
  it('embeds MemoryPanel and reports the memory count', async () => {
    const onCountChange = jest.fn();
    mockUseMemoriesQuery.mockReturnValue({
      data: { memories: [{ id: 'm1' }, { id: 'm2' }] },
      isError: false,
      refetch: jest.fn(),
    });
    renderPanel({ onCountChange });

    expect(screen.getByTestId('memory-panel')).toBeInTheDocument();
    await waitFor(() => expect(onCountChange).toHaveBeenCalledWith(2));
  });

  it('shows an error with retry when the memories query fails for a reader', () => {
    const refetch = jest.fn();
    mockUseMemoriesQuery.mockReturnValue({ data: undefined, isError: true, refetch });
    renderPanel();

    expect(screen.getByRole('alert')).toHaveTextContent('Memory Error');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('leaves the no-access message to MemoryPanel and reports no count', async () => {
    const onCountChange = jest.fn();
    mockUseMemoriesQuery.mockReturnValue({
      data: { memories: [{ id: 'm1' }] },
      isError: true,
      refetch: jest.fn(),
    });
    renderPanel({ onCountChange, readAccess: false });

    expect(screen.getByTestId('memory-panel')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() => expect(onCountChange).toHaveBeenCalledWith(null));
  });
});
