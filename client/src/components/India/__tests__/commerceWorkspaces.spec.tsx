import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import ConnectorsWorkspace from '../commerce/ConnectorsWorkspace';
import TemplatesWorkspace from '../commerce/TemplatesWorkspace';
import PaymentsWorkspace from '../commerce/PaymentsWorkspace';
import ExpertsWorkspace from '../commerce/ExpertsWorkspace';
import { indiaApi } from '~/components/India/shared/api';

jest.setTimeout(30_000);

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: { defaultValue?: string }) =>
    options?.defaultValue ?? key,
}));

jest.mock('~/components/India/shared/api', () => ({
  indiaApi: {
    getPlans: jest.fn(),
    createUpiPayment: jest.fn(),
    verifyUpiPayment: jest.fn(),
    getTransactions: jest.fn(),
    getCredits: jest.fn(),
    getReferrals: jest.fn(),
    applyReferral: jest.fn(),
    getConnectors: jest.fn(),
    getConnectorStatus: jest.fn(),
    connectConnector: jest.fn(),
    disconnectConnector: jest.fn(),
    executeConnector: jest.fn(),
    getTemplates: jest.fn(),
    getTemplate: jest.fn(),
    applyTemplate: jest.fn(),
    getExperts: jest.fn(),
    getExpert: jest.fn(),
    rateExpert: jest.fn(),
    bookExpert: jest.fn(),
    getBookings: jest.fn(),
    updateBookingStatus: jest.fn(),
    rescheduleBooking: jest.fn(),
    cancelBooking: jest.fn(),
    initiateBookingPayment: jest.fn(),
    requestBookingPayout: jest.fn(),
    settleBookingPayment: jest.fn(),
    updateBookingPayoutStatus: jest.fn(),
    getPayoutLedger: jest.fn(),
  },
  errorMessage: (error: unknown, fallback: string) =>
    error instanceof Error && error.message ? error.message : fallback,
}));

const api = indiaApi as jest.Mocked<typeof indiaApi>;

function renderWithQuery(ui: ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  jest.resetAllMocks();
});

