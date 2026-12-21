import { useState } from 'react';
import { Download, FileArchive, Plus, RefreshCw } from 'lucide-react';
import { Button, Checkbox, Input, Label, useToastContext } from '@librechat/client';
import type { EnterpriseComplianceExport } from '~/data-provider/Enterprise';
import type { AdminColumn } from '../Admin';
import {
  downloadComplianceExport,
  useComplianceExportsQuery,
  useCreateComplianceExportMutation,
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

const ALL_SECTIONS = ['conversations', 'files', 'audit', 'settings'] as const;
type ExportSection = (typeof ALL_SECTIONS)[number];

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

export default function ComplianceExportPanel() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const { showToast } = useToastContext();
  const { data, isLoading, error, refetch } = useComplianceExportsQuery(isAdmin);
  const createExport = useCreateComplianceExportMutation();
  const [scope, setScope] = useState<'user' | 'workspace'>('user');
  const [targetId, setTargetId] = useState('');
  const [sections, setSections] = useState<ExportSection[]>([...ALL_SECTIONS]);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const exportsList = data?.exports ?? [];

  const toggleSection = (section: ExportSection) => {
    setSections((prev) =>
      prev.includes(section) ? prev.filter((item) => item !== section) : [...prev, section],
    );
  };

  const handleCreate = () => {
    const trimmed = targetId.trim();
    if (!trimmed || sections.length === 0) return;
    createExport.mutate(
      { scope, targetId: trimmed, include: sections },
      {
        onSuccess: () => {
          setTargetId('');
          showToast({
            message: localizeKey(localize, 'com_ui_enterprise_compliance_created'),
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
      },
    );
  };

  const handleDownload = async (item: EnterpriseComplianceExport) => {
    setDownloadingId(item.id);
    try {
      const blob = await downloadComplianceExport(item.id);
      saveBlob(blob, item.filename ?? `compliance-export-${item.id}.zip`);
    } catch (err) {
      showToast({
        message:
          err instanceof Error
            ? err.message
            : localizeKey(localize, 'com_ui_enterprise_compliance_download_failed'),
        status: 'error',
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const columns: AdminColumn<EnterpriseComplianceExport>[] = [
    {
      id: 'target',
      header: localizeKey(localize, 'com_ui_enterprise_target'),
      cell: (item) => (
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-medium text-text-primary">{item.targetId}</span>
          <span className="text-xs text-text-secondary">
            {localizeKey(
              localize,
              item.scope === 'workspace'
                ? 'com_ui_enterprise_retention_scope_workspace'
                : 'com_ui_enterprise_retention_scope_user',
            )}
          </span>
        </div>
      ),
    },
    {
      id: 'status',
      header: localizeKey(localize, 'com_ui_enterprise_status'),
      cell: (item) => (
        <div className="flex min-w-0 flex-col">
          <span className="text-xs text-text-primary">
            {localizeKey(localize, `com_ui_enterprise_compliance_status_${item.status}`)}
          </span>
          {item.error && <span className="truncate text-xs text-text-secondary">{item.error}</span>}
        </div>
      ),
    },
    {
      id: 'counts',
      header: localizeKey(localize, 'com_ui_enterprise_compliance_sections'),
      cell: (item) => (
        <span className="text-xs text-text-secondary">
          {item.counts
            ? Object.entries(item.counts)
                .map(([key, value]) => `${key}: ${value}`)
                .join(', ')
            : ''}
        </span>
      ),
      hideOnMobile: true,
    },
    {
      id: 'createdAt',
      header: localizeKey(localize, 'com_ui_enterprise_created'),
      cell: (item) => (
        <span className="whitespace-nowrap text-text-secondary">{formatDate(item.createdAt)}</span>
      ),
      hideOnMobile: true,
    },
    {
      id: 'expiresAt',
      header: localizeKey(localize, 'com_ui_enterprise_compliance_expires'),
      cell: (item) => (
        <span className="whitespace-nowrap text-text-secondary">{formatDate(item.expiresAt)}</span>
      ),
      hideOnMobile: true,
    },
    {
      id: 'actions',
      header: localizeKey(localize, 'com_ui_enterprise_actions'),
      cell: (item) => (
        <Button
          size="sm"
          variant="outline"
          disabled={item.status !== 'completed' || downloadingId === item.id}
          onClick={() => void handleDownload(item)}
        >
          <Download className="size-3.5" aria-hidden="true" />
          {localizeKey(localize, 'com_ui_enterprise_compliance_download')}
        </Button>
      ),
    },
  ];

  if (!isAdmin) {
    return null;
  }

  return (
    <AdminLayout
      title={localizeKey(localize, 'com_ui_enterprise_compliance_title')}
      description={localizeKey(localize, 'com_ui_enterprise_compliance_description')}
      icon={FileArchive}
      isLoading={isLoading}
      loadingLabel={localizeKey(localize, 'com_ui_enterprise_compliance_title')}
      error={error != null ? localizeKey(localize, 'com_ui_enterprise_error') : null}
      onRetry={typeof refetch === 'function' ? () => void refetch() : undefined}
      isEmpty={!isLoading && error == null && exportsList.length === 0}
      empty={
        <AdminEmptyState
          icon={FileArchive}
          description={localizeKey(localize, 'com_ui_enterprise_compliance_empty')}
        />
      }
      toolbar={
        <AdminToolbar
          ariaLabel={localizeKey(localize, 'com_ui_enterprise_compliance_title')}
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
                <Label htmlFor="enterprise-compliance-scope">
                  {localizeKey(localize, 'com_ui_enterprise_compliance_scope')}
                </Label>
                <select
                  id="enterprise-compliance-scope"
                  value={scope}
                  onChange={(event) => setScope(event.target.value as 'user' | 'workspace')}
                  className="h-9 rounded-lg border border-border-light bg-surface-primary px-2 text-sm text-text-primary"
                >
                  <option value="user">
                    {localizeKey(localize, 'com_ui_enterprise_retention_scope_user')}
                  </option>
                  <option value="workspace">
                    {localizeKey(localize, 'com_ui_enterprise_retention_scope_workspace')}
                  </option>
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-compliance-target">
                  {localizeKey(localize, 'com_ui_enterprise_target')}
                </Label>
                <Input
                  id="enterprise-compliance-target"
                  value={targetId}
                  onChange={(event) => setTargetId(event.target.value)}
                  className="h-9 w-64"
                />
              </div>
              <Button
                size="sm"
                onClick={handleCreate}
                disabled={
                  createExport.isPending || targetId.trim().length === 0 || sections.length === 0
                }
              >
                <Plus className="size-3.5" aria-hidden="true" />
                {localizeKey(localize, 'com_ui_enterprise_compliance_create')}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-text-secondary">
                {localizeKey(localize, 'com_ui_enterprise_compliance_sections')}
              </span>
              {ALL_SECTIONS.map((section) => (
                <div key={section} className="flex items-center gap-1.5 text-xs text-text-primary">
                  <Checkbox
                    aria-label={localizeKey(
                      localize,
                      `com_ui_enterprise_compliance_section_${section}`,
                    )}
                    checked={sections.includes(section)}
                    onCheckedChange={() => toggleSection(section)}
                  />
                  <span>
                    {localizeKey(localize, `com_ui_enterprise_compliance_section_${section}`)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </AdminToolbar>
      }
    >
      <AdminDataTable
        rows={exportsList}
        columns={columns}
        getRowId={(item) => item.id}
        ariaLabel={localizeKey(localize, 'com_ui_enterprise_compliance_title')}
        isLoading={isLoading}
        error={error != null ? localizeKey(localize, 'com_ui_enterprise_error') : null}
        onRetry={typeof refetch === 'function' ? () => void refetch() : undefined}
        empty={
          <AdminEmptyState
            icon={FileArchive}
            description={localizeKey(localize, 'com_ui_enterprise_compliance_empty')}
          />
        }
      />
    </AdminLayout>
  );
}
