import '@testing-library/jest-dom/extend-expect';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import StudentVerifications from '../StudentVerifications';
import { AuthContext } from '~/hooks/AuthContext';

const mockRevoke = jest.fn();
const mockShowToast = jest.fn();
const mockRefetch = jest.fn();
const mockQueryCalls: unknown[] = [];
let mockRows: Record<string, unknown>[] = [];
let mockQuery: {
  data?: { items: Record<string, unknown>[] };
  isLoading: boolean;
  error: unknown;
  refetch: jest.Mock;
};

jest.mock('~/data-provider', () => ({
  useStudentVerifications: (enabled: unknown, status: unknown) => {
    mockQueryCalls.push({ enabled, status });
    return mockQuery;
  },
  useRevokeStudent: () => ({ mutate: mockRevoke, isPending: false }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/hooks/AuthContext', () => ({
  AuthContext: jest.requireActual('react').createContext(undefined),
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

const approvedRow = {
  _id: 'ver-1',
  userId: 'user-1',
  email: 'student@example.com',
  college: 'Example University',
  status: 'approved',
  createdAt: '2024-06-01T00:00:00.000Z',
};

describe('StudentVerifications', () => {
  beforeEach(() => {
    mockRevoke.mockReset();
    mockShowToast.mockReset();
    mockRefetch.mockReset();
    mockQueryCalls.length = 0;
    mockRows = [approvedRow];
    mockQuery = {
      data: { items: mockRows },
      isLoading: false,
      error: null,
      refetch: mockRefetch,
    };
  });

  it('renders verification rows', () => {
    render(<StudentVerifications />);
    expect(screen.getByRole('heading', { name: 'com_ui_student_admin_title' })).toBeInTheDocument();
    expect(screen.getByText('student@example.com')).toBeInTheDocument();
    expect(screen.getByText('Example University')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'com_ui_student_admin_title' });
    expect(within(table).getByText('com_ui_student_status_approved')).toBeInTheDocument();
  });

  it('filters by status', () => {
    render(<StudentVerifications />);
    fireEvent.change(screen.getByRole('combobox', { name: 'com_ui_student_admin_filter' }), {
      target: { value: 'pending' },
    });
    expect(mockQueryCalls[mockQueryCalls.length - 1]).toEqual({
      enabled: true,
      status: 'pending',
    });
  });

  it('confirms before revoking a verification', () => {
    render(<StudentVerifications />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_student_revoke' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('com_ui_student_revoke_confirm')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'com_ui_student_revoke' }));
    expect(mockRevoke).toHaveBeenCalledWith(
      { userId: 'user-1', note: 'revoked from admin' },
      expect.anything(),
    );
    const callbacks = mockRevoke.mock.calls[0][1] as { onSuccess: () => void };
    act(() => callbacks.onSuccess());
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'com_ui_student_revoked', status: 'success' }),
    );
  });

  it('disables revoke for non-approved rows', () => {
    mockRows = [{ ...approvedRow, status: 'pending' }];
    mockQuery = { ...mockQuery, data: { items: mockRows } };
    render(<StudentVerifications />);
    expect(screen.getByRole('button', { name: 'com_ui_student_revoke' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'com_ui_student_view_id' })).toBeNull();
  });

  it('renders empty and error states', () => {
    mockQuery = { ...mockQuery, data: { items: [] } };
    const { rerender } = render(<StudentVerifications />);
    expect(screen.getByText('com_ui_student_admin_empty')).toBeInTheDocument();

    mockQuery = { ...mockQuery, data: undefined, error: new Error('boom') };
    rerender(<StudentVerifications />);
    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_error_connection');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it('renders nothing for a signed-in non-admin', () => {
    const { container } = render(
      <AuthContext.Provider value={{ user: { role: 'USER' } } as never}>
        <StudentVerifications />
      </AuthContext.Provider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
