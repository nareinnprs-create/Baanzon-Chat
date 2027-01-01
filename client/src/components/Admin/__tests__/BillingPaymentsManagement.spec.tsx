import '@testing-library/jest-dom/extend-expect';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const mockListIndiaPlans = jest.fn();
const mockListIndiaSubscriptions = jest.fn();
const mockListIndiaInvoices = jest.fn();
const mockListIndiaTransactions = jest.fn();
const mockRunIndiaRenewals = jest.fn();
const mockRefundIndiaPayment = jest.fn();
const mockEnrollIndiaSubscription = jest.fn();
const mockCancelIndiaSubscription = jest.fn();

jest.mock('../adminApi', () => ({
  isEndpointUnavailable: () => false,
  listIndiaPlans: (...args: unknown[]) => mockListIndiaPlans(...args),
  listIndiaSubscriptions: (...args: unknown[]) => mockListIndiaSubscriptions(...args),
  listIndiaInvoices: (...args: unknown[]) => mockListIndiaInvoices(...args),
  listIndiaTransactions: (...args: unknown[]) => mockListIndiaTransactions(...args),
  runIndiaRenewals: (...args: unknown[]) => mockRunIndiaRenewals(...args),
  refundIndiaPayment: (...args: unknown[]) => mockRefundIndiaPayment(...args),
  enrollIndiaSubscription: (...args: unknown[]) => mockEnrollIndiaSubscription(...args),
  cancelIndiaSubscription: (...args: unknown[]) => mockCancelIndiaSubscription(...args),
}));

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
    mockListIndiaPlans.mockReset().mockResolvedValue({
      plans: [{ id: 'pro-monthly', name: 'Pro monthly', priceInr: 499, period: 'month' }],
    });
    mockListIndiaSubscriptions.mockReset().mockResolvedValue({
      subscriptions: [
        {
          id: 'sub-1',
          planId: 'pro-monthly',
          planName: 'Pro monthly',
          status: 'active',
          nextRenewalAt: '2026-02-01T00:00:00.000Z',
        },
      ],
    });
    mockListIndiaInvoices.mockReset().mockResolvedValue({
      invoices: [
        {
          invoiceNumber: 'BZP-202601-0001',
          date: '2026-01-02',
          planId: 'pro-monthly',
          planName: 'Pro monthly',
          amountInr: 499,
          grandTotalInr: 499,
        },
      ],
    });
    mockListIndiaTransactions.mockReset().mockResolvedValue({
      transactions: [{ id: 'txn-1', amountInr: 499, status: 'paid' }],
    });
    mockRunIndiaRenewals.mockReset().mockResolvedValue({
      ok: true,
      processed: 1,
      renewedCount: 1,
      failedCount: 0,
    });
    mockRefundIndiaPayment.mockReset().mockResolvedValue({ ok: true });
    mockEnrollIndiaSubscription.mockReset().mockResolvedValue({ subscription: { id: 'sub-2' } });
    mockCancelIndiaSubscription.mockReset().mockResolvedValue({ subscription: { id: 'sub-1' } });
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

  it('renders India UPI plans, subscriptions, invoices, transactions and admin actions', async () => {
    render(<BillingPaymentsManagement />);
    fireEvent.click(screen.getByRole('tab', { name: 'com_ui_admin_billing_tab_india' }));
    expect((await screen.findAllByText('Pro monthly')).length).toBeGreaterThan(0);
    expect(await screen.findByText('BZP-202601-0001')).toBeInTheDocument();
    expect(screen.getByText('txn-1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_billing_india_renewals' }));
    await waitFor(() => expect(mockRunIndiaRenewals).toHaveBeenCalled());
    expect(await screen.findByRole('status')).toHaveTextContent(
      'com_ui_admin_billing_india_renewals_result',
    );

    fireEvent.change(screen.getByLabelText('com_ui_admin_billing_india_refund_payment_id'), {
      target: { value: 'pay-1' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'com_ui_admin_billing_india_refund_submit' }),
    );
    await waitFor(() =>
      expect(mockRefundIndiaPayment).toHaveBeenCalledWith('pay-1', undefined, undefined),
    );
  });

  it('redirects a signed-in non-admin to a new chat', () => {
    render(
      <AuthContext.Provider value={{ user: { role: 'USER' } } as never}>
        <MemoryRouter initialEntries={['/admin/billing']}>
          <Routes>
            <Route path="/admin/billing" element={<BillingPaymentsManagement />} />
            <Route path="/c/new" element={<div data-testid="new-chat" />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(screen.getByTestId('new-chat')).toBeInTheDocument();
  });
});
