import '@testing-library/jest-dom/extend-expect';
import { fireEvent, render, screen, within } from '@testing-library/react';
import ProvidersManagement from '../ProvidersManagement';
import { AuthContext } from '~/hooks/AuthContext';

const mockTest = jest.fn();
const mockReset = jest.fn();
const mockShowToast = jest.fn();
const mockRefetch = jest.fn();
let mockQuery: {
  data?: { providers: Record<string, unknown>[] };
  isLoading: boolean;
  error: unknown;
  refetch: jest.Mock;
};

jest.mock('~/data-provider/Admin/Providers', () => ({
  useAdminProvidersQuery: () => mockQuery,
  useTestAdminProviderMutation: () => ({
    mutate: mockTest,
    reset: mockReset,
    data: undefined,
    isLoading: false,
  }),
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

const configuredProvider = {
  name: 'acme',
  baseURL: 'https://api.acme.test/v1',
  apiKeyUserProvided: true,
  modelsFetch: false,
  staticModels: ['acme-1'],
};

describe('ProvidersManagement', () => {
  beforeEach(() => {
    mockTest.mockReset();
    mockReset.mockReset();
    mockShowToast.mockReset();
    mockRefetch.mockReset();
    mockQuery = {
      data: { providers: [configuredProvider] },
      isLoading: false,
      error: null,
      refetch: mockRefetch,
    };
  });

  it('renders configured providers', () => {
    render(<ProvidersManagement />);
    expect(screen.getByRole('heading', { name: 'com_ui_providers' })).toBeInTheDocument();
    expect(screen.getByText('acme')).toBeInTheDocument();
    expect(screen.getByText('https://api.acme.test/v1')).toBeInTheDocument();
    expect(screen.getByText('com_ui_providers_byo_key')).toBeInTheDocument();
  });

  it('adds a draft provider, generates YAML, and confirms deletion', () => {
    render(<ProvidersManagement />);
    fireEvent.click(screen.getByRole('button', { name: /com_ui_providers_add/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('com_ui_providers_name'), {
      target: { value: 'draft-one' },
    });
    fireEvent.change(within(dialog).getByLabelText('com_ui_providers_base_url'), {
      target: { value: 'https://draft.test/v1' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'com_ui_providers_add' }));

    expect(screen.getByText('draft-one')).toBeInTheDocument();
    expect(screen.getByText(/endpoints:/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_providers_delete' }));
    const confirm = screen.getByRole('dialog');
    expect(within(confirm).getByText('com_ui_providers_delete_confirm')).toBeInTheDocument();
    fireEvent.click(within(confirm).getByRole('button', { name: 'com_ui_delete' }));
    expect(screen.queryByText('draft-one')).not.toBeInTheDocument();
  });

  it('renders the empty state', () => {
    mockQuery = { ...mockQuery, data: { providers: [] } };
    render(<ProvidersManagement />);
    expect(screen.getByText('com_ui_providers_empty')).toBeInTheDocument();
  });

  it('renders the error state', () => {
    mockQuery = { ...mockQuery, data: undefined, error: new Error('boom') };
    render(<ProvidersManagement />);
    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_error_connection');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it('renders nothing for a signed-in non-admin', () => {
    const { container } = render(
      <AuthContext.Provider value={{ user: { role: 'USER' } } as never}>
        <ProvidersManagement />
      </AuthContext.Provider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
