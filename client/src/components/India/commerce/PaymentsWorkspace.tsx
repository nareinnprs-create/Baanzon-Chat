import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { IndianRupee } from 'lucide-react';
import { apiBaseUrl } from 'librechat-data-provider';
import { Alert, Button, Input, Label } from '@librechat/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Payment, PaymentPlan, UpiCreateResult } from '~/components/India/shared/types';
import {
  EmptyMessage,
  ErrorAlert,
  LoadingState,
  ResultBlock,
  SectionCard,
  StatusBadge,
  ValueList,
} from '~/components/India/shared/ui';
import { localizeOrFallback } from '~/components/India/shared/localize';
import { errorMessage, indiaApi } from '~/components/India/shared/api';
import { WorkspaceShell } from '~/components/Workspace';
import useIsAdmin from '~/components/Admin/useIsAdmin';
import { useLocalize } from '~/hooks';

type BillingTab = 'payments' | 'billing';

interface BillingSubscription {
  id: string;
  planId: string;
  planName?: string;
  status: string;
  nextRenewalAt?: string;
  lastRenewedAt?: string | null;
  renewalCount?: number;
  dunningAttempts?: number;
  lastFailureReason?: string | null;
}

interface BillingSeat {
  id: string;
  planId: string;
  planName?: string;
  seatIndex?: number;
  name?: string;
  email?: string;
  userId?: string | null;
  status: string;
}

interface BillingInvoice {
  id?: string;
  invoiceNumber: string;
  date: string;
  planId: string;
  planName: string;
  amountInr: number;
  grandTotalInr?: number;
  totalGstInr?: number;
  status?: string;
}

interface BillingProration {
  planId: string;
  planName: string;
  priceInr: number;
  seats: number;
  totalDays: number;
  remainingDays: number;
  unusedRatio: number;
  proratedCreditInr: number;
  proratedChargeInr: number;
}

