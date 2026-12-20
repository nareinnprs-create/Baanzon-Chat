import '@testing-library/jest-dom/extend-expect';
import { fireEvent, render, screen } from '@testing-library/react';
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

  it('renders nothing for a signed-in non-admin', () => {
    const { container } = render(
      <AuthContext.Provider value={{ user: { role: 'USER' } } as never}>
        <UsersManagement />
      </AuthContext.Provider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
