import { useState } from 'react';
import { Archive, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Button, ConfirmDialog, Input, Label, Switch, useToastContext } from '@librechat/client';
import type {
  EnterpriseRetentionPolicy,
  EnterpriseRetentionReport,
  RetentionPolicyPayload,
} from '~/data-provider/Enterprise';
import type { TranslationKeys } from '~/hooks';
import type { AdminColumn } from '../Admin';
import {
  useCreateRetentionPolicyMutation,
  useDeleteRetentionPolicyMutation,
  useRetentionPoliciesQuery,
  useRunRetentionPolicyMutation,
  useUpdateRetentionPolicyMutation,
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

type RetentionPolicyRow = EnterpriseRetentionPolicy & {
  cadenceDays?: number | null;
  lastRunAt?: string | null;
  nextRunAt?: string | null;
};

type RetentionPolicyPayloadWithSchedule = RetentionPolicyPayload & {
  cadenceDays?: number | null;
};

interface PolicyFormState {
  scope: 'workspace' | 'user';
  targetId: string;
  conversationDays: string;
  uploadDays: string;
  auditDays: string;
  cadenceDays: string;
  enabled: boolean;
}

const emptyForm: PolicyFormState = {
  scope: 'workspace',
  targetId: '',
  conversationDays: '',
  uploadDays: '',
  auditDays: '',
  cadenceDays: '',
  enabled: true,
};

function formatScheduleTime(value?: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function toDays(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? Math.floor(n) : null;
}

function reportSummary(report: EnterpriseRetentionReport): Record<string, string> {
  return {
    conversations: String(report.counts.conversations),
    messages: String(report.counts.messages),
    files: String(report.counts.files),
    auditEntries: String(report.counts.auditEntries),
  };
}

export default function RetentionPoliciesPanel() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const { showToast } = useToastContext();
  const { data, isLoading, error, refetch } = useRetentionPoliciesQuery(isAdmin);
  const createPolicy = useCreateRetentionPolicyMutation();
  const updatePolicy = useUpdateRetentionPolicyMutation();
  const deletePolicy = useDeleteRetentionPolicyMutation();
  const runPolicy = useRunRetentionPolicyMutation();
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<PolicyFormState>(emptyForm);
  const [deleteTarget, setDeleteTarget] = useState<RetentionPolicyRow | null>(null);
  const [runTarget, setRunTarget] = useState<RetentionPolicyRow | null>(null);

  const policies = (data?.policies ?? []) as RetentionPolicyRow[];

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setFormOpen(true);
  };

  const openEdit = (policy: RetentionPolicyRow) => {
    setEditingId(policy.id);
    setForm({
      scope: policy.scope,
      targetId: policy.targetId,
      conversationDays: policy.conversationDays != null ? String(policy.conversationDays) : '',
      uploadDays: policy.uploadDays != null ? String(policy.uploadDays) : '',
      auditDays: policy.auditDays != null ? String(policy.auditDays) : '',
      cadenceDays: policy.cadenceDays != null ? String(policy.cadenceDays) : '',
      enabled: policy.enabled,
    });
    setFormOpen(true);
  };

  const handleSave = () => {
    const payload: RetentionPolicyPayloadWithSchedule = {
      scope: form.scope,
      targetId: form.targetId.trim(),
      conversationDays: toDays(form.conversationDays),
      uploadDays: toDays(form.uploadDays),
      auditDays: toDays(form.auditDays),
      enabled: form.enabled,
    };
    if (form.cadenceDays.trim() !== '') {
      payload.cadenceDays = toDays(form.cadenceDays);
    } else if (editingId != null) {
      payload.cadenceDays = null;
    }
    if (!payload.targetId) return;
    if (editingId) {
      updatePolicy.mutate(
        { id: editingId, patch: payload },
        {
          onSuccess: () => {
            setFormOpen(false);
            showToast({
              message: localizeKey(localize, 'com_ui_enterprise_retention_updated'),
              status: 'success',
            });
          },
          onError: (err) => {
            showToast({
              message:
                err instanceof Error
                  ? err.message
                  : localizeKey(localize, 'com_ui_enterprise_error'),
              status: 'error',
            });
          },
        },
      );
    } else {
      createPolicy.mutate(payload, {
        onSuccess: () => {
          setFormOpen(false);
          showToast({
            message: localizeKey(localize, 'com_ui_enterprise_retention_created'),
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
    }
  };

  const handleDelete = () => {
    if (!deleteTarget) return;
    deletePolicy.mutate(deleteTarget.id, {
      onSuccess: () => {
        setDeleteTarget(null);
        showToast({
          message: localizeKey(localize, 'com_ui_enterprise_retention_deleted'),
          status: 'success',
        });
      },
      onError: (err) => {
        setDeleteTarget(null);
        showToast({
          message:
            err instanceof Error ? err.message : localizeKey(localize, 'com_ui_enterprise_error'),
          status: 'error',
        });
      },
    });
  };

  const executeRun = (policy: RetentionPolicyRow, dryRun: boolean) => {
    runPolicy.mutate(
      { id: policy.id, dryRun },
      {
        onSuccess: ({ report }) => {
          const summary = reportSummary(report);
          const key = dryRun
            ? 'com_ui_enterprise_retention_dry_run_result'
            : 'com_ui_enterprise_retention_run_result';
          showToast({
            message: localize(key as TranslationKeys, summary),
            status: 'success',
          });
          if (!dryRun) {
            void refetch?.();
          }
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

  const columns: AdminColumn<RetentionPolicyRow>[] = [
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
      id: 'conversationDays',
      header: localizeKey(localize, 'com_ui_enterprise_retention_conversation_days'),
      cell: (policy) => (
        <span className="text-text-secondary">
          {policy.conversationDays != null
            ? String(policy.conversationDays)
            : localizeKey(localize, 'com_ui_enterprise_never')}
        </span>
      ),
    },
    {
      id: 'uploadDays',
      header: localizeKey(localize, 'com_ui_enterprise_retention_upload_days'),
      cell: (policy) => (
        <span className="text-text-secondary">
          {policy.uploadDays != null
            ? String(policy.uploadDays)
            : localizeKey(localize, 'com_ui_enterprise_never')}
        </span>
      ),
    },
    {
      id: 'auditDays',
      header: localizeKey(localize, 'com_ui_enterprise_retention_audit_days'),
      cell: (policy) => (
        <span className="text-text-secondary">
          {policy.auditDays != null
            ? String(policy.auditDays)
            : localizeKey(localize, 'com_ui_enterprise_never')}
        </span>
      ),
      hideOnMobile: true,
    },
    {
      id: 'cadenceDays',
      header: localizeKey(localize, 'com_ui_enterprise_retention_cadence_days'),
      cell: (policy) => (
        <span className="text-text-secondary">
          {policy.cadenceDays != null
            ? String(policy.cadenceDays)
            : localizeKey(localize, 'com_ui_enterprise_never')}
        </span>
      ),
      hideOnMobile: true,
    },
    {
      id: 'lastRunAt',
      header: localizeKey(localize, 'com_ui_enterprise_retention_last_run'),
      cell: (policy) => (
        <span className="text-xs text-text-secondary">
          {formatScheduleTime(policy.lastRunAt) ??
            localizeKey(localize, 'com_ui_enterprise_retention_never_run')}
        </span>
      ),
      hideOnMobile: true,
    },
    {
      id: 'nextRunAt',
      header: localizeKey(localize, 'com_ui_enterprise_retention_next_run'),
      cell: (policy) => (
        <span className="text-xs text-text-secondary">
          {formatScheduleTime(policy.nextRunAt) ??
            localizeKey(localize, 'com_ui_enterprise_retention_never_run')}
        </span>
      ),
      hideOnMobile: true,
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
          <Button
            size="sm"
            variant="outline"
            disabled={!policy.enabled || runPolicy.isPending}
            onClick={() => executeRun(policy, true)}
          >
            {localizeKey(localize, 'com_ui_enterprise_retention_dry_run')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={!policy.enabled || runPolicy.isPending}
            onClick={() => setRunTarget(policy)}
          >
            {localizeKey(localize, 'com_ui_enterprise_retention_run')}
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
      title={localizeKey(localize, 'com_ui_enterprise_retention_title')}
      description={localizeKey(localize, 'com_ui_enterprise_retention_description')}
      icon={Archive}
      isLoading={isLoading}
      loadingLabel={localizeKey(localize, 'com_ui_enterprise_retention_title')}
      error={error != null ? localizeKey(localize, 'com_ui_enterprise_error') : null}
      onRetry={typeof refetch === 'function' ? () => void refetch() : undefined}
      isEmpty={!isLoading && error == null && policies.length === 0}
      empty={
        <AdminEmptyState
          icon={Archive}
          description={localizeKey(localize, 'com_ui_enterprise_retention_empty')}
        />
      }
      toolbar={
        <AdminToolbar
          ariaLabel={localizeKey(localize, 'com_ui_enterprise_retention_title')}
          actions={
            <>
              <Button size="sm" onClick={openCreate}>
                <Plus className="size-3.5" aria-hidden="true" />
                {localizeKey(localize, 'com_ui_enterprise_retention_add')}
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
        />
      }
    >
      <div className="flex flex-col gap-3">
        {formOpen && (
          <div className="flex flex-col gap-3 rounded-xl border border-border-light bg-surface-secondary p-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-retention-scope">
                  {localizeKey(localize, 'com_ui_enterprise_scope')}
                </Label>
                <select
                  id="enterprise-retention-scope"
                  value={form.scope}
                  disabled={editingId != null}
                  onChange={(event) =>
                    setForm((prev) => ({
                      ...prev,
                      scope: event.target.value as 'workspace' | 'user',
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
                <Label htmlFor="enterprise-retention-target">
                  {localizeKey(localize, 'com_ui_enterprise_target')}
                </Label>
                <Input
                  id="enterprise-retention-target"
                  value={form.targetId}
                  disabled={editingId != null}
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
                <Label htmlFor="enterprise-retention-conversation">
                  {localizeKey(localize, 'com_ui_enterprise_retention_conversation_days')}
                </Label>
                <Input
                  id="enterprise-retention-conversation"
                  type="number"
                  min={1}
                  max={3650}
                  placeholder={localizeKey(
                    localize,
                    'com_ui_enterprise_retention_days_placeholder',
                  )}
                  value={form.conversationDays}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, conversationDays: event.target.value }))
                  }
                  className="h-9"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-retention-upload">
                  {localizeKey(localize, 'com_ui_enterprise_retention_upload_days')}
                </Label>
                <Input
                  id="enterprise-retention-upload"
                  type="number"
                  min={1}
                  max={3650}
                  placeholder={localizeKey(
                    localize,
                    'com_ui_enterprise_retention_days_placeholder',
                  )}
                  value={form.uploadDays}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, uploadDays: event.target.value }))
                  }
                  className="h-9"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-retention-audit">
                  {localizeKey(localize, 'com_ui_enterprise_retention_audit_days')}
                </Label>
                <Input
                  id="enterprise-retention-audit"
                  type="number"
                  min={1}
                  max={3650}
                  placeholder={localizeKey(
                    localize,
                    'com_ui_enterprise_retention_days_placeholder',
                  )}
                  value={form.auditDays}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, auditDays: event.target.value }))
                  }
                  className="h-9"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="enterprise-retention-cadence">
                  {localizeKey(localize, 'com_ui_enterprise_retention_cadence_days')}
                </Label>
                <Input
                  id="enterprise-retention-cadence"
                  type="number"
                  min={1}
                  max={3650}
                  placeholder={localizeKey(
                    localize,
                    'com_ui_enterprise_retention_cadence_placeholder',
                  )}
                  value={form.cadenceDays}
                  onChange={(event) =>
                    setForm((prev) => ({ ...prev, cadenceDays: event.target.value }))
                  }
                  className="h-9"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                onClick={handleSave}
                disabled={
                  createPolicy.isPending ||
                  updatePolicy.isPending ||
                  form.targetId.trim().length === 0
                }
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
          ariaLabel={localizeKey(localize, 'com_ui_enterprise_retention_title')}
          isLoading={isLoading}
          error={error != null ? localizeKey(localize, 'com_ui_enterprise_error') : null}
          onRetry={typeof refetch === 'function' ? () => void refetch() : undefined}
          empty={
            <AdminEmptyState
              icon={Archive}
              description={localizeKey(localize, 'com_ui_enterprise_retention_empty')}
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
        description={localizeKey(localize, 'com_ui_enterprise_retention_delete_confirm')}
        confirmLabel={localizeKey(localize, 'com_ui_enterprise_delete')}
        destructive
        loading={deletePolicy.isPending}
        onConfirm={handleDelete}
      />
      <ConfirmDialog
        open={runTarget != null}
        onOpenChange={(open) => {
          if (!open) setRunTarget(null);
        }}
        title={runTarget?.targetId ?? ''}
        description={localizeKey(localize, 'com_ui_enterprise_retention_run_confirm')}
        confirmLabel={localizeKey(localize, 'com_ui_enterprise_retention_run')}
        destructive
        loading={runPolicy.isPending}
        onConfirm={() => {
          if (runTarget) executeRun(runTarget, false);
          setRunTarget(null);
        }}
      />
    </AdminLayout>
  );
}
