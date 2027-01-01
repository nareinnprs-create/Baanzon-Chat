import '@testing-library/jest-dom/extend-expect';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AuthContext } from '~/hooks/AuthContext';
import UsersManagement from '../UsersManagement';

interface UsersResult {
  data?: {
    users: {
      id: string;
      name?: string;
      username?: string;
      email: string;
      role: string;
      createdAt: string;
    }[];
    total: number;
    offset?: number;
  };
  isLoading: boolean;
  error: unknown;
  refetch: jest.Mock;
}

const mockListCalls: unknown[] = [];
const mockSearchCalls: unknown[] = [];
let mockListResult: UsersResult;
let mockSearchResult: UsersResult;

const mockShowToast = jest.fn();
const mockGetUserDetail = jest.fn();
const mockUpdateUser = jest.fn();
const mockDeleteUser = jest.fn();
const mockAddRoleMember = jest.fn();
const mockListAdminRoles = jest.fn();

jest.mock('../adminApi', () => {
  class AdminApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return {
    AdminApiError,
    isEndpointUnavailable: (error: unknown) =>
      error instanceof AdminApiError && (error.status === 404 || error.status === 405),
    getUserDetail: (...args: unknown[]) => mockGetUserDetail(...args),
    updateUser: (...args: unknown[]) => mockUpdateUser(...args),
    deleteUser: (...args: unknown[]) => mockDeleteUser(...args),
    addRoleMember: (...args: unknown[]) => mockAddRoleMember(...args),
  };
});

jest.mock('~/data-provider/Admin/Console', () => ({
  listAdminRoles: (...args: unknown[]) => mockListAdminRoles(...args),
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

jest.mock('~/data-provider/Admin/Users', () => ({
  useAdminUsersQuery: (params: unknown) => {
    mockListCalls.push(params);
    return mockListResult;
  },
  useAdminUsersSearchQuery: (q: unknown) => {
    mockSearchCalls.push(q);
    return mockSearchResult;
  },
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/hooks/AuthContext', () => ({
  AuthContext: jest.requireActual('react').createContext(undefined),
}));

const baseUser = {
  id: 'u1',
  name: 'Ada Lovelace',
  username: 'ada',
  email: 'ada@example.com',
  role: 'ADMIN',
  createdAt: '2024-01-02T00:00:00.000Z',
};

function makeResult(overrides: Partial<UsersResult> = {}): UsersResult {
  return {
    data: { users: [baseUser], total: 1, offset: 0 },
    isLoading: false,
    error: null,
    refetch: jest.fn(),
    ...overrides,
  };
}

describe('UsersManagement', () => {
  beforeEach(() => {
    mockListCalls.length = 0;
    mockSearchCalls.length = 0;
    mockListResult = makeResult();
    mockSearchResult = makeResult();
    mockShowToast.mockReset();
    mockGetUserDetail.mockReset().mockResolvedValue({
      id: 'u1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      role: 'ADMIN',
      provider: 'local',
      suspended: false,
    });
    mockUpdateUser.mockReset().mockResolvedValue({ id: 'u1', role: 'USER', suspended: true });
    mockDeleteUser.mockReset().mockResolvedValue(undefined);
    mockAddRoleMember.mockReset().mockResolvedValue(undefined);
    mockListAdminRoles.mockReset().mockResolvedValue({
      roles: [{ name: 'ADMIN' }, { name: 'USER' }],
      total: 2,
    });
  });

  it('renders users from the list query', () => {
    render(<UsersManagement />);
    expect(screen.getByRole('heading', { name: 'com_ui_admin_users' })).toBeInTheDocument();
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText('ada@example.com')).toBeInTheDocument();
    expect(screen.getByText('ADMIN')).toBeInTheDocument();
  });

  it('paginates through the offset list', () => {
    mockListResult = makeResult({ data: { users: [baseUser], total: 120, offset: 0 } });
    render(<UsersManagement />);
    expect(screen.getByText('1–1 / 120')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_next' }));
    expect(mockListCalls[mockListCalls.length - 1]).toEqual({ limit: 50, offset: 50 });
  });

  it('searches server-side once the query has two characters', () => {
    const searchUser = { ...baseUser, id: 'u2', name: 'Grace Hopper', email: 'grace@example.com' };
    mockSearchResult = makeResult({ data: { users: [searchUser], total: 1 } });
    render(<UsersManagement />);
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'gr' } });
    expect(mockSearchCalls[mockSearchCalls.length - 1]).toBe('gr');
    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
  });

  it('renders the empty state', () => {
    mockListResult = makeResult({ data: { users: [], total: 0 } });
    render(<UsersManagement />);
    expect(screen.getByText('com_ui_admin_users_empty')).toBeInTheDocument();
  });

  it('renders the error state and retries', () => {
    const refetch = jest.fn();
    mockListResult = makeResult({ data: undefined, error: new Error('boom'), refetch });
    render(<UsersManagement />);
    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_admin_users_error');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('opens user details, changes role and suspends the user', async () => {
    const { AdminApiError } = jest.requireMock('../adminApi');
    mockUpdateUser.mockRejectedValueOnce(new AdminApiError('Not found', 404));
    render(<UsersManagement />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_users_details' }));
    const detail = await screen.findByTestId('admin-user-detail');
    expect(await within(detail).findByText('Ada Lovelace')).toBeInTheDocument();
    expect(mockGetUserDetail).toHaveBeenCalledWith('u1');

    fireEvent.change(screen.getByLabelText('com_ui_admin_users_role'), {
      target: { value: 'USER' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_users_save_role' }));
    await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledWith('u1', { role: 'USER' }));
    await waitFor(() => expect(mockAddRoleMember).toHaveBeenCalledWith('USER', 'u1'));

    mockUpdateUser.mockResolvedValueOnce({ id: 'u1', active: false, suspended: true });
    fireEvent.click(screen.getAllByRole('button', { name: 'com_ui_admin_users_disable' })[0]);
    await waitFor(() => expect(mockUpdateUser).toHaveBeenCalledWith('u1', { active: false }));
  });

  it('shows unavailable detail state and deletes a user with confirmation', async () => {
    const { AdminApiError } = jest.requireMock('../adminApi');
    mockGetUserDetail.mockRejectedValueOnce(new AdminApiError('Not found', 404));
    render(<UsersManagement />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_users_details' }));
    expect(await screen.findByText('com_ui_admin_users_detail_unavailable')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_users_delete' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'com_ui_admin_users_delete' }));
    await waitFor(() => expect(mockDeleteUser).toHaveBeenCalledWith('u1'));
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'com_ui_admin_users_deleted', status: 'success' }),
    );
  });

  it('reports unavailable disable action without crashing', async () => {
    const { AdminApiError } = jest.requireMock('../adminApi');
    mockUpdateUser.mockRejectedValueOnce(new AdminApiError('Not found', 404));
    render(<UsersManagement />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_users_disable' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'com_ui_admin_users_action_unavailable',
    );
  });

  it('redirects a signed-in non-admin to a new chat', () => {
    render(
      <AuthContext.Provider value={{ user: { role: 'USER' } } as never}>
        <MemoryRouter initialEntries={['/admin/users']}>
          <Routes>
            <Route path="/admin/users" element={<UsersManagement />} />
            <Route path="/c/new" element={<div data-testid="new-chat" />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(screen.getByTestId('new-chat')).toBeInTheDocument();
  });
});
