import { Button } from '@librechat/client';
import { Activity, RefreshCw } from 'lucide-react';
import type { AdminStatusResponse } from '~/data-provider/Enterprise';
import type { TranslationKeys } from '~/hooks';
import type { AdminColumn } from '../Admin';
import {
  AdminDataTable,
  AdminEmptyState,
  AdminLayout,
  AdminToolbar,
  localizeKey,
  useIsAdmin,
} from '../Admin';
import { useAdminStatusQuery } from '~/data-provider/Enterprise';
import { useLocalize } from '~/hooks';

interface StatusRow {
  id: string;
  label: string;
  value: string;
}

function formatUptime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '-';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return `${hours}h ${minutes}m`;
}

function buildRows(
  data: AdminStatusResponse,
  localize: (key: TranslationKeys) => string,
): StatusRow[] {
  const t = (key: string) => localizeKey(localize, key);
  const yesNo = (value: boolean) =>
    value ? t('com_ui_enterprise_status_configured') : t('com_ui_enterprise_status_not_configured');
  const config = data.config;
  return [
    { id: 'status', label: t('com_ui_enterprise_status_overall'), value: data.status },
    {
      id: 'database',
      label: t('com_ui_enterprise_status_database'),
      value: data.dependencies.database,
    },
    {
      id: 'environment',
      label: t('com_ui_enterprise_status_environment'),
      value: data.environment,
    },
    { id: 'version', label: t('com_ui_enterprise_status_version'), value: data.version ?? '-' },
    {
      id: 'uptime',
      label: t('com_ui_enterprise_status_uptime'),
      value: formatUptime(data.uptimeSeconds),
    },
    {
      id: 'upi',
      label: t('com_ui_enterprise_status_upi'),
      value: yesNo(config.upiConfigured),
    },
    {
      id: 'enforcement',
      label: t('com_ui_enterprise_status_india_enforcement'),
      value: yesNo(config.indiaEnforcementEnabled),
    },
    {
      id: 'scim',
      label: t('com_ui_enterprise_status_scim'),
      value: yesNo(config.enterpriseScimEnabled),
    },
    {
      id: 'retention',
      label: t('com_ui_enterprise_status_retention'),
      value: yesNo(config.enterpriseRetentionConfigured),
    },
    {
      id: 'langfuse',
      label: t('com_ui_enterprise_status_langfuse'),
      value: yesNo(config.langfuseConfigured),
    },
    {
      id: 'search',
      label: t('com_ui_enterprise_status_search'),
      value: yesNo(config.searchConfigured),
    },
    ...(config.registrationEnabled != null
      ? [
          {
            id: 'registration',
            label: t('com_ui_enterprise_status_registration'),
            value: yesNo(config.registrationEnabled),
          },
        ]
      : []),
    ...(config.emailLoginEnabled != null
      ? [
          {
            id: 'emailLogin',
            label: t('com_ui_enterprise_status_email_login'),
            value: yesNo(config.emailLoginEnabled),
          },
        ]
      : []),
  ];
}

export default function SystemStatusPanel() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const { data, isLoading, error, refetch } = useAdminStatusQuery(isAdmin);
  const rows = data ? buildRows(data, localize) : [];

  const columns: AdminColumn<StatusRow>[] = [
    {
      id: 'label',
      header: localizeKey(localize, 'com_ui_enterprise_status_check'),
      cell: (row) => <span className="text-text-secondary">{row.label}</span>,
    },
    {
      id: 'value',
      header: localizeKey(localize, 'com_ui_enterprise_status'),
      cell: (row) => <span className="font-medium text-text-primary">{row.value}</span>,
    },
  ];

  if (!isAdmin) {
    return null;
  }

  return (
    <AdminLayout
      title={localizeKey(localize, 'com_ui_enterprise_status_title')}
      description={localizeKey(localize, 'com_ui_enterprise_status_description')}
      icon={Activity}
      isLoading={isLoading}
      loadingLabel={localizeKey(localize, 'com_ui_enterprise_status_title')}
      error={error != null ? localizeKey(localize, 'com_ui_enterprise_error') : null}
      onRetry={typeof refetch === 'function' ? () => void refetch() : undefined}
      isEmpty={!isLoading && error == null && rows.length === 0}
      empty={
        <AdminEmptyState
          icon={Activity}
          description={localizeKey(localize, 'com_ui_enterprise_status_empty')}
        />
      }
      toolbar={
        <AdminToolbar
          ariaLabel={localizeKey(localize, 'com_ui_enterprise_status_title')}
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
        />
      }
    >
      <AdminDataTable
        rows={rows}
        columns={columns}
        getRowId={(row) => row.id}
        ariaLabel={localizeKey(localize, 'com_ui_enterprise_status_title')}
        isLoading={isLoading}
        error={error != null ? localizeKey(localize, 'com_ui_enterprise_error') : null}
        onRetry={typeof refetch === 'function' ? () => void refetch() : undefined}
        empty={
          <AdminEmptyState
            icon={Activity}
            description={localizeKey(localize, 'com_ui_enterprise_status_empty')}
          />
        }
      />
    </AdminLayout>
  );
}
