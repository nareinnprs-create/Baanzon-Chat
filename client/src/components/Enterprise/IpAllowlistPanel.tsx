import { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, Shield, Trash2 } from 'lucide-react';
import { Button, ConfirmDialog, Input, Label, Switch, useToastContext } from '@librechat/client';
import type { IpAllowlistPolicy, IpAllowlistScope } from './api';
import type { AdminColumn } from '../Admin';
import {
  AdminDataTable,
  AdminEmptyState,
  AdminLayout,
  AdminToolbar,
  localizeKey,
  useIsAdmin,
} from '../Admin';
import { EnterpriseApiError, deleteIpAllowlist, getIpAllowlist, upsertIpAllowlist } from './api';
import { useLocalize } from '~/hooks';

interface PolicyFormState {
  scope: IpAllowlistScope;
  targetId: string;
  cidrs: string;
  enabled: boolean;
}

const emptyForm: PolicyFormState = {
  scope: 'workspace',
  targetId: '',
  cidrs: '',
  enabled: true,
};

function parseCidrs(value: string): string[] {
  return value
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export default function IpAllowlistPanel() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const { showToast } = useToastContext();
  const [policies, setPolicies] = useState<IpAllowlistPolicy[]>([]);
  const [global, setGlobal] = useState<{ enabled: boolean; entries: string[] }>({
    enabled: false,
    entries: [],
  });
  const [enforcementEnabled, setEnforcementEnabled] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<PolicyFormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<IpAllowlistPolicy | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await getIpAllowlist();
      setPolicies(data.policies ?? []);
      setGlobal(data.global ?? { enabled: false, entries: [] });
      setEnforcementEnabled(Boolean(data.enforcementEnabled));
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
    setFormOpen(true);
  };

  const openEdit = (policy: IpAllowlistPolicy) => {
    setEditingId(policy.id);
    setForm({
      scope: policy.scope,
      targetId: policy.targetId,
      cidrs: (policy.cidrs ?? []).join(', '),
      enabled: policy.enabled,
    });
    setFormError(null);
    setFormOpen(true);
  };

  const handleSave = async () => {
    const targetId = form.targetId.trim();
    const cidrs = parseCidrs(form.cidrs);
    if (!targetId) return;
    setSaving(true);
    setFormError(null);
    try {
      await upsertIpAllowlist({
        scope: form.scope,
        targetId,
        cidrs,
        enabled: form.enabled,
      });
      setFormOpen(false);
      showToast({
        message: localizeKey(
          localize,
          editingId ? 'com_ui_enterprise_ip_updated' : 'com_ui_enterprise_ip_created',
        ),
        status: 'success',
      });
      await load();
    } catch (err) {
      if (err instanceof EnterpriseApiError && err.code === 'ip_allowlist_lockout') {
        setFormError(localizeKey(localize, 'com_ui_enterprise_ip_lockout_error'));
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
      await deleteIpAllowlist(deleteTarget.id);
      setDeleteTarget(null);
      showToast({
        message: localizeKey(localize, 'com_ui_enterprise_ip_deleted'),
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

  const columns: AdminColumn<IpAllowlistPolicy>[] = [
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
      id: 'cidrs',
      header: localizeKey(localize, 'com_ui_enterprise_ip_cidrs'),
      cell: (policy) => (
        <span className="break-all font-mono text-xs text-text-secondary">
          {(policy.cidrs ?? []).join(', ') || localizeKey(localize, 'com_ui_enterprise_never')}
        </span>
      ),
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

  return (
    <AdminLayout
      title={localizeKey(localize, 'com_ui_enterprise_ip_title')}
      description={localizeKey(localize, 'com_ui_enterprise_ip_description')}
      icon={Shield}
      isLoading={isLoading}
      loadingLabel={localizeKey(localize, 'com_ui_enterprise_ip_title')}
      error={error === 'com_ui_enterprise_error' ? localizeKey(localize, error) : error}
      onRetry={() => void load()}
      isEmpty={!isLoading && error == null && policies.length === 0}
      empty={
        <AdminEmptyState
          icon={Shield}
          description={localizeKey(localize, 'com_ui_enterprise_ip_empty')}
        />
      }
      toolbar={
        <AdminToolbar
          ariaLabel={localizeKey(localize, 'com_ui_enterprise_ip_title')}
          actions={
            <>
              <Button size="sm" onClick={openCreate}>
                <Plus className="size-3.5" aria-hidden="true" />
                {localizeKey(localize, 'com_ui_enterprise_ip_add')}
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
          data-testid="enterprise-ip-status"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-border-light bg-surface-secondary px-3 py-2 text-xs text-text-secondary"
        >
          <span className="font-medium text-text-primary">
            {enforcementEnabled
              ? localizeKey(localize, 'com_ui_enterprise_ip_enforcement_enabled')
              : localizeKey(localize, 'com_ui_enterprise_ip_enforcement_disabled')}
          </span>
          <span>
            {localizeKey(localize, 'com_ui_enterprise_ip_global')}:{' '}
            {global.entries.length > 0
              ? global.entries.join(', ')
              : localizeKey(localize, 'com_ui_enterprise_ip_global_none')}
          </span>
        </div>

        {formOpen && (
          <div className="flex flex-col gap-3 rounded-xl border border-border-light bg-surface-secondary p-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-ip-scope">
                  {localizeKey(localize, 'com_ui_enterprise_scope')}
                </Label>
                <select
                  id="enterprise-ip-scope"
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
                <Label htmlFor="enterprise-ip-target">
                  {localizeKey(localize, 'com_ui_enterprise_target')}
                </Label>
                <Input
                  id="enterprise-ip-target"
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
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="enterprise-ip-cidrs">
                {localizeKey(localize, 'com_ui_enterprise_ip_cidrs')}
              </Label>
              <textarea
                id="enterprise-ip-cidrs"
                rows={3}
                value={form.cidrs}
                onChange={(event) => setForm((prev) => ({ ...prev, cidrs: event.target.value }))}
                placeholder={localizeKey(localize, 'com_ui_enterprise_ip_cidrs_placeholder')}
                className="w-full rounded-lg border border-border-light bg-surface-primary p-2 font-mono text-xs text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              />
            </div>
            {formError != null && (
              <p role="alert" className="text-xs text-text-destructive">
                {formError}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                onClick={() => void handleSave()}
                disabled={saving || form.targetId.trim().length === 0}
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
          ariaLabel={localizeKey(localize, 'com_ui_enterprise_ip_title')}
          isLoading={isLoading}
          error={error === 'com_ui_enterprise_error' ? localizeKey(localize, error) : error}
          onRetry={() => void load()}
          empty={
            <AdminEmptyState
              icon={Shield}
              description={localizeKey(localize, 'com_ui_enterprise_ip_empty')}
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
        description={localizeKey(localize, 'com_ui_enterprise_ip_delete_confirm')}
        confirmLabel={localizeKey(localize, 'com_ui_enterprise_delete')}
        destructive
        loading={deleting}
        onConfirm={() => void handleDelete()}
      />
    </AdminLayout>
  );
}
