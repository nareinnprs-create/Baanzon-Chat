import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Navigate } from 'react-router-dom';
import { Button, Input, Label, Spinner, useToastContext } from '@librechat/client';
import type {
  IndiaBillingInvoice,
  IndiaBillingPlan,
  IndiaBillingSubscription,
  IndiaBillingTransaction,
  IndiaRenewalRunResult,
} from './adminApi';
import type { TranslationKeys } from '~/hooks';
import {
  cancelIndiaSubscription,
  enrollIndiaSubscription,
  isEndpointUnavailable,
  listIndiaInvoices,
  listIndiaPlans,
  listIndiaSubscriptions,
  listIndiaTransactions,
  refundIndiaPayment,
  runIndiaRenewals,
} from './adminApi';
import { AdminEmptyState, AdminLayout, localizeKey, useIsAdmin } from './index';
import { useLocalize } from '~/hooks';

function resolveErrorDisplay(
  localize: (key: TranslationKeys) => string,
  unavailable: boolean,
  error: string | null,
): string | null {
  if (unavailable) {
    return localize('com_ui_admin_billing_india_unavailable' as TranslationKeys);
  }
  if (error === 'com_ui_admin_console_action_error') {
    return localize(error as TranslationKeys);
  }
  return error;
}

function formatRenewalResult(
  localize: (key: TranslationKeys, options?: Record<string, unknown>) => string,
  result: IndiaRenewalRunResult,
): string {
  return localize('com_ui_admin_billing_india_renewals_result' as TranslationKeys, {
    processed: result.processed,
    renewed: result.renewedCount,
    failed: result.failedCount,
  });
}

function planLabel(plan: IndiaBillingPlan): string {
  return plan.name ?? plan.title ?? plan.id;
}