async function billingRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${apiBaseUrl()}/api/india/payments${path}`, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init.body != null ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (response.status === 204) {
    return undefined as T;
  }
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    const body = data as { error?: string; message?: string } | null;
    throw Object.assign(
      new Error(body?.error ?? body?.message ?? `Request failed (${response.status})`),
      { status: response.status },
    );
  }
  return data as T;
}

function planName(plan: PaymentPlan): string {
  return plan.name ?? plan.title ?? plan.id;
}

function planPrice(plan: PaymentPlan): number | undefined {
  return plan.priceInr ?? plan.amountInr;
}

function paymentId(payment: Payment | undefined): string {
  return String(payment?.id ?? payment?._id ?? '');
}

export default function PaymentsWorkspace() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const queryClient = useQueryClient();
  const [planId, setPlanId] = useState('');
  const [amountInr, setAmountInr] = useState('');
  const [purpose, setPurpose] = useState('');
  const [providerTxnId, setProviderTxnId] = useState('');
  const [createResult, setCreateResult] = useState<UpiCreateResult | null>(null);
  const [verifyResult, setVerifyResult] = useState<{ ok: boolean; payment?: Payment } | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [referralCode, setReferralCode] = useState('');
  const [referralCopied, setReferralCopied] = useState(false);
  const [referralError, setReferralError] = useState<string | null>(null);
  const [referralSuccess, setReferralSuccess] = useState<string | null>(null);

  const isAdmin = useIsAdmin();
  const [tab, setTab] = useState<BillingTab>('payments');
  const [subscriptions, setSubscriptions] = useState<BillingSubscription[]>([]);
  const [seats, setSeats] = useState<BillingSeat[]>([]);
  const [invoices, setInvoices] = useState<BillingInvoice[]>([]);
  const [billingLoading, setBillingLoading] = useState(false);
  const [billingLoaded, setBillingLoaded] = useState(false);
  const [billingError, setBillingError] = useState<string | null>(null);
  const [billingBusy, setBillingBusy] = useState(false);
  const [billingPlanId, setBillingPlanId] = useState('');
  const [seatEmail, setSeatEmail] = useState('');
  const [seatName, setSeatName] = useState('');
  const [prorationStart, setProrationStart] = useState('');
  const [prorationEnd, setProrationEnd] = useState('');
  const [prorationSeats, setProrationSeats] = useState('1');
  const [proration, setProration] = useState<BillingProration | null>(null);
  const [renewalSummary, setRenewalSummary] = useState<string | null>(null);
  const [refundPaymentId, setRefundPaymentId] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [billingMessage, setBillingMessage] = useState<string | null>(null);
  const [invoicePlanId, setInvoicePlanId] = useState('');
  const [invoiceAmount, setInvoiceAmount] = useState('');

  const plansQuery = useQuery(['india', 'payments', 'plans'], () => indiaApi.getPlans(), {
    staleTime: 300_000,
  });
  const transactionsQuery = useQuery(
    ['india', 'payments', 'transactions'],
    () => indiaApi.getTransactions(),
    { staleTime: 30_000 },
  );
  const creditsQuery = useQuery(['india', 'payments', 'credits'], () => indiaApi.getCredits(), {
    staleTime: 30_000,
  });
  const referralsQuery = useQuery(
    ['india', 'payments', 'referrals'],
    () => indiaApi.getReferrals(),
    { staleTime: 30_000 },
  );

  const plans = plansQuery.data?.plans ?? [];
  const referrals = referralsQuery.data;
  const referralList = referrals?.referrals ?? [];

  const invalidatePayments = () => {
    void queryClient.invalidateQueries(['india', 'payments', 'transactions']);
    void queryClient.invalidateQueries(['india', 'payments', 'credits']);
  };

  const createMutation = useMutation(
    (payload: { planId?: string; amountInr: number; purpose?: string }) =>
      indiaApi.createUpiPayment(payload),
    {
      onSuccess: (result) => {
        setCreateResult(result);
        setVerifyResult(null);
        setCreateError(null);
        setVerifyError(null);
        invalidatePayments();
      },
      onError: (error) => {
        setCreateResult(null);
        setCreateError(
          errorMessage(
            error,
            l('com_ui_india_payments_create_error', 'Could not create UPI payment.'),
          ),
        );
      },
    },
  );

  const verifyMutation = useMutation(
    (payload: { paymentId: string; providerTxnId?: string }) => indiaApi.verifyUpiPayment(payload),
    {
      onSuccess: (result) => {
        setVerifyResult(result);
        setVerifyError(null);
        invalidatePayments();
      },
      onError: (error) =>
        setVerifyError(
          errorMessage(error, l('com_ui_india_payments_verify_error', 'Could not verify payment.')),
        ),
    },
  );

  const applyReferralMutation = useMutation((code: string) => indiaApi.applyReferral(code), {
    onSuccess: (result) => {
      setReferralError(null);
      setReferralSuccess(
        l(
          'com_ui_india_referrals_applied',
          `Referral code ${result.referral.code} applied. Reward credits unlock after your first paid plan.`,
        ),
      );
      setReferralCode('');
      void queryClient.invalidateQueries(['india', 'payments', 'referrals']);
      void queryClient.invalidateQueries(['india', 'payments', 'credits']);
    },
    onError: (error) => {
      setReferralSuccess(null);
      setReferralError(
        errorMessage(
          error,
          l('com_ui_india_referrals_apply_error', 'Could not apply referral code.'),
        ),
      );
    },
  });

  const handleApplyReferral = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = referralCode.trim().toUpperCase();
    if (code === '') {
      return;
    }
    applyReferralMutation.mutate(code);
  };

  const handleCopyReferral = async () => {
    const shareUrl = referrals?.shareUrl;
    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (!shareUrl || clipboard == null) {
      setReferralCopied(false);
      return;
    }
    try {
      await clipboard.writeText(shareUrl);
      setReferralCopied(true);
    } catch {
      setReferralCopied(false);
    }
  };

  const handlePlanChange = (value: string) => {
    setPlanId(value);
    const plan = plans.find((item) => item.id === value);
    const price = plan != null ? planPrice(plan) : undefined;
    if (price != null) {
      setAmountInr(String(price));
    }
  };

  const handleCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amount = Number(amountInr);
    if (!Number.isFinite(amount) || amount <= 0) {
      setCreateError(l('com_ui_india_payments_amount_invalid', 'Enter a valid amount in INR.'));
      return;
    }
    createMutation.mutate({
      amountInr: amount,
      ...(planId !== '' ? { planId } : {}),
      ...(purpose.trim() !== '' ? { purpose: purpose.trim() } : {}),
    });
  };

  const handleVerify = () => {
    const id = paymentId(createResult?.payment);
    if (id === '') {
      return;
    }
    verifyMutation.mutate({
      paymentId: id,
      ...(providerTxnId.trim() !== '' ? { providerTxnId: providerTxnId.trim() } : {}),
    });
  };

  const loadBilling = useCallback(async () => {
    setBillingLoading(true);
    setBillingError(null);
    try {
      const [subsData, seatsData, invoicesData] = await Promise.all([
        billingRequest<{ subscriptions: BillingSubscription[] }>('/subscriptions'),
        billingRequest<{ seats: BillingSeat[] }>('/subscriptions/seats'),
        billingRequest<{ invoices: BillingInvoice[] }>('/subscriptions/invoices'),
      ]);
      setSubscriptions(subsData.subscriptions ?? []);
      setSeats(seatsData.seats ?? []);
      setInvoices(invoicesData.invoices ?? []);
      setBillingLoaded(true);
    } catch (error) {
      setBillingError(errorMessage(error, 'com_ui_india_billing_load_error'));
    } finally {
      setBillingLoading(false);
      setBillingLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (tab === 'billing' && !billingLoaded && !billingLoading) {
      void loadBilling();
    }
  }, [tab, billingLoaded, billingLoading, loadBilling]);

  const runBillingAction = async (action: () => Promise<void>, fallback: string): Promise<void> => {
    setBillingBusy(true);
    setBillingError(null);
    setBillingMessage(null);
    try {
      await action();
    } catch (error) {
      setBillingError(errorMessage(error, fallback));
    } finally {
      setBillingBusy(false);
    }
  };

  const handleEnrollSubscription = () =>
    runBillingAction(
      async () => {
        if (!billingPlanId) return;
        await billingRequest('/subscriptions', {
          method: 'POST',
          body: JSON.stringify({ planId: billingPlanId }),
        });
        setBillingMessage(l('com_ui_india_billing_enrolled', 'Plan subscription saved.'));
        await loadBilling();
      },
      l('com_ui_india_billing_enroll_error', 'Could not enroll in this plan.'),
    );

  const handleCancelSubscription = (id: string) =>
    runBillingAction(
      async () => {
        await billingRequest(`/subscriptions/${encodeURIComponent(id)}/cancel`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
        setBillingMessage(l('com_ui_india_billing_cancelled', 'Subscription cancelled.'));
        await loadBilling();
      },
      l('com_ui_india_billing_cancel_error', 'Could not cancel the subscription.'),
    );

  const handleAllocateSeat = () =>
    runBillingAction(
      async () => {
        const planId = billingPlanId || plans[0]?.id || '';
        if (!planId || (!seatEmail.trim() && !seatName.trim())) return;
        await billingRequest('/subscriptions/seats', {
          method: 'POST',
          body: JSON.stringify({
            planId,
            seats: [
              {
                ...(seatEmail.trim() ? { email: seatEmail.trim() } : {}),
                ...(seatName.trim() ? { name: seatName.trim() } : {}),
              },
            ],
          }),
        });
        setSeatEmail('');
        setSeatName('');
        setBillingMessage(l('com_ui_india_billing_seat_allocated', 'Seat allocated.'));
        await loadBilling();
      },
      l('com_ui_india_billing_seat_error', 'Could not allocate the seat.'),
    );

  const handleReleaseSeat = (id: string) =>
    runBillingAction(
      async () => {
        await billingRequest(`/subscriptions/seats/${encodeURIComponent(id)}/release`, {
          method: 'POST',
          body: JSON.stringify({}),
        });
        setBillingMessage(l('com_ui_india_billing_seat_released', 'Seat released.'));
        await loadBilling();
      },
      l('com_ui_india_billing_seat_error', 'Could not allocate the seat.'),
    );

  const handleCalculateProration = () =>
    runBillingAction(
      async () => {
        const planId = billingPlanId || plans[0]?.id || '';
        if (!planId || !prorationStart || !prorationEnd) return;
        const result = await billingRequest<BillingProration>('/subscriptions/proration', {
          method: 'POST',
          body: JSON.stringify({
            planId,
            periodStart: prorationStart,
            periodEnd: prorationEnd,
            changeAt: new Date().toISOString(),
            seats: Number(prorationSeats) || 1,
          }),
        });
        setProration(result);
      },
      l('com_ui_india_billing_proration_error', 'Could not calculate proration.'),
    );

  const handleRunRenewals = () =>
    runBillingAction(
      async () => {
        const result = await billingRequest<{
          processed: number;
          renewedCount: number;
          failedCount: number;
        }>('/renewals/run', { method: 'POST', body: JSON.stringify({}) });
        setRenewalSummary(
          l(
            'com_ui_india_billing_renewals_result',
            `Processed ${result.processed}, renewed ${result.renewedCount}, failed ${result.failedCount}.`,
          ),
        );
        await loadBilling();
      },
      l('com_ui_india_billing_renewals_error', 'Could not run renewals.'),
    );

  const handleRefund = () =>
    runBillingAction(
      async () => {
        if (!refundPaymentId.trim()) return;
        await billingRequest('/refunds', {
          method: 'POST',
          body: JSON.stringify({
            paymentId: refundPaymentId.trim(),
            ...(refundReason.trim() ? { reason: refundReason.trim() } : {}),
          }),
        });
        setRefundPaymentId('');
        setRefundReason('');
        setBillingMessage(l('com_ui_india_billing_refunded', 'Payment refunded.'));
        await loadBilling();
      },
      l('com_ui_india_billing_refund_error', 'Could not refund the payment.'),
    );

  const handleGenerateInvoice = () =>
    runBillingAction(
      async () => {
        const planId = invoicePlanId || plans[0]?.id || '';
        if (!planId) return;
        const amount = Number(invoiceAmount);
        await billingRequest('/subscriptions/invoices', {
          method: 'POST',
          body: JSON.stringify({
            planId,
            ...(Number.isFinite(amount) && amount > 0 ? { amountInr: amount } : {}),
          }),
        });
        setInvoiceAmount('');
        setBillingMessage(l('com_ui_india_billing_invoice_created', 'Plan invoice generated.'));
        await loadBilling();
      },
      l('com_ui_india_billing_invoice_error', 'Could not generate the invoice.'),
    );

  const transactions = transactionsQuery.data?.transactions ?? [];
  const credits = creditsQuery.data;
  const creditsRecord =
    credits != null && typeof credits === 'object' && !Array.isArray(credits)
      ? (credits as Record<string, unknown>)
      : null;
  const creditsRaw =
    creditsRecord?.balance ?? (creditsRecord == null ? credits : creditsRecord.credits);
  const creditsText =
    typeof creditsRaw === 'number' || typeof creditsRaw === 'string' ? String(creditsRaw) : '—';

  return (
    <WorkspaceShell
      title={l('com_ui_india_payments_title', 'Payments')}
      description={l(
        'com_ui_india_payments_description',
        'Choose an INR plan, create a UPI payment, verify it and review transactions and credits.',
      )}
      icon={<IndianRupee className="size-4" aria-hidden="true" />}
      contentClassName="p-4 sm:p-6"
      tabs={[
        {
          id: 'payments',
          label: l('com_ui_india_payments_tab_payments', 'Payments & referrals'),
        },
        {
          id: 'billing',
          label: l('com_ui_india_payments_tab_billing', 'Subscriptions & billing'),
        },
      ]}
      activeTab={tab}
      onTabChange={(id) => setTab(id as BillingTab)}
    >
      {tab === 'billing' && (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4" data-testid="india-billing">
          {billingLoading && !billingLoaded ? (
            <LoadingState
              label={l('com_ui_india_billing_loading', 'Loading subscriptions and invoices...')}
            />
          ) : (
            <>
              {billingError != null && (
                <ErrorAlert
                  message={
                    billingError === 'com_ui_india_billing_load_error'
                      ? l(
                          'com_ui_india_billing_load_error',
                          'Could not load subscriptions, seats and invoices.',
                        )
                      : billingError
                  }
                />
              )}
              {billingMessage != null && <Alert variant="success">{billingMessage}</Alert>}

              <SectionCard
                title={l('com_ui_india_billing_subscriptions_title', 'Plan subscriptions')}
                description={l(
                  'com_ui_india_billing_subscriptions_desc',
                  'Recurring INR plans, renewal schedule and dunning state.',
                )}
                actions={
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void loadBilling()}
                    disabled={billingLoading}
                  >
                    {l('com_ui_india_payments_refresh', 'Refresh')}
                  </Button>
                }
              >
                {subscriptions.length === 0 ? (
                  <EmptyMessage>
                    {l('com_ui_india_billing_subscriptions_empty', 'No plan subscriptions yet.')}
                  </EmptyMessage>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {subscriptions.map((sub) => (
                      <li
                        key={sub.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-light bg-surface-secondary px-3 py-2 text-sm text-text-primary"
                      >
                        <div className="min-w-0">
                          <p className="font-medium">{sub.planName || sub.planId}</p>
                          <p className="text-xs text-text-secondary">
                            {l('com_ui_india_billing_next_renewal', 'Next renewal')}:{' '}
                            {sub.nextRenewalAt || '—'}
                            {sub.renewalCount != null
                              ? ` · ${l('com_ui_india_billing_renewal_count', 'Renewals')}: ${sub.renewalCount}`
                              : ''}
                            {sub.lastFailureReason ? ` · ${sub.lastFailureReason}` : ''}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge
                            tone={
                              sub.status === 'active'
                                ? 'success'
                                : sub.status === 'dunning'
                                  ? 'warning'
                                  : 'neutral'
                            }
                          >
                            {sub.status}
                          </StatusBadge>
                          {sub.status !== 'cancelled' && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={billingBusy}
                              onClick={() => void handleCancelSubscription(sub.id)}
                            >
                              {l('com_ui_india_billing_cancel', 'Cancel')}
                            </Button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {isAdmin && (
                  <div className="flex flex-wrap items-end gap-2 border-t border-border-light pt-3">
                    <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
                      <Label
                        htmlFor="india-billing-enroll-plan"
                        className="text-xs text-text-secondary"
                      >
                        {l('com_ui_india_billing_enroll_label', 'Enroll in plan')}
                      </Label>
                      <select
                        id="india-billing-enroll-plan"
                        value={billingPlanId}
                        onChange={(event) => setBillingPlanId(event.target.value)}
                        className="h-9 rounded-lg border border-border-medium bg-surface-primary px-3 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
                      >
                        <option value="">
                          {l('com_ui_india_payments_no_plan', 'No plan (custom amount)')}
                        </option>
                        {plans.map((plan) => (
                          <option key={plan.id} value={plan.id}>
                            {planName(plan)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={billingBusy || !billingPlanId}
                      onClick={() => void handleEnrollSubscription()}
                    >
                      {l('com_ui_india_billing_enroll', 'Enroll')}
                    </Button>
                  </div>
                )}
              </SectionCard>

              <SectionCard
                title={l('com_ui_india_billing_seats_title', 'Plan seats')}
                description={l(
                  'com_ui_india_billing_seats_desc',
                  'Allocate or release seats for group, college and SME plans.',
                )}
              >
                {seats.length === 0 ? (
                  <EmptyMessage>
                    {l('com_ui_india_billing_seats_empty', 'No seats allocated.')}
                  </EmptyMessage>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {seats.map((seat) => (
                      <li
                        key={seat.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-light bg-surface-secondary px-3 py-2 text-sm text-text-primary"
                      >
                        <span>
                          {seat.email || seat.name || seat.userId || seat.id}
                          {seat.planName ? ` · ${seat.planName}` : ''}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <StatusBadge tone={seat.status === 'active' ? 'success' : 'neutral'}>
                            {seat.status}
                          </StatusBadge>
                          {seat.status === 'active' && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={billingBusy}
                              onClick={() => void handleReleaseSeat(seat.id)}
                            >
                              {l('com_ui_india_billing_release_seat', 'Release')}
                            </Button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap items-end gap-2 border-t border-border-light pt-3">
                  <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
                    <Label
                      htmlFor="india-billing-seat-email"
                      className="text-xs text-text-secondary"
                    >
                      {l('com_ui_india_billing_seat_email', 'Seat email')}
                    </Label>
                    <Input
                      id="india-billing-seat-email"
                      value={seatEmail}
                      onChange={(event) => setSeatEmail(event.target.value)}
                    />
                  </div>
                  <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
                    <Label
                      htmlFor="india-billing-seat-name"
                      className="text-xs text-text-secondary"
                    >
                      {l('com_ui_india_billing_seat_name', 'Seat name (optional)')}
                    </Label>
                    <Input
                      id="india-billing-seat-name"
                      value={seatName}
                      onChange={(event) => setSeatName(event.target.value)}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={billingBusy || (!seatEmail.trim() && !seatName.trim())}
                    onClick={() => void handleAllocateSeat()}
                  >
                    {l('com_ui_india_billing_allocate_seat', 'Allocate seat')}
                  </Button>
                </div>
              </SectionCard>

              <SectionCard
                title={l('com_ui_india_billing_proration_title', 'Proration')}
                description={l(
                  'com_ui_india_billing_proration_desc',
                  'Estimate the unused credit for a mid-cycle plan or seat change.',
                )}
              >
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
                    <Label
                      htmlFor="india-billing-proration-start"
                      className="text-xs text-text-secondary"
                    >
                      {l('com_ui_india_billing_period_start', 'Period start')}
                    </Label>
                    <Input
                      id="india-billing-proration-start"
                      type="date"
                      value={prorationStart}
                      onChange={(event) => setProrationStart(event.target.value)}
                    />
                  </div>
                  <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
                    <Label
                      htmlFor="india-billing-proration-end"
                      className="text-xs text-text-secondary"
                    >
                      {l('com_ui_india_billing_period_end', 'Period end')}
                    </Label>
                    <Input
                      id="india-billing-proration-end"
                      type="date"
                      value={prorationEnd}
                      onChange={(event) => setProrationEnd(event.target.value)}
                    />
                  </div>
                  <div className="flex w-24 flex-col gap-1">
                    <Label
                      htmlFor="india-billing-proration-seats"
                      className="text-xs text-text-secondary"
                    >
                      {l('com_ui_india_billing_proration_seats', 'Seats')}
                    </Label>
                    <Input
                      id="india-billing-proration-seats"
                      type="number"
                      min={1}
                      value={prorationSeats}
                      onChange={(event) => setProrationSeats(event.target.value)}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={billingBusy || !prorationStart || !prorationEnd}
                    onClick={() => void handleCalculateProration()}
                  >
                    {l('com_ui_india_billing_proration_calc', 'Calculate')}
                  </Button>
                </div>
                {proration != null && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-text-primary">
                    <StatusBadge tone="info">{proration.planName}</StatusBadge>
                    <span>
                      {l('com_ui_india_billing_proration_credit', 'Unused credit')}: ₹
                      {proration.proratedCreditInr}
                    </span>
                    <span>
                      {l('com_ui_india_billing_proration_days', 'Remaining days')}:{' '}
                      {proration.remainingDays}/{proration.totalDays}
                    </span>
                  </div>
                )}
              </SectionCard>

              <SectionCard
                title={l('com_ui_india_billing_invoices_title', 'Plan invoices')}
                description={l(
                  'com_ui_india_billing_invoices_desc',
                  'GST invoices issued for plan payments and renewals.',
                )}
              >
                {invoices.length === 0 ? (
                  <EmptyMessage>
                    {l('com_ui_india_billing_invoices_empty', 'No plan invoices yet.')}
                  </EmptyMessage>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {invoices.map((invoice) => (
                      <li
                        key={invoice.invoiceNumber}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-light bg-surface-secondary px-3 py-2 text-sm text-text-primary"
                      >
                        <span className="font-mono text-xs">{invoice.invoiceNumber}</span>
                        <span className="text-xs text-text-secondary">
                          {invoice.planName} · ₹{invoice.grandTotalInr ?? invoice.amountInr} ·{' '}
                          {invoice.date}
                        </span>
                        {invoice.status != null && (
                          <StatusBadge tone="neutral">{invoice.status}</StatusBadge>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {isAdmin && (
                  <div className="flex flex-wrap items-end gap-2 border-t border-border-light pt-3">
                    <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
                      <Label
                        htmlFor="india-billing-invoice-plan"
                        className="text-xs text-text-secondary"
                      >
                        {l('com_ui_india_billing_invoice_plan', 'Invoice plan')}
                      </Label>
                      <select
                        id="india-billing-invoice-plan"
                        value={invoicePlanId}
                        onChange={(event) => setInvoicePlanId(event.target.value)}
                        className="h-9 rounded-lg border border-border-medium bg-surface-primary px-3 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
                      >
                        <option value="">{plans[0]?.id ?? '—'}</option>
                        {plans.map((plan) => (
                          <option key={plan.id} value={plan.id}>
                            {planName(plan)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex w-32 flex-col gap-1">
                      <Label
                        htmlFor="india-billing-invoice-amount"
                        className="text-xs text-text-secondary"
                      >
                        {l('com_ui_india_billing_invoice_amount', 'Amount (INR)')}
                      </Label>
                      <Input
                        id="india-billing-invoice-amount"
                        type="number"
                        min={1}
                        value={invoiceAmount}
                        onChange={(event) => setInvoiceAmount(event.target.value)}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={billingBusy}
                      onClick={() => void handleGenerateInvoice()}
                    >
                      {l('com_ui_india_billing_invoice_create', 'Generate invoice')}
                    </Button>
                  </div>
                )}
              </SectionCard>

              {isAdmin && (
                <SectionCard
                  title={l('com_ui_india_billing_admin_title', 'Renewals & refunds')}
                  description={l(
                    'com_ui_india_billing_admin_desc',
                    'Run due plan renewals or refund a paid UPI payment.',
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={billingBusy}
                      onClick={() => void handleRunRenewals()}
                    >
                      {l('com_ui_india_billing_run_renewals', 'Run renewals')}
                    </Button>
                    {renewalSummary != null && (
                      <span role="status" className="text-xs text-text-secondary">
                        {renewalSummary}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-end gap-2 border-t border-border-light pt-3">
                    <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
                      <Label
                        htmlFor="india-billing-refund-payment"
                        className="text-xs text-text-secondary"
                      >
                        {l('com_ui_india_billing_refund_payment', 'Payment ID')}
                      </Label>
                      <Input
                        id="india-billing-refund-payment"
                        value={refundPaymentId}
                        onChange={(event) => setRefundPaymentId(event.target.value)}
                      />
                    </div>
                    <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
                      <Label
                        htmlFor="india-billing-refund-reason"
                        className="text-xs text-text-secondary"
                      >
                        {l('com_ui_india_billing_refund_reason', 'Reason (optional)')}
                      </Label>
                      <Input
                        id="india-billing-refund-reason"
                        value={refundReason}
                        onChange={(event) => setRefundReason(event.target.value)}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={billingBusy || !refundPaymentId.trim()}
                      onClick={() => void handleRefund()}
                    >
                      {l('com_ui_india_billing_refund', 'Refund')}
                    </Button>
                  </div>
                </SectionCard>
              )}
            </>
          )}
        </div>
      )}
      {tab === 'payments' && (
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
          <SectionCard
            title={l('com_ui_india_payments_plans_title', 'INR plans')}
            actions={
              credits != null && (
                <StatusBadge tone="info">
                  {l('com_ui_india_payments_credits', 'Credits')}: {creditsText}
                </StatusBadge>
              )
            }
          >
            {plansQuery.isLoading ? (
              <LoadingState label={l('com_ui_india_payments_plans_loading', 'Loading plans...')} />
            ) : plansQuery.isError ? (
              <ErrorAlert
                message={errorMessage(
                  plansQuery.error,
                  l('com_ui_india_payments_plans_error', 'Could not load plans.'),
                )}
                onRetry={() => void plansQuery.refetch()}
                retryLabel={l('com_ui_india_retry', 'Retry')}
              />
            ) : plans.length === 0 ? (
              <EmptyMessage>
                {l('com_ui_india_payments_plans_empty', 'No plans available.')}
              </EmptyMessage>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {plans.map((plan) => {
                  const price = planPrice(plan);
                  const active = plan.id === planId;
                  return (
                    <li
                      key={plan.id}
                      className={`flex flex-col gap-1.5 rounded-lg border p-3 ${
                        active
                          ? 'border-border-medium bg-surface-tertiary'
                          : 'border-border-light bg-surface-secondary'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-text-primary">
                          {planName(plan)}
                        </span>
                        {price != null && (
                          <span className="text-sm font-semibold text-text-primary">₹{price}</span>
                        )}
                      </div>
                      {plan.description != null && plan.description !== '' && (
                        <p className="text-xs text-text-secondary">{plan.description}</p>
                      )}
                      {Array.isArray(plan.features) && plan.features.length > 0 && (
                        <ul className="list-disc pl-4 text-xs text-text-secondary">
                          {plan.features.map((feature, index) => (
                            <li key={index}>{feature}</li>
                          ))}
                        </ul>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {plan.audience != null && (
                          <StatusBadge tone="neutral">{plan.audience}</StatusBadge>
                        )}
                        {plan.period != null && (
                          <StatusBadge tone="neutral">{plan.period}</StatusBadge>
                        )}
                        {plan.credits != null && (
                          <StatusBadge tone="info">
                            {plan.credits} {l('com_ui_india_payments_credits', 'Credits')}
                          </StatusBadge>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-1 self-start"
                        onClick={() => handlePlanChange(active ? '' : plan.id)}
                      >
                        {active
                          ? l('com_ui_india_payments_plan_selected', 'Selected')
                          : l('com_ui_india_payments_plan_select', 'Select plan')}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>

          <SectionCard title={l('com_ui_india_payments_upi_title', 'Create UPI payment')}>
            <form onSubmit={handleCreate} className="flex flex-col gap-2">
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
                  <Label htmlFor="india-payments-plan" className="text-xs text-text-secondary">
                    {l('com_ui_india_payments_plan_label', 'Plan (optional)')}
                  </Label>
                  <select
                    id="india-payments-plan"
                    value={planId}
                    onChange={(event) => handlePlanChange(event.target.value)}
                    className="h-9 rounded-lg border border-border-medium bg-surface-primary px-3 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
                  >
                    <option value="">
                      {l('com_ui_india_payments_no_plan', 'No plan (custom amount)')}
                    </option>
                    {plans.map((plan) => (
                      <option key={plan.id} value={plan.id}>
                        {planName(plan)}
                        {planPrice(plan) != null ? ` — ₹${planPrice(plan)}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex w-36 flex-col gap-1">
                  <Label htmlFor="india-payments-amount" className="text-xs text-text-secondary">
                    {l('com_ui_india_payments_amount_label', 'Amount (INR)')}
                  </Label>
                  <Input
                    id="india-payments-amount"
                    type="number"
                    min={1}
                    value={amountInr}
                    onChange={(event) => setAmountInr(event.target.value)}
                  />
                </div>
                <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
                  <Label htmlFor="india-payments-purpose" className="text-xs text-text-secondary">
                    {l('com_ui_india_payments_purpose_label', 'Purpose (optional)')}
                  </Label>
                  <Input
                    id="india-payments-purpose"
                    value={purpose}
                    onChange={(event) => setPurpose(event.target.value)}
                    placeholder={l(
                      'com_ui_india_payments_purpose_placeholder',
                      'e.g. Credits top-up',
                    )}
                  />
                </div>
              </div>
              <Button
                type="submit"
                variant="default"
                size="sm"
                disabled={createMutation.isLoading || amountInr.trim() === ''}
                className="self-start"
              >
                {l('com_ui_india_payments_create_button', 'Create UPI payment')}
              </Button>
            </form>
            {createError != null && <ErrorAlert message={createError} />}
            {createResult != null && (
              <div className="flex flex-col gap-2 border-t border-border-light pt-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge tone={createResult.ok ? 'success' : 'warning'}>
                    {createResult.ok
                      ? l('com_ui_india_payments_created', 'Payment created')
                      : l('com_ui_india_payments_not_created', 'Payment not created')}
                  </StatusBadge>
                  {createResult.mode != null && (
                    <StatusBadge tone="info">{createResult.mode}</StatusBadge>
                  )}
                  {createResult.payment?.status != null && (
                    <StatusBadge tone="neutral">{String(createResult.payment.status)}</StatusBadge>
                  )}
                </div>
                {createResult.upiUri != null && (
                  <p className="break-all text-xs text-text-secondary">
                    {l('com_ui_india_payments_upi_uri', 'UPI URI')}:{' '}
                    <code className="rounded bg-surface-secondary px-1 py-0.5 text-text-primary">
                      {createResult.upiUri}
                    </code>
                  </p>
                )}
                {createResult.payment != null && <ValueList value={createResult.payment} />}
                {createResult.qrPayload != null && (
                  <details className="text-xs text-text-secondary">
                    <summary className="cursor-pointer">
                      {l('com_ui_india_payments_qr_payload', 'QR payload')}
                    </summary>
                    <pre className="mt-1 whitespace-pre-wrap break-all rounded bg-surface-secondary p-2 text-text-primary">
                      {createResult.qrPayload}
                    </pre>
                  </details>
                )}
                {paymentId(createResult.payment) !== '' && (
                  <div className="flex flex-wrap items-end gap-2 border-t border-border-light pt-3">
                    <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
                      <Label htmlFor="india-payments-txn" className="text-xs text-text-secondary">
                        {l('com_ui_india_payments_txn_label', 'UPI reference (optional)')}
                      </Label>
                      <Input
                        id="india-payments-txn"
                        value={providerTxnId}
                        onChange={(event) => setProviderTxnId(event.target.value)}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={verifyMutation.isLoading}
                      onClick={handleVerify}
                    >
                      {l('com_ui_india_payments_verify_button', 'Verify payment')}
                    </Button>
                  </div>
                )}
              </div>
            )}
            {verifyError != null && <ErrorAlert message={verifyError} />}
            {verifyResult != null && (
              <Alert variant={verifyResult.ok ? 'success' : 'warning'}>
                {verifyResult.ok
                  ? l('com_ui_india_payments_verified', 'Payment verified')
                  : l('com_ui_india_payments_not_verified', 'Payment not verified')}
                {verifyResult.payment?.status != null
                  ? ` · ${String(verifyResult.payment.status)}`
                  : ''}
              </Alert>
            )}
          </SectionCard>

          <SectionCard
            title={l('com_ui_india_referrals_title', 'Referrals')}
            description={l(
              'com_ui_india_referrals_description',
              "Share your code or apply a friend's code to earn credits.",
            )}
            actions={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void referralsQuery.refetch()}
              >
                {l('com_ui_india_payments_refresh', 'Refresh')}
              </Button>
            }
          >
            {referralsQuery.isLoading ? (
              <LoadingState label={l('com_ui_india_referrals_loading', 'Loading referrals...')} />
            ) : referralsQuery.isError ? (
              <ErrorAlert
                message={errorMessage(
                  referralsQuery.error,
                  l('com_ui_india_referrals_error', 'Could not load referrals.'),
                )}
                onRetry={() => void referralsQuery.refetch()}
                retryLabel={l('com_ui_india_retry', 'Retry')}
              />
            ) : (
              <div className="flex flex-col gap-3">
                {referrals != null && (
                  <>
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
                        <span className="text-xs text-text-secondary">
                          {l('com_ui_india_referrals_code_label', 'Your referral code')}
                        </span>
                        <code className="rounded-lg border border-border-light bg-surface-secondary px-3 py-2 text-sm font-semibold text-text-primary">
                          {referrals.code}
                        </code>
                      </div>
                      <div className="flex min-w-[12rem] flex-[2] flex-col gap-1">
                        <Label
                          htmlFor="india-referrals-share-url"
                          className="text-xs text-text-secondary"
                        >
                          {l('com_ui_india_referrals_share_label', 'Share link')}
                        </Label>
                        <Input
                          id="india-referrals-share-url"
                          readOnly
                          value={referrals.shareUrl}
                          onFocus={(event) => event.currentTarget.select()}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!referrals.shareUrl}
                        onClick={() => void handleCopyReferral()}
                      >
                        {referralCopied
                          ? l('com_ui_india_referrals_copied', 'Copied')
                          : l('com_ui_india_referrals_copy', 'Copy share link')}
                      </Button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge tone="info">
                        {l('com_ui_india_referrals_reward_per', 'Reward per referral')}:{' '}
                        {referrals.rewardCredits} {l('com_ui_india_payments_credits', 'Credits')}
                      </StatusBadge>
                      <StatusBadge tone="success">
                        {l('com_ui_india_referrals_rewards_earned', 'Rewards earned')}:{' '}
                        {referrals.totalRewardCredits}{' '}
                        {l('com_ui_india_payments_credits', 'Credits')}
                      </StatusBadge>
                      <StatusBadge tone="neutral">
                        {referrals.pendingCount} {l('com_ui_india_referrals_pending', 'pending')}
                      </StatusBadge>
                      <StatusBadge tone="neutral">
                        {referrals.rewardedCount} {l('com_ui_india_referrals_rewarded', 'rewarded')}
                      </StatusBadge>
                    </div>
                  </>
                )}

                <form
                  onSubmit={handleApplyReferral}
                  className="flex flex-wrap items-end gap-2 border-t border-border-light pt-3"
                >
                  <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
                    <Label
                      htmlFor="india-referrals-apply-code"
                      className="text-xs text-text-secondary"
                    >
                      {l('com_ui_india_referrals_apply_label', 'Apply a referral code')}
                    </Label>
                    <Input
                      id="india-referrals-apply-code"
                      value={referralCode}
                      onChange={(event) => setReferralCode(event.target.value)}
                      placeholder={l('com_ui_india_referrals_apply_placeholder', 'BZXXXXXXXX')}
                      autoComplete="off"
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="default"
                    size="sm"
                    disabled={applyReferralMutation.isLoading || referralCode.trim() === ''}
                  >
                    {l('com_ui_india_referrals_apply_button', 'Apply code')}
                  </Button>
                </form>
                {referralError != null && <ErrorAlert message={referralError} />}
                {referralSuccess != null && <Alert variant="success">{referralSuccess}</Alert>}

                <div className="flex flex-col gap-1.5 border-t border-border-light pt-3">
                  <h3 className="text-xs font-semibold text-text-secondary">
                    {l('com_ui_india_referrals_list_title', 'Your referrals')}
                  </h3>
                  {referralList.length === 0 ? (
                    <EmptyMessage>
                      {l('com_ui_india_referrals_empty', 'No referrals yet.')}
                    </EmptyMessage>
                  ) : (
                    <ul className="flex flex-col gap-1.5">
                      {referralList.map((item) => (
                        <li
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-light bg-surface-secondary px-3 py-2 text-sm text-text-primary"
                        >
                          <span className="font-medium">{item.code}</span>
                          <span className="text-xs text-text-secondary">
                            {l('com_ui_india_referrals_reward', 'Reward')}: {item.rewardCredits}{' '}
                            {l('com_ui_india_payments_credits', 'Credits')}
                          </span>
                          <StatusBadge
                            tone={
                              item.status === 'rewarded'
                                ? 'success'
                                : item.status === 'pending'
                                  ? 'warning'
                                  : 'neutral'
                            }
                          >
                            {item.status}
                          </StatusBadge>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </SectionCard>

          <div className="grid gap-4 md:grid-cols-2">
            <SectionCard
              title={l('com_ui_india_payments_transactions_title', 'Transactions')}
              actions={
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void transactionsQuery.refetch()}
                >
                  {l('com_ui_india_payments_refresh', 'Refresh')}
                </Button>
              }
            >
              {transactionsQuery.isLoading ? (
                <LoadingState
                  label={l('com_ui_india_payments_transactions_loading', 'Loading transactions...')}
                />
              ) : transactionsQuery.isError ? (
                <ErrorAlert
                  message={errorMessage(
                    transactionsQuery.error,
                    l('com_ui_india_payments_transactions_error', 'Could not load transactions.'),
                  )}
                  onRetry={() => void transactionsQuery.refetch()}
                  retryLabel={l('com_ui_india_retry', 'Retry')}
                />
              ) : transactions.length === 0 ? (
                <EmptyMessage>
                  {l('com_ui_india_payments_transactions_empty', 'No transactions yet.')}
                </EmptyMessage>
              ) : (
                <ValueList value={transactions} />
              )}
            </SectionCard>

            <ResultBlock
              title={l('com_ui_india_payments_credits_title', 'Credits')}
              value={credits}
            />
          </div>
        </div>
      )}
    </WorkspaceShell>
  );
}
