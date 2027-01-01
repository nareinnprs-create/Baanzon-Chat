import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { CreditCard, RefreshCw } from 'lucide-react';
import { Button, ConfirmDialog, useToastContext } from '@librechat/client';
import type { TAdminDodoPayment } from 'librechat-data-provider';
import type { AdminColumn } from './AdminDataTable';
import {
  useAdminDodoPaymentsQuery,
  useApplyAdminPaymentMutation,
} from '~/data-provider/Admin/BillingPayments';
import {
  AdminDataTable,
  AdminEmptyState,
  AdminLayout,
  AdminToolbar,
  localizeKey,
  useIsAdmin,
} from './index';
import IndiaBillingPanel from './IndiaBillingPanel';
import { useLocalize } from '~/hooks';

/**
 * Admin view of recent Dodo payments (`GET /api/billing/admin/recent-dodo`)
 * with a webhook-replay action (`POST /api/billing/admin/apply-payment`):
 * when a Dodo webhook delivery failed, the matching succeeded payment can be
 * applied by hand instead of waiting for Dodo's retries.
 */

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

function PaymentActions({ payment }: { payment: TAdminDodoPayment }) {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const apply = useApplyAdminPaymentMutation();

  const handleApply = () => {
    apply.mutate(
      { paymentId: payment.paymentId },
      {
        onSuccess: (data) => {
          setConfirmOpen(false);
          showToast({
            message: String(localize('com_ui_billing_applied', { '0': data.applied })),
            status: 'success',
          });
        },
        onError: (error) => {
          showToast({
            message: error instanceof Error ? error.message : String(error),
            status: 'error',
          });
        },
      },
    );
  };

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        disabled={apply.isPending || payment.status !== 'succeeded'}
        onClick={() => setConfirmOpen(true)}
      >
        {localize('com_ui_billing_apply')}
      </Button>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={payment.paymentId}
        description={localize('com_ui_billing_apply_confirm')}
        confirmLabel={localize('com_ui_billing_apply')}
        loading={apply.isPending}
        onConfirm={handleApply}
      />
    </>
  );
}

export default function BillingPaymentsManagement() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const [tab, setTab] = useState<'dodo' | 'india'>('dodo');
  const { data, isLoading, error, refetch } = useAdminDodoPaymentsQuery(isAdmin);
  const items = data?.items ?? [];

  const columns: AdminColumn<TAdminDodoPayment>[] = [
    {
      id: 'payment',
      header: localize('com_ui_billing_payments'),
      cell: (payment) => {
        const badge = payment.metadata?.tier ?? payment.metadata?.pack;
        return (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="truncate font-medium text-text-primary">{payment.paymentId}</span>
            {badge && (
              <span className="rounded-md border border-border-light px-1.5 py-0.5 text-xs text-text-secondary">
                {badge}
              </span>
            )}
          </div>
        );
      },
    },
    {
      id: 'customer',
      header: localize('com_auth_email'),
      cell: (payment) => (
        <span className="truncate text-text-secondary">{payment.email ?? ''}</span>
      ),
    },
    {
      id: 'amount',
      header: localize('com_ui_billing_invoice_amount'),
      cell: (payment) => (
        <span className="text-text-primary">
          {`₹${new Intl.NumberFormat().format(payment.amount / 100)}`}
        </span>
      ),
    },
    {
      id: 'status',
      header: localize('com_ui_feedback_status_label'),
      cell: (payment) => (
        <span className="rounded-md border border-border-light px-1.5 py-0.5 text-xs text-text-secondary">
          {payment.status}
        </span>
      ),
    },
    {
      id: 'createdAt',
      header: localize('com_ui_created'),
      cell: (payment) => (
        <span className="text-text-secondary">{formatDate(payment.createdAt)}</span>
      ),
    },
    {
      id: 'actions',
      header: localizeKey(localize, 'com_ui_actions'),
      cell: (payment) => <PaymentActions payment={payment} />,
    },
  ];

  if (!isAdmin) {
    return <Navigate to="/c/new" replace />;
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        role="tablist"
        className="flex flex-wrap gap-1.5"
        aria-label={localize('com_ui_billing_payments')}
      >
        {(
          [
            ['dodo', 'com_ui_admin_billing_tab_dodo'],
            ['india', 'com_ui_admin_billing_tab_india'],
          ] as const
        ).map(([id, key]) => (
          <Button
            key={id}
            type="button"
            role="tab"
            size="sm"
            variant={tab === id ? 'default' : 'outline'}
            aria-selected={tab === id}
            onClick={() => setTab(id)}
          >
            {localizeKey(localize, key)}
          </Button>
        ))}
      </div>
      {tab === 'india' ? (
        <IndiaBillingPanel />
      ) : (
        <AdminLayout
          title={localize('com_ui_billing_payments')}
          description={localize('com_ui_billing_recent')}
          icon={CreditCard}
          isLoading={isLoading}
          loadingLabel={localize('com_ui_billing_payments')}
          error={error != null ? localize('com_ui_error_connection') : null}
          onRetry={typeof refetch === 'function' ? () => void refetch() : undefined}
          isEmpty={!isLoading && error == null && items.length === 0}
          empty={
            <AdminEmptyState icon={CreditCard} description={localize('com_ui_billing_empty')} />
          }
          toolbar={
            <AdminToolbar
              ariaLabel={localize('com_ui_billing_payments')}
              actions={
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void refetch?.()}
                  disabled={isLoading}
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  {localize('com_ui_refresh')}
                </Button>
              }
            />
          }
        >
          <AdminDataTable
            rows={items}
            columns={columns}
            getRowId={(payment) => payment.paymentId}
            ariaLabel={localize('com_ui_billing_payments')}
          />
        </AdminLayout>
      )}
    </div>
  );
}
