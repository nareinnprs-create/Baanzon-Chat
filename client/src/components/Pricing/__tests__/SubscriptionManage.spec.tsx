import { dataService } from 'librechat-data-provider';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useBillingSubscription } from '~/data-provider/Billing/queries';
import SubscriptionManage from '../SubscriptionManage';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/data-provider/Billing/queries', () => ({
  useBillingSubscription: jest.fn(),
}));

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      getBillingInvoices: jest.fn(),
      cancelBillingSubscription: jest.fn(),
      resumeBillingSubscription: jest.fn(),
      changeBillingPlan: jest.fn(),
    },
  };
});

const mockUseBillingSubscription = useBillingSubscription as jest.Mock;
const mockGetInvoices = dataService.getBillingInvoices as jest.Mock;
const mockCancel = dataService.cancelBillingSubscription as jest.Mock;
const mockResume = dataService.resumeBillingSubscription as jest.Mock;
const mockChangePlan = dataService.changeBillingPlan as jest.Mock;

const proSubscription = {
  tier: 'pro',
  status: 'active',
  product: 'pro',
  cancelAtPeriodEnd: false,
  currentPeriodEnd: null,
  packsRemaining: 0,
  dailyLimit: 0,
  usedToday: 0,
  remainingToday: 0,
};

function renderManage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <SubscriptionManage />
    </QueryClientProvider>,
  );
}

describe('SubscriptionManage', () => {
  beforeEach(() => {
    mockUseBillingSubscription.mockReturnValue({ data: proSubscription, isLoading: false });
    mockGetInvoices.mockResolvedValue({ invoices: [] });
    mockCancel.mockResolvedValue({ ok: true, cancelAtPeriodEnd: true });
    mockResume.mockResolvedValue({ ok: true, cancelAtPeriodEnd: false });
    mockChangePlan.mockResolvedValue({ ok: true, requiresCheckout: true });
  });

  it('lists receipts with a paid status badge and formatted amount', async () => {
    mockGetInvoices.mockResolvedValue({
      invoices: [
        {
          id: 'inv-1',
          date: '2026-01-02T00:00:00.000Z',
          source: 'dodo',
          product: 'pro',
          tier: 'pro',
          pack: null,
          kind: 'subscription',
          amount: 999,
          currency: 'INR',
          status: 'paid',
          externalId: 'ext-1',
        },
        {
          id: 'inv-2',
          date: '2026-01-03T00:00:00.000Z',
          source: 'dodo',
          product: 'lite_pack',
          tier: null,
          pack: 'lite_pack',
          kind: 'pack',
          amount: 99,
          currency: 'INR',
          status: 'failed',
          externalId: 'ext-2',
        },
      ],
    });
    renderManage();

    expect(await screen.findByText('com_ui_billing_invoices')).toBeInTheDocument();
    expect(screen.getByText('paid')).toBeInTheDocument();
    expect(screen.getByText('failed')).toBeInTheDocument();
    expect(screen.getByText('INR 999')).toBeInTheDocument();
    expect(screen.getByText('Lite_pack')).toBeInTheDocument();
  });

  it('schedules cancellation and shows the confirmation message', async () => {
    renderManage();

    fireEvent.click(screen.getByTestId('cancel-subscription'));

    await waitFor(() => expect(mockCancel).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('com_ui_billing_cancel_done')).toBeInTheDocument();
  });

  it('offers resume while a cancellation is pending', async () => {
    mockUseBillingSubscription.mockReturnValue({
      data: { ...proSubscription, cancelAtPeriodEnd: true },
      isLoading: false,
    });
    renderManage();

    fireEvent.click(screen.getByTestId('resume-subscription'));

    await waitFor(() => expect(mockResume).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('com_ui_billing_resume_done')).toBeInTheDocument();
  });

  it('switches down to a lower tier and explains when checkout is required', async () => {
    renderManage();

    fireEvent.click(screen.getByTestId('switch-plan-lite'));

    await waitFor(() => expect(mockChangePlan).toHaveBeenCalledWith('lite'));
    expect(await screen.findByText('com_ui_billing_upgrade_via_checkout')).toBeInTheDocument();
  });

  it('shows an invoice error with retry', async () => {
    mockGetInvoices.mockRejectedValue(new Error('boom'));
    renderManage();

    expect(await screen.findByText('com_ui_billing_invoices_error')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
    await waitFor(() => expect(mockGetInvoices).toHaveBeenCalledTimes(2));
  });
});
