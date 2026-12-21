import { useState } from 'react';
import { Globe, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { Button, ConfirmDialog, Input, Label, useToastContext } from '@librechat/client';
import type { EnterpriseDomain } from '~/data-provider/Enterprise';
import type { AdminColumn } from '../Admin';
import {
  useAddDomainMutation,
  useDomainsQuery,
  useRemoveDomainMutation,
  useVerifyDomainMutation,
} from '~/data-provider/Enterprise';
import {
  AdminDataTable,
  AdminEmptyState,
  AdminLayout,
  AdminToolbar,
  localizeKey,
  useIsAdmin,
} from '../Admin';
import { useLocalize } from '~/hooks';

function formatDate(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

export default function DomainVerificationPanel() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const { showToast } = useToastContext();
  const { data, isLoading, error, refetch } = useDomainsQuery(isAdmin);
  const addDomain = useAddDomainMutation();
  const verifyDomain = useVerifyDomainMutation();
  const removeDomain = useRemoveDomainMutation();
  const [domain, setDomain] = useState('');
  const [removeTarget, setRemoveTarget] = useState<EnterpriseDomain | null>(null);

  const domains = data?.domains ?? [];

  const handleAdd = () => {
    const trimmed = domain.trim();
    if (!trimmed) return;
    addDomain.mutate(trimmed, {
      onSuccess: () => {
        setDomain('');
        showToast({
          message: localizeKey(localize, 'com_ui_enterprise_domains_added'),
          status: 'success',
        });
      },
      onError: (err) => {
        showToast({
          message:
            err instanceof Error ? err.message : localizeKey(localize, 'com_ui_enterprise_error'),
          status: 'error',
        });
      },
    });
  };

  const handleVerify = (id: string) => {
    verifyDomain.mutate(id, {
      onSuccess: (result) => {
        showToast({
          message: localizeKey(
            localize,
            result.verified
              ? 'com_ui_enterprise_domains_verified_toast'
              : 'com_ui_enterprise_domains_verify_failed',
          ),
          status: result.verified ? 'success' : 'error',
        });
      },
      onError: (err) => {
        showToast({
          message:
            err instanceof Error ? err.message : localizeKey(localize, 'com_ui_enterprise_error'),
          status: 'error',
        });
      },
    });
  };

  const handleRemove = () => {
    if (!removeTarget) return;
    removeDomain.mutate(removeTarget.id, {
      onSuccess: () => {
        setRemoveTarget(null);
        showToast({
          message: localizeKey(localize, 'com_ui_enterprise_domains_removed'),
          status: 'success',
        });
      },
      onError: (err) => {
        setRemoveTarget(null);
        showToast({
          message:
            err instanceof Error ? err.message : localizeKey(localize, 'com_ui_enterprise_error'),
          status: 'error',
        });
      },
    });
  };

  const columns: AdminColumn<EnterpriseDomain>[] = [
    {
      id: 'domain',
      header: localizeKey(localize, 'com_ui_enterprise_domains_domain'),
      cell: (row) => (
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-medium text-text-primary">{row.domain}</span>
          <span className="text-xs text-text-secondary">
            {localizeKey(
              localize,
              row.status === 'verified'
                ? 'com_ui_enterprise_domains_verified'
                : 'com_ui_enterprise_domains_pending',
            )}
          </span>
        </div>
      ),
    },
    {
      id: 'dns',
      header: localizeKey(localize, 'com_ui_enterprise_domains_dns_record'),
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          <code className="break-all text-xs text-text-primary">{row.dns.recordName}</code>
          <code className="break-all text-xs text-text-secondary">{row.dns.value}</code>
        </div>
      ),
      hideOnMobile: true,
    },
    {
      id: 'lastCheckedAt',
      header: localizeKey(localize, 'com_ui_enterprise_domains_last_checked'),
      cell: (row) => <span className="text-text-secondary">{formatDate(row.lastCheckedAt)}</span>,
      hideOnMobile: true,
    },
    {
      id: 'actions',
      header: localizeKey(localize, 'com_ui_enterprise_actions'),
      cell: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            disabled={verifyDomain.isPending}
            onClick={() => handleVerify(row.id)}
          >
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            {localizeKey(localize, 'com_ui_enterprise_domains_verify')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setRemoveTarget(row)}>
            <Trash2 className="size-3.5" aria-hidden="true" />
            {localizeKey(localize, 'com_ui_enterprise_domains_remove')}
          </Button>
        </div>
      ),
    },
  ];

  if (!isAdmin) {
    return null;
  }

  return (
    <AdminLayout
      title={localizeKey(localize, 'com_ui_enterprise_domains_title')}
      description={localizeKey(localize, 'com_ui_enterprise_domains_description')}
      icon={Globe}
      isLoading={isLoading}
      loadingLabel={localizeKey(localize, 'com_ui_enterprise_domains_title')}
      error={error != null ? localizeKey(localize, 'com_ui_enterprise_error') : null}
      onRetry={typeof refetch === 'function' ? () => void refetch() : undefined}
      isEmpty={!isLoading && error == null && domains.length === 0}
      empty={
        <AdminEmptyState
          icon={Globe}
          description={localizeKey(localize, 'com_ui_enterprise_domains_empty')}
        />
      }
      toolbar={
        <AdminToolbar
          ariaLabel={localizeKey(localize, 'com_ui_enterprise_domains_title')}
          actions={
            <Button
              size="sm"
              variant="outline"
              onClick={() => void refetch?.()}
              disabled={isLoading}
            >
              <RefreshCw className="size-3.5" aria-hidden="true" />
              {localizeKey(localize, 'com_ui_enterprise_refresh')}
            </Button>
          }
        >
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="enterprise-domain-input">
                {localizeKey(localize, 'com_ui_enterprise_domains_domain')}
              </Label>
              <Input
                id="enterprise-domain-input"
                value={domain}
                onChange={(event) => setDomain(event.target.value)}
                className="h-9 w-64"
              />
            </div>
            <Button
              size="sm"
              onClick={handleAdd}
              disabled={addDomain.isPending || domain.trim().length === 0}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              {localizeKey(localize, 'com_ui_enterprise_domains_add')}
            </Button>
          </div>
        </AdminToolbar>
      }
    >
      <AdminDataTable
        rows={domains}
        columns={columns}
        getRowId={(row) => row.id}
        ariaLabel={localizeKey(localize, 'com_ui_enterprise_domains_title')}
        isLoading={isLoading}
        error={error != null ? localizeKey(localize, 'com_ui_enterprise_error') : null}
        onRetry={typeof refetch === 'function' ? () => void refetch() : undefined}
        empty={
          <AdminEmptyState
            icon={Globe}
            description={localizeKey(localize, 'com_ui_enterprise_domains_empty')}
          />
        }
      />
      <ConfirmDialog
        open={removeTarget != null}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
        title={removeTarget?.domain ?? ''}
        description={localizeKey(localize, 'com_ui_enterprise_domains_remove_confirm')}
        confirmLabel={localizeKey(localize, 'com_ui_enterprise_domains_remove')}
        destructive
        loading={removeDomain.isPending}
        onConfirm={handleRemove}
      />
    </AdminLayout>
  );
}
