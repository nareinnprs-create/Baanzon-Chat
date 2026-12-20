import { useState } from 'react';
import { Alert, Button } from '@librechat/client';
import { QueryKeys, dataService } from 'librechat-data-provider';
import { AlertCircle, CheckCircle2, Receipt } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TranslationKeys } from '~/hooks';
import { useBillingSubscription } from '~/data-provider/Billing/queries';
import Skeleton from '~/components/ui/Skeleton';
import { useLocalize } from '~/hooks';

const PLAN_RANK: Record<string, number> = { free: 0, lite: 1, pro: 2, enterprise: 3 };

type BillingInvoice = Awaited<
  ReturnType<typeof dataService.getBillingInvoices>
>['invoices'][number];

const capitalize = (value: string) =>
  value.length === 0 ? value : `${value.charAt(0).toUpperCase()}${value.slice(1)}`;

function invoiceItemLabel(invoice: BillingInvoice): string {
  if (invoice.kind === 'pack') {
    return capitalize(invoice.pack ?? invoice.product ?? 'pack');
  }
  return capitalize(invoice.tier ?? invoice.product ?? 'plan');
}

/**
 * Plan management on the pricing page: cancel at period end (and resume),
 * switch down to a lower plan in place, and the caller's own receipts.
 */
export default function SubscriptionManage() {
  const localize = useLocalize();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<{ text: string; variant: 'success' | 'error' } | null>(
    null,
  );

  const subscription = useBillingSubscription();
  const invoices = useQuery({
    queryKey: ['billing-invoices'],
    queryFn: () => dataService.getBillingInvoices(),
    retry: false,
  });

  const refresh = () => {
    void queryClient.invalidateQueries([QueryKeys.billingSubscription]);
  };

  const cancel = useMutation({
    mutationFn: () => dataService.cancelBillingSubscription(),
    onSuccess: () => {
      setMessage({ text: localize('com_ui_billing_cancel_done'), variant: 'success' });
      refresh();
    },
    onError: () => setMessage({ text: localize('com_ui_billing_action_error'), variant: 'error' }),
  });
  const resume = useMutation({
    mutationFn: () => dataService.resumeBillingSubscription(),
    onSuccess: () => {
      setMessage({ text: localize('com_ui_billing_resume_done'), variant: 'success' });
      refresh();
    },
    onError: () => setMessage({ text: localize('com_ui_billing_action_error'), variant: 'error' }),
  });
  const changePlan = useMutation({
    mutationFn: (tier: string) => dataService.changeBillingPlan(tier),
    onSuccess: (result) => {
      if (result.requiresCheckout) {
        setMessage({ text: localize('com_ui_billing_upgrade_via_checkout'), variant: 'success' });
        return;
      }
      setMessage({ text: localize('com_ui_billing_plan_changed'), variant: 'success' });
      refresh();
    },
    onError: () => setMessage({ text: localize('com_ui_billing_action_error'), variant: 'error' }),
  });

  const sub = subscription.data;
  const paid = sub != null && sub.tier !== 'free';
  const lowerTiers = paid
    ? ['lite', 'pro'].filter((tier) => (PLAN_RANK[tier] ?? 0) < (PLAN_RANK[sub.tier] ?? 0))
    : [];

  if (subscription.isLoading) {
    return <Skeleton className="mt-6 h-24 w-full rounded-2xl" />;
  }

  const invoiceList = invoices.data?.invoices ?? [];

  let invoicesContent: React.ReactNode = null;
  if (invoices.isLoading) {
    invoicesContent = (
      <div className="rounded-2xl border border-border-light bg-surface-primary p-4">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="mt-3 h-4 w-full" />
        <Skeleton className="mt-2 h-4 w-5/6" />
      </div>
    );
  } else if (invoices.isError) {
    invoicesContent = (
      <Alert variant="error" className="text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            {localize('com_ui_billing_invoices_error' as TranslationKeys, {
              defaultValue: "We couldn't load your invoices.",
            })}
          </span>
          <Button type="button" variant="outline" size="sm" onClick={() => void invoices.refetch()}>
            {localize('com_ui_retry')}
          </Button>
        </div>
      </Alert>
    );
  } else if (invoiceList.length > 0) {
    invoicesContent = (
      <div className="rounded-2xl border border-border-light bg-surface-primary p-4">
        <div className="flex items-center gap-2">
          <Receipt className="size-4 text-text-secondary" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-text-primary">
            {localize('com_ui_billing_invoices')}
          </h3>
        </div>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[20rem] text-left text-sm">
            <thead className="text-xs text-text-secondary">
              <tr>
                <th scope="col" className="py-1.5 pr-3 font-normal">
                  {localize('com_ui_date')}
                </th>
                <th scope="col" className="py-1.5 pr-3 font-normal">
                  {localize('com_ui_billing_invoice_item')}
                </th>
                <th scope="col" className="py-1.5 text-right font-normal">
                  {localize('com_ui_billing_invoice_amount')}
                </th>
              </tr>
            </thead>
            <tbody>
              {invoiceList.map((invoice) => {
                const settled = invoice.status === 'paid';
                return (
                  <tr key={invoice.id} className="border-t border-border-light">
                    <td className="whitespace-nowrap py-2 pr-3 text-text-secondary">
                      {new Date(invoice.date).toLocaleDateString()}
                    </td>
                    <td className="py-2 pr-3 text-text-primary">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span>{invoiceItemLabel(invoice)}</span>
                        <span
                          className={
                            settled
                              ? 'rounded-full bg-status-success-subtle px-1.5 py-0.5 text-[11px] font-medium text-status-success'
                              : 'rounded-full bg-status-warning-subtle px-1.5 py-0.5 text-[11px] font-medium text-status-warning'
                          }
                        >
                          {invoice.status}
                        </span>
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-2 text-right tabular-nums text-text-primary">
                      {`${invoice.currency} ${new Intl.NumberFormat().format(invoice.amount)}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <section className="mt-6 space-y-3" aria-label={localize('com_ui_billing_manage')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-text-secondary">
          {localize('com_ui_billing_manage')}
        </h2>
        {sub != null && sub.tier != null && sub.tier !== '' && (
          <span className="rounded-full border border-border-light bg-surface-secondary px-2 py-0.5 text-xs font-medium text-text-primary">
            {capitalize(sub.tier)}
          </span>
        )}
      </div>

      {message != null && (
        <Alert
          variant={message.variant === 'error' ? 'error' : 'success'}
          role={message.variant === 'error' ? 'alert' : 'status'}
          icon={
            message.variant === 'error' ? (
              <AlertCircle className="size-4" />
            ) : (
              <CheckCircle2 className="size-4" />
            )
          }
          className="text-sm"
        >
          {message.text}
        </Alert>
      )}

      {paid && (
        <div className="space-y-3 rounded-2xl border border-border-light bg-surface-primary p-4 text-sm">
          {sub.cancelAtPeriodEnd ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-text-secondary">
                {sub.currentPeriodEnd
                  ? localize('com_ui_billing_cancels_on', {
                      0: new Date(sub.currentPeriodEnd).toLocaleDateString(),
                    })
                  : localize('com_ui_billing_cancels_period_end')}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => resume.mutate()}
                disabled={resume.isLoading}
                data-testid="resume-subscription"
              >
                {localize('com_ui_billing_resume')}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-text-secondary">{localize('com_ui_billing_cancel_hint')}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => cancel.mutate()}
                disabled={cancel.isLoading}
                data-testid="cancel-subscription"
              >
                {localize('com_ui_billing_cancel')}
              </Button>
            </div>
          )}

          {lowerTiers.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-border-light pt-3">
              <span className="text-text-secondary">{localize('com_ui_billing_switch_to')}</span>
              {lowerTiers.map((tier) => (
                <Button
                  key={tier}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => changePlan.mutate(tier)}
                  disabled={changePlan.isLoading}
                  data-testid={`switch-plan-${tier}`}
                >
                  {tier}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}

      {invoicesContent}
    </section>
  );
}
