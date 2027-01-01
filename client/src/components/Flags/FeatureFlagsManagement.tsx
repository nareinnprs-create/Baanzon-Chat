import { useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Flag, RefreshCw } from 'lucide-react';
import { Button, useToastContext } from '@librechat/client';
import { FEATURE_FLAG_DEFAULTS, FEATURE_FLAG_KEYS } from 'librechat-data-provider';
import type { TFeatureFlagKey } from 'librechat-data-provider';
import type { AdminColumn } from '~/components/Admin';
import type { TranslationKeys } from '~/hooks';
import {
  AdminDataTable,
  AdminEmptyState,
  AdminLayout,
  AdminToolbar,
  useIsAdmin,
} from '~/components/Admin';
import { useFeatureFlags, useSetFeatureFlagMutation } from '~/data-provider';
import { useOrganizationsQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';

interface FlagRow {
  key: TFeatureFlagKey;
  value: boolean;
}

/** Admin page at `/admin/flags` for per-organization feature flag overrides. */
export default function FeatureFlagsManagement() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const { showToast } = useToastContext();
  const copy = (key: string, fallback: string): string => {
    const value = localize(key as TranslationKeys);
    return value === key ? fallback : value;
  };

  const organizationsQuery = useOrganizationsQuery({ enabled: isAdmin });
  const organizations = useMemo(
    () => organizationsQuery.data?.organizations ?? [],
    [organizationsQuery.data],
  );
  const [organizationId, setOrganizationId] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (organizations.length === 0) {
      return;
    }
    if (organizationId == null || !organizations.some((org) => org.id === organizationId)) {
      setOrganizationId(organizations[0].id);
    }
  }, [organizations, organizationId]);

  const resolvedOrganizationId = organizationId ?? organizations[0]?.id;
  const flagsQuery = useFeatureFlags(resolvedOrganizationId, {
    enabled: isAdmin && resolvedOrganizationId != null,
  });
  const setFlag = useSetFeatureFlagMutation();
  const flags = flagsQuery.data?.flags;

  const rows: FlagRow[] = useMemo(
    () =>
      flags == null
        ? []
        : FEATURE_FLAG_KEYS.map((key) => ({
            key,
            value: flags[key] ?? FEATURE_FLAG_DEFAULTS[key],
          })),
    [flags],
  );

  const isLoading =
    organizationsQuery.isLoading || (resolvedOrganizationId != null && flagsQuery.isLoading);
  const error = organizationsQuery.error ?? flagsQuery.error ?? null;
  const refetch = () => {
    void organizationsQuery.refetch();
    if (resolvedOrganizationId != null) {
      void flagsQuery.refetch();
    }
  };

  const toggleFlag = (row: FlagRow) => {
    if (resolvedOrganizationId == null) {
      return;
    }
    setFlag.mutate(
      {
        key: row.key,
        payload: { value: !row.value, scope: 'organization', scopeId: resolvedOrganizationId },
      },
      {
        onSuccess: () => {
          showToast({ message: copy('com_ui_saved', 'Saved!'), status: 'success' });
        },
        onError: (err) => {
          showToast({
            message: err instanceof Error ? err.message : localize('com_ui_error'),
            status: 'error',
          });
        },
      },
    );
  };

  const columns: AdminColumn<FlagRow>[] = [
    {
      id: 'key',
      header: copy('com_ui_flag', 'Flag'),
      cell: (row) => <code className="font-mono text-xs text-text-primary">{row.key}</code>,
    },
    {
      id: 'status',
      header: localize('com_ui_status'),
      cell: (row) => (
        <span className="rounded-md border border-border-light px-1.5 py-0.5 text-xs text-text-secondary">
          {row.value ? localize('com_ui_enabled') : localize('com_ui_disabled')}
        </span>
      ),
    },
    {
      id: 'action',
      header: copy('com_ui_override', 'Override'),
      cell: (row) => (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={setFlag.isPending || resolvedOrganizationId == null}
          onClick={() => toggleFlag(row)}
        >
          {row.value ? copy('com_ui_disable', 'Disable') : copy('com_ui_enable', 'Enable')}
        </Button>
      ),
    },
  ];

  if (!isAdmin) {
    return <Navigate to="/c/new" replace />;
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4">
      <AdminLayout
        title={copy('com_ui_feature_flags_title', 'Feature flags')}
        description={copy(
          'com_ui_feature_flags_description',
          'Enable or disable shipped capabilities for an organization.',
        )}
        icon={Flag}
        headingLevel={2}
        isLoading={isLoading}
        loadingLabel={copy('com_ui_feature_flags_title', 'Feature flags')}
        error={error != null ? localize('com_ui_error') : null}
        onRetry={refetch}
        isEmpty={!isLoading && error == null && rows.length === 0}
        empty={
          <AdminEmptyState
            icon={Flag}
            description={
              organizations.length === 0
                ? copy('com_ui_feature_flags_no_org', 'No organizations available.')
                : localize('com_ui_nothing_found')
            }
          />
        }
        toolbar={
          <AdminToolbar
            ariaLabel={copy('com_ui_feature_flags_title', 'Feature flags')}
            actions={
              <Button size="sm" variant="outline" onClick={refetch} disabled={isLoading}>
                <RefreshCw className="size-3.5" aria-hidden="true" />
                {localize('com_ui_refresh')}
              </Button>
            }
          >
            {organizations.length > 0 && (
              <label className="flex items-center gap-2 text-sm text-text-secondary">
                {copy('com_ui_organization', 'Organization')}
                <select
                  aria-label={copy('com_ui_organization', 'Organization')}
                  value={resolvedOrganizationId ?? ''}
                  onChange={(event) => setOrganizationId(event.target.value)}
                  className="h-9 rounded-lg border border-border-light bg-surface-primary px-2 text-sm text-text-primary"
                >
                  {organizations.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </AdminToolbar>
        }
      >
        <AdminDataTable
          rows={rows}
          columns={columns}
          getRowId={(row) => row.key}
          ariaLabel={copy('com_ui_feature_flags_title', 'Feature flags')}
          isLoading={isLoading}
          error={error != null ? localize('com_ui_error') : null}
          onRetry={refetch}
          empty={
            <AdminEmptyState
              icon={Flag}
              description={
                organizations.length === 0
                  ? copy('com_ui_feature_flags_no_org', 'No organizations available.')
                  : localize('com_ui_nothing_found')
              }
            />
          }
        />
      </AdminLayout>
    </div>
  );
}