describe('PaymentsWorkspace', () => {
  it('selects a plan, creates and verifies a UPI payment, and shows transactions/credits', async () => {
    api.getPlans.mockResolvedValue({
      plans: [
        {
          id: 'p1',
          name: 'Student pack',
          priceInr: 99,
          description: 'Monthly credits',
          credits: 100,
          audience: 'student',
        },
      ],
    });
    api.getTransactions.mockResolvedValue({
      transactions: [{ id: 't1', amountInr: 99, status: 'success', purpose: 'credits' }],
    });
    api.getCredits.mockResolvedValue({ credits: 100 });
    api.getReferrals.mockResolvedValue({
      code: 'BZ12345678',
      shareUrl: 'https://baanzon.com/register?ref=BZ12345678',
      rewardCredits: 50,
      totalRewardCredits: 0,
      pendingCount: 0,
      rewardedCount: 0,
      referrals: [],
    });
    api.createUpiPayment.mockResolvedValue({
      ok: true,
      payment: { id: 'pay1', amountInr: 99, status: 'pending' },
      upiUri: 'upi://pay?pa=test@upi&am=99',
      qrPayload: '{"pa":"test@upi"}',
      mode: 'mock',
    });
    api.verifyUpiPayment.mockResolvedValue({
      ok: true,
      payment: { id: 'pay1', status: 'paid' },
    });

    renderWithQuery(<PaymentsWorkspace />);

    expect(await screen.findByText('Student pack')).toBeInTheDocument();
    expect(await screen.findByText('success')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Select plan' }));
    expect(screen.getByLabelText('Amount (INR)')).toHaveValue(99);
    fireEvent.click(screen.getByRole('button', { name: 'Create UPI payment' }));
    await waitFor(() =>
      expect(api.createUpiPayment).toHaveBeenCalledWith({ amountInr: 99, planId: 'p1' }),
    );
    expect(await screen.findByText('Payment created')).toBeInTheDocument();
    expect(screen.getByText('upi://pay?pa=test@upi&am=99')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('UPI reference (optional)'), {
      target: { value: 'UTR123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Verify payment' }));
    await waitFor(() =>
      expect(api.verifyUpiPayment).toHaveBeenCalledWith({
        paymentId: 'pay1',
        providerTxnId: 'UTR123',
      }),
    );
    expect(await screen.findByText('Payment verified · paid')).toBeInTheDocument();
  });

  it('shows referral code/share link, copies it, lists referrals and applies a code', async () => {
    const summary = {
      code: 'BZ12345678',
      shareUrl: 'https://baanzon.com/register?ref=BZ12345678',
      rewardCredits: 50,
      totalRewardCredits: 50,
      pendingCount: 1,
      rewardedCount: 1,
      referrals: [
        {
          id: 'r1',
          role: 'applied' as const,
          code: 'BZTEST1234',
          status: 'rewarded' as const,
          rewardCredits: 50,
        },
        {
          id: 'r2',
          role: 'applied' as const,
          code: 'BZPENDING1',
          status: 'pending' as const,
          rewardCredits: 50,
        },
      ],
    };
    api.getPlans.mockResolvedValue({ plans: [] });
    api.getTransactions.mockResolvedValue({ transactions: [] });
    api.getCredits.mockResolvedValue({ balance: 50 });
    const appliedReferral = {
      id: 'r3',
      role: 'applied' as const,
      code: 'BZABCDEFGH',
      status: 'pending' as const,
      rewardCredits: 50,
    };
    const updatedSummary = {
      ...summary,
      pendingCount: 2,
      referrals: [...summary.referrals, appliedReferral],
    };
    api.getReferrals.mockResolvedValueOnce(summary).mockResolvedValue(updatedSummary);
    api.applyReferral.mockResolvedValue({
      ok: true,
      referral: appliedReferral,
      summary: updatedSummary,
    });
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });

    renderWithQuery(<PaymentsWorkspace />);

    expect(await screen.findByText('BZ12345678')).toBeInTheDocument();
    expect(screen.getByLabelText('Share link')).toHaveValue(
      'https://baanzon.com/register?ref=BZ12345678',
    );
    expect(screen.getByText('BZTEST1234')).toBeInTheDocument();
    expect(screen.getByText('BZPENDING1')).toBeInTheDocument();
    expect(screen.getByText(/Rewards earned/)).toHaveTextContent('Rewards earned: 50 Credits');

    fireEvent.click(screen.getByRole('button', { name: 'Copy share link' }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('https://baanzon.com/register?ref=BZ12345678'),
    );
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Apply a referral code'), {
      target: { value: ' bzabcdefgh ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Apply code' }));
    await waitFor(() => expect(api.applyReferral).toHaveBeenCalledWith('BZABCDEFGH'));
    expect(await screen.findByText(/Referral code BZABCDEFGH applied/)).toBeInTheDocument();
    expect(await screen.findByText('BZABCDEFGH')).toBeInTheDocument();
    expect(screen.getByLabelText('Apply a referral code')).toHaveValue('');

    api.applyReferral.mockRejectedValueOnce(new Error('Referral code already applied'));
    fireEvent.change(screen.getByLabelText('Apply a referral code'), {
      target: { value: 'BZABCDEFGH' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Apply code' }));
    await waitFor(() => expect(api.applyReferral).toHaveBeenCalledTimes(2));
    await waitFor(() => {
      const alerts = screen.getAllByRole('alert').map((el) => el.textContent ?? '');
      expect(alerts.join(' | ')).toContain('Referral code already applied');
    });
  });

  it('renders subscriptions, seats, proration, invoices and admin renewal/refund actions', async () => {
    const originalFetch = global.fetch;
    const fetchMock = jest.fn().mockImplementation((url: string) => {
      if (url.endsWith('/payments/plans')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                plans: [{ id: 'group-seat-pack', name: 'Group pack', priceInr: 999 }],
              }),
            ),
        });
      }
      if (url.endsWith('/payments/subscriptions')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                subscriptions: [
                  {
                    id: 'sub-1',
                    planId: 'group-seat-pack',
                    planName: 'Group pack',
                    status: 'active',
                    nextRenewalAt: '2026-02-01T00:00:00.000Z',
                    renewalCount: 1,
                  },
                ],
              }),
            ),
        });
      }
      if (url.endsWith('/payments/subscriptions/seats')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                seats: [
                  {
                    id: 'seat-1',
                    planId: 'group-seat-pack',
                    planName: 'Group pack',
                    email: 'student@example.com',
                    status: 'active',
                  },
                ],
              }),
            ),
        });
      }
      if (url.endsWith('/payments/subscriptions/invoices')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                invoices: [
                  {
                    invoiceNumber: 'BZP-202601-0001',
                    date: '2026-01-02',
                    planId: 'group-seat-pack',
                    planName: 'Group pack',
                    amountInr: 999,
                    grandTotalInr: 999,
                  },
                ],
              }),
            ),
        });
      }
      if (url.endsWith('/payments/subscriptions/proration')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify({
                planId: 'group-seat-pack',
                planName: 'Group pack',
                priceInr: 999,
                seats: 1,
                totalDays: 30,
                remainingDays: 15,
                unusedRatio: 0.5,
                proratedCreditInr: 500,
                proratedChargeInr: 500,
              }),
            ),
        });
      }
      if (url.endsWith('/payments/renewals/run')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify({ ok: true, processed: 1, renewedCount: 1, failedCount: 0 }),
            ),
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        text: () => Promise.resolve(JSON.stringify({ ok: true })),
      });
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    api.getPlans.mockResolvedValue({
      plans: [{ id: 'group-seat-pack', name: 'Group pack', priceInr: 999 }],
    });
    api.getTransactions.mockResolvedValue({ transactions: [] });
    api.getCredits.mockResolvedValue({ balance: 0 });
    api.getReferrals.mockResolvedValue({
      code: 'BZ12345678',
      shareUrl: 'https://baanzon.com/register?ref=BZ12345678',
      rewardCredits: 50,
      totalRewardCredits: 0,
      pendingCount: 0,
      rewardedCount: 0,
      referrals: [],
    });

    try {
      renderWithQuery(<PaymentsWorkspace />);
      await screen.findByText('Group pack');
      fireEvent.click(screen.getByRole('tab', { name: 'Subscriptions & billing' }));
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
      expect(screen.getByTestId('india-billing')).toHaveTextContent('student@example.com');
      expect(await screen.findByText('BZP-202601-0001')).toBeInTheDocument();
      expect(screen.getByText(/Next renewal/)).toHaveTextContent('2026-02-01T00:00:00.000Z');

      fireEvent.change(screen.getByLabelText('Period start'), { target: { value: '2026-01-01' } });
      fireEvent.change(screen.getByLabelText('Period end'), { target: { value: '2026-01-31' } });
      fireEvent.click(screen.getByRole('button', { name: 'Calculate' }));
      expect(await screen.findByText(/Unused credit/)).toHaveTextContent('₹500');

      fireEvent.click(screen.getByRole('button', { name: 'Run renewals' }));
      expect(await screen.findByRole('status')).toHaveTextContent(
        'Processed 1, renewed 1, failed 0.',
      );
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('/payments/renewals/run'),
        expect.objectContaining({ method: 'POST' }),
      );
    } finally {
      global.fetch = originalFetch;
    }
  });
});

