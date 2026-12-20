import '@testing-library/jest-dom/extend-expect';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import BillingPaymentsManagement from '../BillingPaymentsManagement';
import { AuthContext } from '~/hooks/AuthContext';

const mockApply = jest.fn();
const mockShowToast = jest.fn();
const mockRefetch = jest.fn();
let mockPayments: Record<string, unknown>[] = [];
let mockQuery: {
  data?: { items: Record<string, unknown>[] };
  isLoading: boolean;
  error: unknown;
  refetch: jest.Mock;
};

jest.mock('~/data-provider/Admin/BillingPayments', () => ({
  useAdminDodoPaymentsQuery: () => mockQuery,
  useApplyAdminPaymentMutation: () => ({ mutate: mockApply, isPending: false }),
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

const succeededPayment = {
  paymentId: 'pay_123',
  status: 'succeeded',
  email: 'buyer@example.com',
  amount: 49900,
  createdAt: '2024-05-01T00:00:00.000Z',
  metadata: { tier: 'pro' },
};

describe('BillingPaymentsManagement', () => {
  beforeEach(() => {
    mockApply.mockReset();
    mockShowToast.mockReset();
    mockRefetch.mockReset();
    mockPayments = [succeededPayment];
    mockQuery = {
      data: { items: mockPayments },
      isLoading: false,
      error: null,
      refetch: mockRefetch,
    };
  });

  it('renders recent payments in a table', () => {
    render(<BillingPaymentsManagement />);
    expect(screen.getByRole('heading', { name: 'com_ui_billing_payments' })).toBeInTheDocument();
    expect(screen.getByText('pay_123')).toBeInTheDocument();
    expect(screen.getByText('buyer@example.com')).toBeInTheDocument();
    expect(screen.getByText('succeeded')).toBeInTheDocument();
  });

  it('confirms and applies a succeeded payment', () => {
    render(<BillingPaymentsManagement />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_billing_apply' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('com_ui_billing_apply_confirm')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'com_ui_billing_apply' }));
    expect(mockApply).toHaveBeenCalledWith({ paymentId: 'pay_123' }, expect.anything());
    const callbacks = mockApply.mock.calls[0][1] as {
      onSuccess: (data: { applied: number }) => void;
    };
    act(() => callbacks.onSuccess({ applied: 1 }));
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'com_ui_billing_applied', status: 'success' }),
    );
  });

  it('disables apply for non-succeeded payments', () => {
    mockPayments = [{ ...succeededPayment, paymentId: 'pay_456', status: 'failed' }];
    mockQuery = { ...mockQuery, data: { items: mockPayments } };
    render(<BillingPaymentsManagement />);
    expect(screen.getByRole('button', { name: 'com_ui_billing_apply' })).toBeDisabled();
  });

  it('renders empty and error states', () => {
    mockQuery = { ...mockQuery, data: { items: [] } };
    const { rerender } = render(<BillingPaymentsManagement />);
    expect(screen.getByText('com_ui_billing_empty')).toBeInTheDocument();

    mockQuery = { ...mockQuery, data: undefined, error: new Error('boom') };
    rerender(<BillingPaymentsManagement />);
    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_error_connection');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });

  it('renders nothing for a signed-in non-admin', () => {
    const { container } = render(
      <AuthContext.Provider value={{ user: { role: 'USER' } } as never}>
        <BillingPaymentsManagement />
      </AuthContext.Provider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
