import { useState } from 'react';
import { BarChart3, RefreshCw } from 'lucide-react';
import { Button, Input, Label } from '@librechat/client';
import type { AdminUsageFilters, AdminUsageRow } from '~/data-provider/Enterprise';
import type { AdminColumn } from '../Admin';
import {
  AdminDataTable,
  AdminEmptyState,
  AdminLayout,
  AdminToolbar,
  localizeKey,
  useIsAdmin,
} from '../Admin';
import { useAdminUsageQuery } from '~/data-provider/Enterprise';
import { useLocalize } from '~/hooks';

function formatDate(iso?: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

export default function UsageAnalyticsPanel() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const [filters, setFilters] = useState<AdminUsageFilters>({});
  const { data, isLoading, error, refetch } = useAdminUsageQuery(filters, isAdmin);
  const rows = data?.usage ?? [];
  const totalRecords = data?.totalRecords ?? 0;
  const scopeLabels: Record<string, string> = {
    user: localize('com_ui_user'),
    organization: localize('com_ui_enterprise_scope_organization'),
    workspace: localize('com_ui_enterprise_scope_workspace'),
  };

  const updateFilter = (key: keyof AdminUsageFilters, value: string) => {
    setFilters((prev) => ({ ...prev, [key]: value || undefined }));
  };

  const columns: AdminColumn<AdminUsageRow>[] = [
    {
      id: 'key',
      header: localizeKey(localize, 'com_ui_enterprise_usage_key'),
      cell: (row) => <span className="truncate font-medium text-text-primary">{row.key}</span>,
    },
    {
      id: 'scope',
      header: localizeKey(localize, 'com_ui_enterprise_usage_scope'),
      cell: (row) => (
        <span className="text-text-secondary">{scopeLabels[row.scope] ?? row.scope}</span>
      ),
    },
    {
      id: 'unit',
      header: localizeKey(localize, 'com_ui_enterprise_usage_unit'),
      cell: (row) => (
        <span className="text-text-secondary">
          {row.unit ?? localizeKey(localize, 'com_ui_enterprise_usage_no_unit')}
        </span>
      ),
      hideOnMobile: true,
    },
    {
      id: 'total',
      header: localizeKey(localize, 'com_ui_enterprise_usage_total'),
      cell: (row) => <span className="font-medium text-text-primary">{row.total}</span>,
    },
    {
      id: 'count',
      header: localizeKey(localize, 'com_ui_enterprise_usage_records'),
      cell: (row) => <span className="text-text-secondary">{row.count}</span>,
    },
    {
      id: 'lastRecordedAt',
      header: localizeKey(localize, 'com_ui_enterprise_usage_last_recorded'),
      cell: (row) => (
        <span className="whitespace-nowrap text-text-secondary">
          {formatDate(row.lastRecordedAt)}
        </span>
      ),
      hideOnMobile: true,
    },
  ];

  if (!isAdmin) {
    return null;
  }

  return (
    <AdminLayout
      title={localizeKey(localize, 'com_ui_enterprise_usage_title')}
      description={localizeKey(localize, 'com_ui_enterprise_usage_description')}
      icon={BarChart3}
      isLoading={isLoading}
      loadingLabel={localizeKey(localize, 'com_ui_enterprise_usage_title')}
      error={error != null ? localizeKey(localize, 'com_ui_enterprise_error') : null}
      onRetry={typeof refetch === 'function' ? () => void refetch() : undefined}
      isEmpty={!isLoading && error == null && rows.length === 0}
      empty={
        <AdminEmptyState
          icon={BarChart3}
          description={localizeKey(localize, 'com_ui_enterprise_usage_empty')}
        />
      }
      toolbar={
        <AdminToolbar
          ariaLabel={localizeKey(localize, 'com_ui_enterprise_usage_title')}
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
          <div className="flex w-full flex-col gap-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-usage-from">
                  {localizeKey(localize, 'com_ui_enterprise_usage_from')}
                </Label>
                <Input
                  id="enterprise-usage-from"
                  type="date"
                  value={filters.from ?? ''}
                  onChange={(event) => updateFilter('from', event.target.value)}
                  className="h-9 w-40"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-usage-to">
                  {localizeKey(localize, 'com_ui_enterprise_usage_to')}
                </Label>
                <Input
                  id="enterprise-usage-to"
                  type="date"
                  value={filters.to ?? ''}
                  onChange={(event) => updateFilter('to', event.target.value)}
                  className="h-9 w-40"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-usage-key">
                  {localizeKey(localize, 'com_ui_enterprise_usage_key')}
                </Label>
                <Input
                  id="enterprise-usage-key"
                  value={filters.key ?? ''}
                  onChange={(event) => updateFilter('key', event.target.value)}
                  className="h-9 w-48"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-usage-scope">
                  {localizeKey(localize, 'com_ui_enterprise_usage_scope')}
                </Label>
                <select
                  id="enterprise-usage-scope"
                  value={filters.scope ?? ''}
                  onChange={(event) => updateFilter('scope', event.target.value)}
                  className="h-9 rounded-lg border border-border-light bg-surface-primary px-2 text-sm text-text-primary"
                >
                  <option value="">
                    {localizeKey(localize, 'com_ui_enterprise_usage_all_scopes')}
                  </option>
                  <option value="user">{scopeLabels.user}</option>
                  <option value="organization">{scopeLabels.organization}</option>
                  <option value="workspace">{scopeLabels.workspace}</option>
                </select>
              </div>
            </div>
            <span className="text-xs text-text-secondary">
              {localizeKey(localize, 'com_ui_enterprise_usage_total_records')}: {totalRecords}
            </span>
          </div>
        </AdminToolbar>
      }
    >
      <AdminDataTable
        rows={rows}
        columns={columns}
        getRowId={(row) => `${row.scope}:${row.key}:${row.unit ?? ''}`}
        ariaLabel={localizeKey(localize, 'com_ui_enterprise_usage_title')}
        isLoading={isLoading}
        error={error != null ? localizeKey(localize, 'com_ui_enterprise_error') : null}
        onRetry={typeof refetch === 'function' ? () => void refetch() : undefined}
        empty={
          <AdminEmptyState
            icon={BarChart3}
            description={localizeKey(localize, 'com_ui_enterprise_usage_empty')}
          />
        }
      />
    </AdminLayout>
  );
}
