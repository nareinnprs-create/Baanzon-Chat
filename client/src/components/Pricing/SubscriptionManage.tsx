import { useState } from 'react';
import { Button } from '@librechat/client';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { QueryKeys, dataService } from 'librechat-data-provider';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useBillingSubscription } from '~/data-provider/Billing/queries';
import Skeleton from '~/components/ui/Skeleton';
import { useLocalize } from '~/hooks';

const PLAN_RANK: Record<string, number> = { free: 0, lite: 1, pro: 2, enterprise: 3 };

/**
 * Plan management on the pricing page: cancel at period end (and resume),
 * switch down to a lower plan in place, and the caller's own receipts.
 */
export default function SubscriptionManage() {
  const localize = useLocalize();
  const queryClient = useQueryClient();
  const [message, setMessage] = useState('');

  const subscription = useBillingSubscription();
  const invoices = useQuery({
    queryKey: ['billing-invoices'],
    queryFn: () => dataService.getBillingInvoices(),
  });

  const refresh = () => {
    void queryClient.invalidateQueries([QueryKeys.billingSubscription]);
  };

  const cancel = useMutation({
    mutationFn: () => dataService.cancelBillingSubscription(),
    onSuccess: () => {
      setMessage(localize('com_ui_billing_cancel_done'));
      refresh();
    },
    onError: () => setMessage(localize('com_ui_billing_action_error')),
  });
  const resume = useMutation({
    mutationFn: () => dataService.resumeBillingSubscription(),
    onSuccess: () => {
      setMessage(localize('com_ui_billing_resume_done'));
      refresh();
    },
    onError: () => setMessage(localize('com_ui_billing_action_error')),
  });
  const changePlan = useMutation({
    mutationFn: (tier: string) => dataService.changeBillingPlan(tier),
    onSuccess: (result) => {
      if (result.requiresCheckout) {
        setMessage(localize('com_ui_billing_upgrade_via_checkout'));
        return;
      }
      setMessage(localize('com_ui_billing_plan_changed'));
      refresh();
    },
    onError: () => setMessage(localize('com_ui_billing_action_error')),
  });

  const sub = subscription.data;
  const paid = sub != null && sub.tier !== 'free';
  const lowerTiers = paid
    ? ['lite', 'pro'].filter((tier) => (PLAN_RANK[tier] ?? 0) < (PLAN_RANK[sub.tier] ?? 0))
    : [];

  if (subscription.isLoading) {
    return <Skeleton className="mt-6 h-24 w-full rounded-xl" />;
  }

  return (
    <section className="mt-6 space-y-3" aria-label={localize('com_ui_billing_manage')}>
      <h2 className="text-sm font-medium text-text-secondary">
        {localize('com_ui_billing_manage')}
      </h2>

      {message !== '' && (
        <p className="flex items-center gap-2 rounded-md border border-border-light bg-surface-secondary p-3 text-sm text-text-secondary">
          <CheckCircle2 className="icon-md" aria-hidden="true" />
          {message}
        </p>
      )}

      {paid && (
        <div className="rounded-xl border border-border-light bg-surface-primary p-4 text-sm">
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
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border-light pt-3">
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

      {invoices.data != null && invoices.data.invoices.length > 0 && (
        <div className="rounded-xl border border-border-light bg-surface-primary p-4">
          <h3 className="text-sm font-medium text-text-primary">
            {localize('com_ui_billing_invoices')}
          </h3>
          <table className="mt-2 w-full text-left text-sm">
            <thead className="text-xs text-text-secondary">
              <tr>
                <th className="py-1 font-normal">{localize('com_ui_date')}</th>
                <th className="py-1 font-normal">{localize('com_ui_billing_invoice_item')}</th>
                <th className="py-1 text-right font-normal">
                  {localize('com_ui_billing_invoice_amount')}
                </th>
              </tr>
            </thead>
            <tbody>
              {invoices.data.invoices.map((invoice) => (
                <tr key={invoice.id} className="border-t border-border-light">
                  <td className="py-1.5 text-text-secondary">
                    {new Date(invoice.date).toLocaleDateString()}
                  </td>
                  <td className="py-1.5 text-text-primary">
                    {invoice.kind === 'pack'
                      ? (invoice.pack ?? invoice.product ?? 'Pack')
                      : (invoice.tier ?? invoice.product ?? 'Plan')}
                    {invoice.status !== 'paid' && (
                      <AlertCircle
                        className="ml-1 inline size-3.5 text-text-secondary"
                        aria-hidden="true"
                      />
                    )}
                  </td>
                  <td className="py-1.5 text-right tabular-nums text-text-primary">
                    {invoice.currency} {invoice.amount}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
