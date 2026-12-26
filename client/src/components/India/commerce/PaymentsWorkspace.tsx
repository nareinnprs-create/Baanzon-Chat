import { useState, type FormEvent } from 'react';
import { IndianRupee } from 'lucide-react';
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
import { useLocalize } from '~/hooks';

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
    >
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
                      {referrals.totalRewardCredits} {l('com_ui_india_payments_credits', 'Credits')}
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
                    placeholder="BZXXXXXXXX"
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
    </WorkspaceShell>
  );
}