function formatDate(value?: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export default function IndiaBillingPanel() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const { showToast } = useToastContext();
  const [plans, setPlans] = useState<IndiaBillingPlan[]>([]);
  const [subscriptions, setSubscriptions] = useState<IndiaBillingSubscription[]>([]);
  const [invoices, setInvoices] = useState<IndiaBillingInvoice[]>([]);
  const [transactions, setTransactions] = useState<IndiaBillingTransaction[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState('');
  const [busy, setBusy] = useState(false);
  const [paymentId, setPaymentId] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [targetUserId, setTargetUserId] = useState('');
  const [renewalResult, setRenewalResult] = useState<IndiaRenewalRunResult | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    setUnavailable(false);
    try {
      const target = targetUserId.trim() || undefined;
      const [plansData, subsData, invoicesData, txnData] = await Promise.all([
        listIndiaPlans(),
        listIndiaSubscriptions(target),
        listIndiaInvoices(target),
        listIndiaTransactions(target),
      ]);
      setPlans(plansData.plans ?? []);
      setSubscriptions(subsData.subscriptions ?? []);
      setInvoices(invoicesData.invoices ?? []);
      setTransactions(txnData.transactions ?? []);
    } catch (err) {
      if (isEndpointUnavailable(err)) {
        setUnavailable(true);
      } else {
        setError(err instanceof Error ? err.message : 'com_ui_admin_console_action_error');
      }
    } finally {
      setIsLoading(false);
    }
  }, [targetUserId]);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  const handleEnroll = async () => {
    if (!selectedPlan) return;
    setBusy(true);
    try {
      await enrollIndiaSubscription(selectedPlan, targetUserId.trim() || undefined);
      showToast({
        message: localizeKey(localize, 'com_ui_admin_console_created'),
        status: 'success',
      });
      await load();
    } catch (err) {
      showToast({
        message:
          err instanceof Error
            ? err.message
            : localizeKey(localize, 'com_ui_admin_console_action_error'),
        status: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async (id: string) => {
    setBusy(true);
    try {
      await cancelIndiaSubscription(id);
      showToast({
        message: localizeKey(localize, 'com_ui_admin_console_deleted'),
        status: 'success',
      });
      await load();
    } catch (err) {
      showToast({
        message:
          err instanceof Error
            ? err.message
            : localizeKey(localize, 'com_ui_admin_console_action_error'),
        status: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRunRenewals = async () => {
    setBusy(true);
    setRenewalResult(null);
    try {
      const result = await runIndiaRenewals(undefined, targetUserId.trim() || undefined);
      setRenewalResult(result);
      showToast({
        message: formatRenewalResult(localize, result),
        status: result.failedCount > 0 ? 'warning' : 'success',
      });
      await load();
    } catch (err) {
      showToast({
        message:
          err instanceof Error
            ? err.message
            : localizeKey(localize, 'com_ui_admin_console_action_error'),
        status: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRefund = async () => {
    const id = paymentId.trim();
    if (!id) return;
    setBusy(true);
    try {
      await refundIndiaPayment(
        id,
        refundReason.trim() || undefined,
        targetUserId.trim() || undefined,
      );
      setPaymentId('');
      setRefundReason('');
      showToast({
        message: localizeKey(localize, 'com_ui_admin_billing_india_refund_done'),
        status: 'success',
      });
      await load();
    } catch (err) {
      showToast({
        message:
          err instanceof Error
            ? err.message
            : localizeKey(localize, 'com_ui_admin_console_action_error'),
        status: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  if (!isAdmin) {
    return <Navigate to="/c/new" replace />;
  }

  return (
    <AdminLayout
      title={localizeKey(localize, 'com_ui_admin_billing_tab_india')}
      description={localizeKey(localize, 'com_ui_enterprise_status_upi')}
      icon={RefreshCw}
      isLoading={isLoading}
      loadingLabel={localizeKey(localize, 'com_ui_admin_billing_tab_india')}
      error={resolveErrorDisplay(localize, unavailable, error)}
      onRetry={() => void load()}
      actions={
        <Button size="sm" variant="outline" onClick={() => void load()} disabled={isLoading}>
          <RefreshCw className="size-3.5" aria-hidden="true" />
          {localizeKey(localize, 'com_ui_admin_console_refresh')}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="max-w-xs">
          <Label htmlFor="admin-india-billing-target-user">
            {localizeKey(localize, 'com_ui_admin_billing_india_target_user')}
          </Label>
          <Input
            id="admin-india-billing-target-user"
            value={targetUserId}
            onChange={(event) => setTargetUserId(event.target.value)}
            onBlur={() => void load()}
            placeholder={localizeKey(
              localize,
              'com_ui_admin_billing_india_target_user_placeholder',
            )}
            className="h-9"
          />
        </div>
        <section className="flex flex-col gap-2 rounded-xl border border-border-light bg-surface-primary p-3">
          <h3 className="text-sm font-semibold text-text-primary">
            {localizeKey(localize, 'com_ui_admin_billing_india_plans')}
          </h3>
          {plans.length === 0 ? (
            <AdminEmptyState
              description={localizeKey(localize, 'com_ui_admin_billing_india_plans_empty')}
            />
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {plans.map((plan) => (
                <li
                  key={plan.id}
                  className="flex flex-col gap-1 rounded-lg border border-border-light bg-surface-secondary p-2 text-xs"
                >
                  <span className="text-sm font-medium text-text-primary">{planLabel(plan)}</span>
                  <span className="text-text-secondary">
                    {plan.priceInr != null ? `₹${plan.priceInr}` : '—'}
                    {plan.period ? ` · ${plan.period}` : ''}
                    {plan.credits != null ? ` · ${plan.credits} credits` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-44 flex-1">
              <Label htmlFor="admin-india-billing-plan">
                {localizeKey(localize, 'com_ui_admin_billing_india_enroll')}
              </Label>
              <select
                id="admin-india-billing-plan"
                value={selectedPlan}
                onChange={(event) => setSelectedPlan(event.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-border-light bg-surface-primary px-2 text-sm text-text-primary"
              >
                <option value="">—</option>
                {plans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {planLabel(plan)}
                  </option>
                ))}
              </select>
            </div>
            <Button
              type="button"
              size="sm"
              disabled={busy || !selectedPlan}
              onClick={() => void handleEnroll()}
            >
              {localizeKey(localize, 'com_ui_admin_billing_india_enroll')}
            </Button>
          </div>
        </section>

        <section className="flex flex-col gap-2 rounded-xl border border-border-light bg-surface-primary p-3">
          <h3 className="text-sm font-semibold text-text-primary">
            {localizeKey(localize, 'com_ui_admin_billing_india_subscriptions')}
          </h3>
          {subscriptions.length === 0 ? (
            <p className="text-xs text-text-secondary">
              {localizeKey(localize, 'com_ui_admin_billing_india_subscriptions_empty')}
            </p>
          ) : (
            <ul className="divide-y divide-border-light text-xs">
              {subscriptions.map((sub) => (
                <li key={sub.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-text-primary">
                      {sub.planName || sub.planId}{' '}
                      <span className="text-xs font-normal text-text-secondary">{sub.status}</span>
                    </p>
                    <p className="text-text-secondary">
                      {localizeKey(localize, 'com_ui_admin_billing_india_renewals')}:{' '}
                      {formatDate(sub.nextRenewalAt)}
                      {sub.renewalCount != null ? ` · #${sub.renewalCount}` : ''}
                    </p>
                  </div>
                  {sub.status !== 'cancelled' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void handleCancel(sub.id)}
                    >
                      {localizeKey(localize, 'com_ui_admin_billing_india_cancel')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void handleRunRenewals()}
            >
              {localizeKey(localize, 'com_ui_admin_billing_india_renewals')}
            </Button>
            {renewalResult != null && (
              <span role="status" className="text-xs text-text-secondary">
                {formatRenewalResult(localize, renewalResult)}
              </span>
            )}
          </div>
        </section>

        <section className="flex flex-col gap-2 rounded-xl border border-border-light bg-surface-primary p-3">
          <h3 className="text-sm font-semibold text-text-primary">
            {localizeKey(localize, 'com_ui_admin_billing_india_refunds')}
          </h3>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-40 flex-1">
              <Label htmlFor="admin-india-billing-payment-id">
                {localizeKey(localize, 'com_ui_admin_billing_india_refund_payment_id')}
              </Label>
              <Input
                id="admin-india-billing-payment-id"
                value={paymentId}
                onChange={(event) => setPaymentId(event.target.value)}
                className="h-9"
              />
            </div>
            <div className="min-w-40 flex-1">
              <Label htmlFor="admin-india-billing-refund-reason">
                {localizeKey(localize, 'com_ui_admin_billing_india_refund_reason')}
              </Label>
              <Input
                id="admin-india-billing-refund-reason"
                value={refundReason}
                onChange={(event) => setRefundReason(event.target.value)}
                className="h-9"
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || !paymentId.trim()}
              onClick={() => void handleRefund()}
            >
              {localizeKey(localize, 'com_ui_admin_billing_india_refund_submit')}
            </Button>
          </div>
        </section>

        <div className="grid gap-4 md:grid-cols-2">
          <section className="flex flex-col gap-2 rounded-xl border border-border-light bg-surface-primary p-3">
            <h3 className="text-sm font-semibold text-text-primary">
              {localizeKey(localize, 'com_ui_admin_billing_india_invoices')}
            </h3>
            {invoices.length === 0 ? (
              <p className="text-xs text-text-secondary">
                {localizeKey(localize, 'com_ui_admin_billing_india_invoices_empty')}
              </p>
            ) : (
              <ul className="divide-y divide-border-light text-xs">
                {invoices.map((invoice) => (
                  <li
                    key={invoice.invoiceNumber}
                    className="flex flex-wrap justify-between gap-2 py-1.5"
                  >
                    <span className="font-mono text-text-primary">{invoice.invoiceNumber}</span>
                    <span className="text-text-secondary">
                      {`${invoice.planName} · ₹${invoice.grandTotalInr ?? invoice.amountInr} · ${invoice.date}`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-2 rounded-xl border border-border-light bg-surface-primary p-3">
            <h3 className="text-sm font-semibold text-text-primary">
              {localizeKey(localize, 'com_ui_admin_billing_india_transactions')}
            </h3>
            {transactions.length === 0 ? (
              <p className="text-xs text-text-secondary">
                {localizeKey(localize, 'com_ui_admin_billing_india_transactions_empty')}
              </p>
            ) : (
              <ul className="divide-y divide-border-light text-xs">
                {transactions.map((txn, index) => (
                  <li
                    key={txn.id ?? txn._id ?? index}
                    className="flex flex-wrap justify-between gap-2 py-1.5"
                  >
                    <span className="font-mono text-text-primary">{txn.id ?? txn._id ?? '—'}</span>
                    <span className="text-text-secondary">
                      {txn.amountInr != null ? `₹${txn.amountInr}` : '—'}
                      {txn.status ? ` · ${txn.status}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        {isLoading && (
          <div role="status" className="flex justify-center py-4">
            <Spinner className="size-5" aria-hidden="true" />
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
