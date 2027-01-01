import '@testing-library/jest-dom/extend-expect';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import FeatureFlagsManagement from './FeatureFlagsManagement';
import { AuthContext } from '~/hooks/AuthContext';

const mockShowToast = jest.fn();
const mockOrgsQuery = jest.fn();
const mockFlagsQuery = jest.fn();
const mockSetFlag = jest.fn();

jest.mock('~/data-provider', () => ({
  useOrganizationsQuery: (...args: unknown[]) => mockOrgsQuery(...args),
  useFeatureFlags: (...args: unknown[]) => mockFlagsQuery(...args),
  useSetFeatureFlagMutation: () => ({ mutate: mockSetFlag, isPending: false }),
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

const org = {
  id: 'org-1',
  name: 'Acme',
  slug: 'acme',
  ownerId: 'u1',
  status: 'active',
  isPersonal: false,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockOrgsQuery.mockReturnValue({
    data: { organizations: [org] },
    isLoading: false,
    error: null,
    refetch: jest.fn(),
  });
  mockFlagsQuery.mockReturnValue({
    data: {
      flags: {
        'workspace.projects': true,
        'deepResearch.ui': false,
        'workflow.builder': true,
      },
    },
    isLoading: false,
    error: null,
    refetch: jest.fn(),
  });
});

describe('FeatureFlagsManagement', () => {
  it('renders resolved flags and toggles an organization override', () => {
    render(<FeatureFlagsManagement />);

    expect(screen.getByRole('heading', { name: 'Feature flags' })).toBeInTheDocument();
    expect(screen.getByText('workspace.projects')).toBeInTheDocument();
    expect(screen.getByText('deepResearch.ui')).toBeInTheDocument();
    expect(mockFlagsQuery).toHaveBeenCalledWith('org-1', { enabled: true });

    const disableButtons = screen.getAllByRole('button', { name: 'Disable' });
    fireEvent.click(disableButtons[0]);
    expect(mockSetFlag).toHaveBeenCalledWith(
      {
        key: 'workspace.projects',
        payload: { value: false, scope: 'organization', scopeId: 'org-1' },
      },
      expect.anything(),
    );

    const deepResearchRow = screen.getByText('deepResearch.ui').closest('tr');
    expect(deepResearchRow).not.toBeNull();
    const enableButton = within(deepResearchRow as HTMLElement).getByRole('button', {
      name: 'Enable',
    });
    fireEvent.click(enableButton);
    expect(mockSetFlag).toHaveBeenLastCalledWith(
      {
        key: 'deepResearch.ui',
        payload: { value: true, scope: 'organization', scopeId: 'org-1' },
      },
      expect.anything(),
    );
  });

  it('switches the organization passed to the flags query', () => {
    const secondOrg = { ...org, id: 'org-2', name: 'Globex', slug: 'globex' };
    mockOrgsQuery.mockReturnValue({
      data: { organizations: [org, secondOrg] },
      isLoading: false,
      error: null,
      refetch: jest.fn(),
    });
    render(<FeatureFlagsManagement />);

    fireEvent.change(screen.getByLabelText('Organization'), { target: { value: 'org-2' } });
    expect(mockFlagsQuery).toHaveBeenLastCalledWith('org-2', { enabled: true });
  });

  it('shows loading, empty and error states', () => {
    const refetch = jest.fn();
    mockOrgsQuery.mockReturnValue({
      data: undefined,
      isLoading: true,
      error: null,
      refetch,
    });
    const { rerender } = render(<FeatureFlagsManagement />);
    expect(screen.getByRole('status')).toHaveAttribute('aria-label', 'Feature flags');

    mockOrgsQuery.mockReturnValue({
      data: { organizations: [] },
      isLoading: false,
      error: null,
      refetch,
    });
    mockFlagsQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: null,
      refetch,
    });
    rerender(<FeatureFlagsManagement />);
    expect(screen.getAllByText('No organizations available.').length).toBeGreaterThan(0);

    mockOrgsQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error('boom'),
      refetch,
    });
    rerender(<FeatureFlagsManagement />);
    expect(screen.getAllByRole('alert')[0]).toHaveTextContent('com_ui_error');
    fireEvent.click(screen.getAllByRole('button', { name: 'com_ui_retry' })[0]);
    expect(refetch).toHaveBeenCalled();
  });

  it('reports mutation success and error through toasts', () => {
    render(<FeatureFlagsManagement />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Disable' })[0]);
    const callbacks = mockSetFlag.mock.calls[0][1] as {
      onSuccess: () => void;
      onError: (error: Error) => void;
    };
    callbacks.onSuccess();
    expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ status: 'success' }));
    callbacks.onError(new Error('forbidden'));
    expect(mockShowToast).toHaveBeenCalledWith({ message: 'forbidden', status: 'error' });
  });

  it('redirects a non-admin to a new chat', () => {
    render(
      <AuthContext.Provider value={{ user: { role: 'USER' } } as never}>
        <MemoryRouter initialEntries={['/admin/flags']}>
          <Routes>
            <Route path="/admin/flags" element={<FeatureFlagsManagement />} />
            <Route path="/c/new" element={<div data-testid="new-chat" />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(screen.getByTestId('new-chat')).toBeInTheDocument();
  });
});