describe('TemplatesWorkspace', () => {
  it('filters templates, previews the body and applies with fields', async () => {
    api.getTemplates.mockResolvedValue({
      templates: [
        {
          id: 'tpl1',
          title: 'Invoice reminder',
          description: 'Gentle payment reminder',
          category: 'billing',
          role: 'sme',
          body: 'Dear {{name}}, please pay {{amount}}.',
          fields: ['name', 'amount'],
        },
      ],
    });
    api.applyTemplate.mockResolvedValue({
      ok: true,
      result: { message: 'Reminder ready for Ravi', body: 'Dear Ravi, please pay 500.' },
    });

    renderWithQuery(<TemplatesWorkspace />);

    expect(await screen.findByText('Invoice reminder')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Search templates'), { target: { value: 'reminder' } });
    await waitFor(() =>
      expect(api.getTemplates).toHaveBeenCalledWith({ q: 'reminder', category: '', role: '' }),
    );

    fireEvent.click(screen.getByRole('button', { name: /Invoice reminder/ }));
    expect(screen.getByText('Dear {{name}}, please pay {{amount}}.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('name'), { target: { value: 'Ravi' } });
    fireEvent.change(screen.getByLabelText('amount'), { target: { value: '500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply template' }));
    await waitFor(() =>
      expect(api.applyTemplate).toHaveBeenCalledWith('tpl1', { name: 'Ravi', amount: '500' }),
    );
    expect(await screen.findByText('Applied template')).toBeInTheDocument();
    expect(screen.getByText('Reminder ready for Ravi')).toBeInTheDocument();
  });
});

describe('ExpertsWorkspace', () => {
  it('filters experts, opens details, rates and books', async () => {
    api.getExperts.mockResolvedValue({
      experts: [
        { id: 'e1', name: 'CA Meera', role: 'Chartered Accountant', rating: 4.8, rate: 499 },
      ],
    });
    api.getExpert.mockResolvedValue({
      expert: {
        id: 'e1',
        name: 'CA Meera',
        role: 'Chartered Accountant',
        bio: 'GST and ITR specialist',
        rating: 4.8,
        rate: 499,
        sessions: 120,
      },
    });
    api.rateExpert.mockResolvedValue({ ok: true, rating: { id: 'e1', rating: 5 } });
    api.bookExpert.mockResolvedValue({
      ok: true,
      booking: { id: 'b1', topic: 'GST filing', status: 'confirmed' },
    });
    api.getBookings.mockResolvedValue({
      bookings: [
        {
          id: 'b1',
          expertId: 'e1',
          expertName: 'CA Meera',
          topic: 'GST filing',
          slot: 'Tomorrow 5 PM',
          status: 'confirmed',
          paymentStatus: 'unpaid',
          priceInr: 499,
        },
        {
          id: 'b2',
          expertId: 'e1',
          expertName: 'CA Meera',
          topic: 'ITR review',
          slot: null,
          status: 'requested',
          paymentStatus: 'pending',
          priceInr: 499,
        },
        {
          id: 'b3',
          expertId: 'e1',
          expertName: 'CA Meera',
          topic: 'GST notice',
          slot: null,
          status: 'completed',
          paymentStatus: 'paid',
          payoutStatus: 'pending',
          priceInr: 499,
        },
        {
          id: 'b4',
          expertId: 'e1',
          expertName: 'CA Meera',
          topic: 'Tax review',
          slot: null,
          status: 'completed',
          paymentStatus: 'paid',
          payoutStatus: 'approved',
          priceInr: 499,
        },
        {
          id: 'b5',
          expertId: 'e1',
          expertName: 'CA Meera',
          topic: 'Bank rejected payout',
          slot: null,
          status: 'completed',
          paymentStatus: 'paid',
          payoutStatus: 'failed',
          priceInr: 499,
        },
      ],
    });
    api.updateBookingStatus.mockResolvedValue({ ok: true, booking: { id: 'b2' } });
    api.rescheduleBooking.mockResolvedValue({ ok: true, booking: { id: 'b2' } });
    api.cancelBooking.mockResolvedValue({ ok: true, booking: { id: 'b2' } });
    api.initiateBookingPayment.mockResolvedValue({
      ok: true,
      status: 'not_configured',
      paymentStatus: 'pending',
    });
    api.settleBookingPayment.mockResolvedValue({
      ok: true,
      paymentStatus: 'paid',
      payoutStatus: 'pending',
    });
    api.updateBookingPayoutStatus.mockResolvedValue({
      ok: true,
      payoutStatus: 'approved',
    });

    renderWithQuery(<ExpertsWorkspace />);

    expect((await screen.findAllByText('CA Meera')).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText('Search experts'), { target: { value: 'GST' } });
    await waitFor(() => expect(api.getExperts).toHaveBeenCalledWith({ q: 'GST', role: '' }));

    fireEvent.click(screen.getByRole('button', { name: /CA Meera/ }));
    expect(await screen.findByText('GST and ITR specialist')).toBeInTheDocument();
    await waitFor(() => expect(api.getExpert).toHaveBeenCalledWith('e1'));

    fireEvent.change(screen.getByLabelText('Rating'), { target: { value: '4' } });
    fireEvent.change(screen.getByLabelText('Review (optional)'), {
      target: { value: 'Very helpful' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit rating' }));
    await waitFor(() =>
      expect(api.rateExpert).toHaveBeenCalledWith('e1', { rating: 4, review: 'Very helpful' }),
    );
    expect(await screen.findByText('Rating submitted')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Topic'), { target: { value: 'GST filing' } });
    fireEvent.change(screen.getByLabelText('Preferred slot (optional)'), {
      target: { value: 'Tomorrow 5 PM' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Book expert' }));
    await waitFor(() =>
      expect(api.bookExpert).toHaveBeenCalledWith('e1', {
        topic: 'GST filing',
        slot: 'Tomorrow 5 PM',
      }),
    );
    expect(await screen.findByText('Booking confirmation')).toBeInTheDocument();
    expect(screen.getAllByText('confirmed').length).toBeGreaterThan(0);

    expect(await screen.findByText('My bookings')).toBeInTheDocument();
    const requestedCard = screen.getByRole('listitem', { name: 'ITR review booking' });
    expect(within(requestedCard).getByText('requested')).toBeInTheDocument();
    expect(within(requestedCard).getByText('pending')).toBeInTheDocument();

    fireEvent.click(within(requestedCard).getByRole('button', { name: 'Confirm booking' }));
    await waitFor(() =>
      expect(api.updateBookingStatus).toHaveBeenCalledWith('b2', { status: 'confirmed' }),
    );

    fireEvent.change(within(requestedCard).getByLabelText('New slot'), {
      target: { value: 'Wed 6 PM' },
    });
    fireEvent.click(within(requestedCard).getByRole('button', { name: 'Reschedule' }));
    await waitFor(() => expect(api.rescheduleBooking).toHaveBeenCalledWith('b2', 'Wed 6 PM'));

    fireEvent.click(within(requestedCard).getByRole('button', { name: 'Start payment' }));
    await waitFor(() => expect(api.initiateBookingPayment).toHaveBeenCalledWith('b2'));

    fireEvent.click(within(requestedCard).getByRole('button', { name: 'Mark paid (manual)' }));
    await waitFor(() => expect(api.settleBookingPayment).toHaveBeenCalledWith('b2'));

    fireEvent.click(within(requestedCard).getByRole('button', { name: 'Cancel booking' }));
    await waitFor(() => expect(api.cancelBooking).toHaveBeenCalledWith('b2'));

    const confirmedCard = screen.getByRole('listitem', { name: 'GST filing booking' });
    fireEvent.click(within(confirmedCard).getByRole('button', { name: 'Mark completed' }));
    await waitFor(() =>
      expect(api.updateBookingStatus).toHaveBeenCalledWith('b1', { status: 'completed' }),
    );

    const pendingPayoutCard = screen.getByRole('listitem', { name: 'GST notice booking' });
    expect(within(pendingPayoutCard).getByText('payout: pending')).toBeInTheDocument();
    fireEvent.click(within(pendingPayoutCard).getByRole('button', { name: 'Approve payout' }));
    await waitFor(() =>
      expect(api.updateBookingPayoutStatus).toHaveBeenCalledWith('b3', {
        payoutStatus: 'approved',
      }),
    );

    const approvedPayoutCard = screen.getByRole('listitem', { name: 'Tax review booking' });
    expect(within(approvedPayoutCard).getByText('payout: approved')).toBeInTheDocument();
    fireEvent.change(within(approvedPayoutCard).getByLabelText('Payout reference'), {
      target: { value: 'UTR999' },
    });
    fireEvent.click(within(approvedPayoutCard).getByRole('button', { name: 'Mark payout paid' }));
    await waitFor(() =>
      expect(api.updateBookingPayoutStatus).toHaveBeenCalledWith('b4', {
        payoutStatus: 'paid',
        payoutRef: 'UTR999',
      }),
    );
    fireEvent.click(within(approvedPayoutCard).getByRole('button', { name: 'Mark payout failed' }));
    await waitFor(() =>
      expect(api.updateBookingPayoutStatus).toHaveBeenCalledWith('b4', {
        payoutStatus: 'failed',
      }),
    );

    const failedPayoutCard = screen.getByRole('listitem', { name: 'Bank rejected payout booking' });
    expect(within(failedPayoutCard).getByText('payout: failed')).toBeInTheDocument();
    fireEvent.click(
      within(failedPayoutCard).getByRole('button', { name: 'Retry payout (back to pending)' }),
    );
    await waitFor(() =>
      expect(api.updateBookingPayoutStatus).toHaveBeenCalledWith('b5', {
        payoutStatus: 'pending',
      }),
    );
  });
});

describe('ConnectorsWorkspace', () => {
  it('shows configured/mode state and runs connect, execute and status operations', async () => {
    api.getConnectors.mockResolvedValue({
      providers: [
        {
          provider: 'digilocker',
          name: 'DigiLocker',
          configured: false,
          mode: 'mock',
          connected: true,
          description: 'Fetch documents',
          operations: [{ id: 'mock_operation', name: 'Mock operation' }],
        },
      ],
    });
    api.connectConnector.mockResolvedValue({ ok: true, configured: true, mode: 'mock' });
    api.executeConnector.mockResolvedValue({
      ok: true,
      result: { documentId: 'doc-1', mode: 'mock' },
    });
    api.getConnectorStatus.mockResolvedValue({
      provider: 'digilocker',
      configured: true,
      mode: 'mock',
    });

    renderWithQuery(<ConnectorsWorkspace />);

    expect(await screen.findByText('DigiLocker')).toBeInTheDocument();
    const card = screen.getByRole('listitem', { name: 'DigiLocker' });
    expect(within(card).getByText('Not configured')).toBeInTheDocument();
    expect(within(card).getByText('Mode: mock')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Execute operation DigiLocker' }));
    await waitFor(() =>
      expect(api.executeConnector).toHaveBeenCalledWith('digilocker', {
        operation: 'mock_operation',
        params: {},
      }),
    );
    expect(await screen.findByText('execute · digilocker')).toBeInTheDocument();
    expect(screen.getByText('doc-1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Connect DigiLocker' }));
    await waitFor(() => expect(api.connectConnector).toHaveBeenCalledWith('digilocker'));

    fireEvent.click(screen.getByRole('button', { name: 'Check status DigiLocker' }));
    await waitFor(() => expect(api.getConnectorStatus).toHaveBeenCalledWith('digilocker'));
    expect(await screen.findByText('Latest status')).toBeInTheDocument();
  });
});
