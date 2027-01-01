import { useCallback, useEffect, useState } from 'react';
import { Globe, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Button, ConfirmDialog, Input, Label, Switch, useToastContext } from '@librechat/client';
import type {
  DataResidencyDeployment,
  DataResidencyPolicy,
  IpAllowlistScope,
  ResidencyEvaluation,
} from './api';
import type { AdminColumn } from '../Admin';
import {
  AdminDataTable,
  AdminEmptyState,
  AdminLayout,
  AdminToolbar,
  localizeKey,
  useIsAdmin,
} from '../Admin';
import {
  EnterpriseApiError,
  deleteDataResidency,
  getDataResidency,
  upsertDataResidency,
} from './api';
import { useLocalize } from '~/hooks';

interface PolicyFormState {
  scope: IpAllowlistScope;
  targetId: string;
  region: string;
  storageRegion: string;
  allowedProviders: string;
  enabled: boolean;
}

const emptyForm: PolicyFormState = {
  scope: 'workspace',
  targetId: '',
  region: '',
  storageRegion: '',
  allowedProviders: '',
  enabled: true,
};

function parseProviders(value: string): string[] {
  return value
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export default function DataResidencyPanel() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const { showToast } = useToastContext();
  const [policies, setPolicies] = useState<DataResidencyPolicy[]>([]);
  const [deployment, setDeployment] = useState<DataResidencyDeployment>({});
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<PolicyFormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState<ResidencyEvaluation | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DataResidencyPolicy | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await getDataResidency();
      setPolicies(data.policies ?? []);
      setDeployment(data.deployment ?? {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'com_ui_enterprise_error');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setFormError(null);
    setUnavailable(null);
    setFormOpen(true);
  };

  const openEdit = (policy: DataResidencyPolicy) => {
    setEditingId(policy.id);
    setForm({
      scope: policy.scope,
      targetId: policy.targetId,
      region: policy.residency?.region ?? '',
      storageRegion: policy.residency?.storageRegion ?? '',
      allowedProviders: (policy.residency?.allowedProviders ?? []).join(', '),
      enabled: policy.enabled,
    });
    setFormError(null);
    setUnavailable(null);
    setFormOpen(true);
  };

  const handleSave = async () => {
    const targetId = form.targetId.trim();
    const region = form.region.trim().toUpperCase();
    if (!targetId || !region) return;
    const allowedProviders = parseProviders(form.allowedProviders);
    setSaving(true);
    setFormError(null);
    setUnavailable(null);
    try {
      await upsertDataResidency({
        scope: form.scope,
        targetId,
        enabled: form.enabled,
        residency: {
          region,
          ...(form.storageRegion.trim()
            ? { storageRegion: form.storageRegion.trim().toUpperCase() }
            : {}),
          ...(allowedProviders.length > 0 ? { allowedProviders } : {}),
        },
      });
      setFormOpen(false);
      showToast({
        message: localizeKey(
          localize,
          editingId ? 'com_ui_enterprise_residency_updated' : 'com_ui_enterprise_residency_created',
        ),
        status: 'success',
      });
      await load();
    } catch (err) {
      if (err instanceof EnterpriseApiError && err.code === 'residency_unavailable') {
        setUnavailable(
          err.enforcement ?? {
            satisfied: false,
            code: 'residency_unavailable',
            region,
            checks: [],
            unavailable: [],
          },
        );
        setFormError(localizeKey(localize, 'com_ui_enterprise_residency_unavailable_error'));
      } else {
        setFormError(
          err instanceof Error ? err.message : localizeKey(localize, 'com_ui_enterprise_error'),
        );
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDataResidency(deleteTarget.id);
      setDeleteTarget(null);
      showToast({
        message: localizeKey(localize, 'com_ui_enterprise_residency_deleted'),
        status: 'success',
      });
      await load();
    } catch (err) {
      setDeleteTarget(null);
      showToast({
        message:
          err instanceof Error ? err.message : localizeKey(localize, 'com_ui_enterprise_error'),
        status: 'error',
      });
    } finally {
      setDeleting(false);
    }
  };

  const columns: AdminColumn<DataResidencyPolicy>[] = [
    {
      id: 'target',
      header: localizeKey(localize, 'com_ui_enterprise_target'),
      cell: (policy) => (
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-medium text-text-primary">{policy.targetId}</span>
          <span className="text-xs text-text-secondary">
            {localizeKey(
              localize,
              policy.scope === 'workspace'
                ? 'com_ui_enterprise_retention_scope_workspace'
                : 'com_ui_enterprise_retention_scope_user',
            )}
          </span>
        </div>
      ),
    },
    {
      id: 'region',
      header: localizeKey(localize, 'com_ui_enterprise_residency_region'),
      cell: (policy) => (
        <div className="flex min-w-0 flex-col text-xs">
          <span className="font-mono text-text-primary">{policy.residency?.region ?? '—'}</span>
          {policy.residency?.storageRegion && (
            <span className="text-text-secondary">
              {localizeKey(localize, 'com_ui_enterprise_residency_storage_region')}:{' '}
              {policy.residency.storageRegion}
            </span>
          )}
          {(policy.residency?.allowedProviders?.length ?? 0) > 0 && (
            <span className="text-text-secondary">
              {policy.residency.allowedProviders!.join(', ')}
            </span>
          )}
        </div>
      ),
    },
    {
      id: 'enforcement',
      header: localizeKey(localize, 'com_ui_enterprise_residency_enforcement'),
      cell: (policy) => {
        const enforcement = policy.enforcement;
        if (enforcement == null) {
          return (
            <span className="text-xs text-text-secondary">
              {localizeKey(localize, 'com_ui_enterprise_status_empty')}
            </span>
          );
        }
        return (
          <div className="flex min-w-0 flex-col gap-0.5 text-xs">
            <span
              className={
                enforcement.satisfied
                  ? 'font-medium text-text-primary'
                  : 'font-medium text-text-destructive'
              }
            >
              {localizeKey(
                localize,
                enforcement.satisfied
                  ? 'com_ui_enterprise_residency_satisfied'
                  : 'com_ui_enterprise_residency_unavailable',
              )}
            </span>
            {!enforcement.satisfied && enforcement.unavailable.length > 0 && (
              <span className="break-all text-text-secondary">
                {enforcement.unavailable.join(', ')}
              </span>
            )}
          </div>
        );
      },
    },
    {
      id: 'enabled',
      header: localizeKey(localize, 'com_ui_enterprise_enabled'),
      cell: (policy) => (
        <span className="rounded-md border border-border-light px-1.5 py-0.5 text-xs text-text-secondary">
          {policy.enabled
            ? localizeKey(localize, 'com_ui_enterprise_enabled')
            : localizeKey(localize, 'com_ui_enterprise_cancel')}
        </span>
      ),
    },
    {
      id: 'actions',
      header: localizeKey(localize, 'com_ui_enterprise_actions'),
      cell: (policy) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="outline" onClick={() => openEdit(policy)}>
            {localizeKey(localize, 'com_ui_enterprise_edit')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setDeleteTarget(policy)}>
            <Trash2 className="size-3.5" aria-hidden="true" />
            {localizeKey(localize, 'com_ui_enterprise_delete')}
          </Button>
        </div>
      ),
    },
  ];

  if (!isAdmin) {
    return null;
  }

  const providerRegions = Object.entries(deployment.providerRegions ?? {});

  return (
    <AdminLayout
      title={localizeKey(localize, 'com_ui_enterprise_residency_title')}
      description={localizeKey(localize, 'com_ui_enterprise_residency_description')}
      icon={Globe}
      isLoading={isLoading}
      loadingLabel={localizeKey(localize, 'com_ui_enterprise_residency_title')}
      error={error === 'com_ui_enterprise_error' ? localizeKey(localize, error) : error}
      onRetry={() => void load()}
      isEmpty={!isLoading && error == null && policies.length === 0}
      empty={
        <AdminEmptyState
          icon={Globe}
          description={localizeKey(localize, 'com_ui_enterprise_residency_empty')}
        />
      }
      toolbar={
        <AdminToolbar
          ariaLabel={localizeKey(localize, 'com_ui_enterprise_residency_title')}
          actions={
            <>
              <Button size="sm" onClick={openCreate}>
                <Plus className="size-3.5" aria-hidden="true" />
                {localizeKey(localize, 'com_ui_enterprise_residency_add')}
              </Button>
              <Button size="sm" variant="outline" onClick={() => void load()} disabled={isLoading}>
                <RefreshCw className="size-3.5" aria-hidden="true" />
                {localizeKey(localize, 'com_ui_enterprise_refresh')}
              </Button>
            </>
          }
        />
      }
    >
      <div className="flex flex-col gap-3">
        <div
          data-testid="enterprise-residency-deployment"
          className="flex flex-col gap-1 rounded-xl border border-border-light bg-surface-secondary px-3 py-2 text-xs text-text-secondary"
        >
          <span className="font-medium text-text-primary">
            {localizeKey(localize, 'com_ui_enterprise_residency_deployment')}
          </span>
          <span>
            {localizeKey(localize, 'com_ui_enterprise_residency_deployment_region')}:{' '}
            <span className="font-mono text-text-primary">
              {deployment.region ?? localizeKey(localize, 'com_ui_enterprise_never')}
            </span>
            {' · '}
            {localizeKey(localize, 'com_ui_enterprise_residency_storage_region')}:{' '}
            <span className="font-mono text-text-primary">
              {deployment.storageRegion ?? localizeKey(localize, 'com_ui_enterprise_never')}
            </span>
          </span>
          {providerRegions.length > 0 && (
            <span className="break-all font-mono">
              {providerRegions.map(([provider, region]) => `${provider}=${region}`).join(', ')}
            </span>
          )}
        </div>

        {formOpen && (
          <div className="flex flex-col gap-3 rounded-xl border border-border-light bg-surface-secondary p-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-residency-scope">
                  {localizeKey(localize, 'com_ui_enterprise_scope')}
                </Label>
                <select
                  id="enterprise-residency-scope"
                  value={form.scope}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      scope: event.target.value as IpAllowlistScope,
                    }))
                  }
                  className="h-9 rounded-lg border border-border-light bg-surface-primary px-2 text-sm text-text-primary"
                >
                  <option value="workspace">
                    {localizeKey(localize, 'com_ui_enterprise_retention_scope_workspace')}
                  </option>
                  <option value="user">
                    {localizeKey(localize, 'com_ui_enterprise_retention_scope_user')}
                  </option>
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-residency-target">
                  {localizeKey(localize, 'com_ui_enterprise_target')}
                </Label>
                <Input
                  id="enterprise-residency-target"
                  value={form.targetId}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, targetId: event.target.value }))
                  }
                  className="h-9"
                />
              </div>
              <div className="flex items-end gap-2">
                <Switch
                  aria-label={localizeKey(localize, 'com_ui_enterprise_enabled')}
                  checked={form.enabled}
                  onCheckedChange={(checked) => setForm((prev) => ({ ...prev, enabled: checked }))}
                />
                <span className="text-sm text-text-primary">
                  {localizeKey(localize, 'com_ui_enterprise_enabled')}
                </span>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-residency-region">
                  {localizeKey(localize, 'com_ui_enterprise_residency_region')}
                </Label>
                <Input
                  id="enterprise-residency-region"
                  value={form.region}
                  onChange={(event) => setForm((prev) => ({ ...prev, region: event.target.value }))}
                  placeholder={localizeKey(
                    localize,
                    'com_ui_enterprise_residency_region_placeholder',
                  )}
                  className="h-9 font-mono"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-residency-storage">
                  {localizeKey(localize, 'com_ui_enterprise_residency_storage_region')}
                </Label>
                <Input
                  id="enterprise-residency-storage"
                  value={form.storageRegion}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, storageRegion: event.target.value }))
                  }
                  placeholder={localizeKey(
                    localize,
                    'com_ui_enterprise_residency_region_placeholder',
                  )}
                  className="h-9 font-mono"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-residency-providers">
                  {localizeKey(localize, 'com_ui_enterprise_residency_allowed_providers')}
                </Label>
                <Input
                  id="enterprise-residency-providers"
                  value={form.allowedProviders}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, allowedProviders: event.target.value }))
                  }
                  placeholder={localizeKey(
                    localize,
                    'com_ui_enterprise_residency_allowed_providers_placeholder',
                  )}
                  className="h-9 font-mono"
                />
              </div>
            </div>
            {formError != null && (
              <div role="alert" className="flex flex-col gap-1 text-xs text-text-destructive">
                <span className="font-medium">{formError}</span>
                {unavailable != null && unavailable.unavailable.length > 0 && (
                  <span className="text-text-secondary">
                    {localizeKey(localize, 'com_ui_enterprise_residency_unavailable_detail')}:{' '}
                    {unavailable.unavailable.join(', ')}
                  </span>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                onClick={() => void handleSave()}
                disabled={saving || form.targetId.trim().length === 0 || form.region.trim() === ''}
              >
                {localizeKey(localize, 'com_ui_enterprise_save')}
              </Button>
              <Button size="sm" variant="outline" onClick={() => setFormOpen(false)}>
                {localizeKey(localize, 'com_ui_enterprise_cancel')}
              </Button>
            </div>
          </div>
        )}

        <AdminDataTable
          rows={policies}
          columns={columns}
          getRowId={(policy) => policy.id}
          ariaLabel={localizeKey(localize, 'com_ui_enterprise_residency_title')}
          isLoading={isLoading}
          error={error === 'com_ui_enterprise_error' ? localizeKey(localize, error) : error}
          onRetry={() => void load()}
          empty={
            <AdminEmptyState
              icon={Globe}
              description={localizeKey(localize, 'com_ui_enterprise_residency_empty')}
            />
          }
        />
      </div>
      <ConfirmDialog
        open={deleteTarget != null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={deleteTarget?.targetId ?? ''}
        description={localizeKey(localize, 'com_ui_enterprise_residency_delete_confirm')}
        confirmLabel={localizeKey(localize, 'com_ui_enterprise_delete')}
        destructive
        loading={deleting}
        onConfirm={() => void handleDelete()}
      />
    </AdminLayout>
  );
}
