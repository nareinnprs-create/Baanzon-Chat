import { useState } from 'react';
import { useAtom } from 'jotai';
import { Download, RefreshCw, ScrollText } from 'lucide-react';
import { Button, Input, Label, useToastContext } from '@librechat/client';
import type { EnterpriseAuditEntry, EnterpriseAuditFilters } from '~/data-provider/Enterprise';
import type { AdminColumn } from '../Admin';
import {
  downloadEnterpriseAuditExport,
  useEnterpriseAuditQuery,
  useEnterpriseAuditRetentionQuery,
} from '~/data-provider/Enterprise';
import {
  AdminDataTable,
  AdminEmptyState,
  AdminLayout,
  AdminToolbar,
  localizeKey,
  useIsAdmin,
} from '../Admin';
import { auditFiltersAtom, defaultAuditFilters } from './store';
import { useLocalize } from '~/hooks';

function formatDate(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

function saveBlob(blob: Blob, filename: string) {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return;
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export default function AuditLogPanel() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const { showToast } = useToastContext();
  const [filters, setFilters] = useAtom(auditFiltersAtom);
  const [exporting, setExporting] = useState<'csv' | 'json' | null>(null);
  const { data, isLoading, error, refetch } = useEnterpriseAuditQuery(filters, isAdmin);
  const { data: retentionData } = useEnterpriseAuditRetentionQuery(isAdmin);
  const entries = data?.entries ?? [];
  const retention = retentionData?.retention;

  const updateFilter = (key: keyof EnterpriseAuditFilters, value: string) => {
    setFilters((prev) => ({
      ...prev,
      [key]: value,
      offset: key === 'offset' ? Number(value) || 0 : 0,
    }));
  };

  const handleExport = async (format: 'csv' | 'json') => {
    setExporting(format);
    try {
      const blob = await downloadEnterpriseAuditExport(format, filters);
      const stamp = new Date().toISOString().slice(0, 10);
      saveBlob(blob, `audit-log-${stamp}.${format}`);
      showToast({
        message: localizeKey(localize, 'com_ui_enterprise_audit_export_ready'),
        status: 'success',
      });
    } catch (err) {
      showToast({
        message:
          err instanceof Error
            ? err.message
            : localizeKey(localize, 'com_ui_enterprise_audit_export_failed'),
        status: 'error',
      });
    } finally {
      setExporting(null);
    }
  };

  const columns: AdminColumn<EnterpriseAuditEntry>[] = [
    {
      id: 'timestamp',
      header: localizeKey(localize, 'com_ui_enterprise_audit_column_time'),
      cell: (entry) => (
        <span className="whitespace-nowrap text-text-secondary">{formatDate(entry.timestamp)}</span>
      ),
    },
    {
      id: 'action',
      header: localizeKey(localize, 'com_ui_enterprise_audit_column_action'),
      cell: (entry) => (
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-medium text-text-primary">{entry.action}</span>
          <span className="text-xs text-text-secondary">{entry.category}</span>
        </div>
      ),
    },
    {
      id: 'actor',
      header: localizeKey(localize, 'com_ui_enterprise_audit_column_actor'),
      cell: (entry) => (
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-text-primary">{entry.actor.name}</span>
          <span className="text-xs text-text-secondary">{entry.actor.type}</span>
        </div>
      ),
    },
    {
      id: 'target',
      header: localizeKey(localize, 'com_ui_enterprise_audit_column_target'),
      cell: (entry) => (
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-text-primary">
            {entry.target.name ?? entry.target.id ?? entry.target.type}
          </span>
          <span className="text-xs text-text-secondary">{entry.target.type}</span>
        </div>
      ),
      hideOnMobile: true,
    },
    {
      id: 'outcome',
      header: localizeKey(localize, 'com_ui_enterprise_audit_column_outcome'),
      cell: (entry) => (
        <span className="rounded-md border border-border-light px-1.5 py-0.5 text-xs text-text-secondary">
          {`${entry.outcome} · ${entry.severity}`}
        </span>
      ),
    },
  ];

  if (!isAdmin) {
    return null;
  }

  return (
    <AdminLayout
      title={localizeKey(localize, 'com_ui_enterprise_audit_title')}
      description={localizeKey(localize, 'com_ui_enterprise_audit_description')}
      icon={ScrollText}
      isLoading={isLoading}
      loadingLabel={localizeKey(localize, 'com_ui_enterprise_audit_title')}
      error={error != null ? localizeKey(localize, 'com_ui_enterprise_error') : null}
      onRetry={typeof refetch === 'function' ? () => void refetch() : undefined}
      isEmpty={!isLoading && error == null && entries.length === 0}
      empty={
        <AdminEmptyState
          icon={ScrollText}
          description={localizeKey(localize, 'com_ui_enterprise_audit_empty')}
        />
      }
      toolbar={
        <div className="flex flex-col gap-3">
          <AdminToolbar
            ariaLabel={localizeKey(localize, 'com_ui_enterprise_audit_title')}
            actions={
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void handleExport('csv')}
                  disabled={exporting != null}
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  {localizeKey(localize, 'com_ui_enterprise_audit_export_csv')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void handleExport('json')}
                  disabled={exporting != null}
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  {localizeKey(localize, 'com_ui_enterprise_audit_export_json')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void refetch?.()}
                  disabled={isLoading}
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  {localizeKey(localize, 'com_ui_enterprise_refresh')}
                </Button>
              </>
            }
          >
            <div className="grid w-full grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-audit-actor">
                  {localizeKey(localize, 'com_ui_enterprise_audit_filter_actor')}
                </Label>
                <Input
                  id="enterprise-audit-actor"
                  value={filters.actor ?? ''}
                  onChange={(event) => updateFilter('actor', event.target.value)}
                  className="h-9"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-audit-action">
                  {localizeKey(localize, 'com_ui_enterprise_audit_filter_action')}
                </Label>
                <Input
                  id="enterprise-audit-action"
                  value={filters.action ?? ''}
                  onChange={(event) => updateFilter('action', event.target.value)}
                  className="h-9"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-audit-resource-type">
                  {localizeKey(localize, 'com_ui_enterprise_audit_filter_resource_type')}
                </Label>
                <Input
                  id="enterprise-audit-resource-type"
                  value={filters.resourceType ?? ''}
                  onChange={(event) => updateFilter('resourceType', event.target.value)}
                  className="h-9"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-audit-resource">
                  {localizeKey(localize, 'com_ui_enterprise_audit_filter_resource')}
                </Label>
                <Input
                  id="enterprise-audit-resource"
                  value={filters.resource ?? ''}
                  onChange={(event) => updateFilter('resource', event.target.value)}
                  className="h-9"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-audit-from">
                  {localizeKey(localize, 'com_ui_enterprise_audit_filter_from')}
                </Label>
                <Input
                  id="enterprise-audit-from"
                  type="date"
                  value={filters.from ?? ''}
                  onChange={(event) => updateFilter('from', event.target.value)}
                  className="h-9"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-audit-to">
                  {localizeKey(localize, 'com_ui_enterprise_audit_filter_to')}
                </Label>
                <Input
                  id="enterprise-audit-to"
                  type="date"
                  value={filters.to ?? ''}
                  onChange={(event) => updateFilter('to', event.target.value)}
                  className="h-9"
                />
              </div>
              <div className="flex items-end gap-2 sm:col-span-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setFilters({ ...defaultAuditFilters })}
                >
                  {localizeKey(localize, 'com_ui_enterprise_audit_clear')}
                </Button>
              </div>
            </div>
          </AdminToolbar>
          {retention != null && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border-light bg-surface-secondary px-3 py-2 text-xs text-text-secondary">
              <span className="text-text-primary">
                {localizeKey(localize, 'com_ui_enterprise_audit_retention')}
              </span>
              <span>{`${retention.totalEntries}`}</span>
              {retention.defaultAuditDays != null && (
                <span>{`${retention.defaultAuditDays}d`}</span>
              )}
              {retention.oldestEntryAt != null && (
                <span>{formatDate(retention.oldestEntryAt)}</span>
              )}
            </div>
          )}
        </div>
      }
    >
      <AdminDataTable
        rows={entries}
        columns={columns}
        getRowId={(entry) => entry.id}
        ariaLabel={localizeKey(localize, 'com_ui_enterprise_audit_title')}
        isLoading={isLoading}
        error={error != null ? localizeKey(localize, 'com_ui_enterprise_error') : null}
        onRetry={typeof refetch === 'function' ? () => void refetch() : undefined}
        empty={
          <AdminEmptyState
            icon={ScrollText}
            description={localizeKey(localize, 'com_ui_enterprise_audit_empty')}
          />
        }
        pagination={{
          offset: filters.offset ?? 0,
          limit: filters.limit ?? 25,
          total: data?.total ?? 0,
          onOffsetChange: (offset) => setFilters((prev) => ({ ...prev, offset })),
        }}
      />
    </AdminLayout>
  );
}
