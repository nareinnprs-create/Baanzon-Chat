import { useState } from 'react';
import { KeyRound, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { Button, ConfirmDialog, Input, Label, useToastContext } from '@librechat/client';
import type { EnterpriseScimToken } from '~/data-provider/Enterprise';
import type { AdminColumn } from '../Admin';
import {
  useCreateScimTokenMutation,
  useRevokeScimTokenMutation,
  useScimStatusQuery,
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

export default function ScimTokensPanel() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const { showToast } = useToastContext();
  const { data, isLoading, error, refetch } = useScimStatusQuery(isAdmin);
  const createToken = useCreateScimTokenMutation();
  const revokeToken = useRevokeScimTokenMutation();
  const [name, setName] = useState('');
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<EnterpriseScimToken | null>(null);

  const tokens = data?.tokens ?? [];

  const handleCreate = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    createToken.mutate(
      { name: trimmed },
      {
        onSuccess: (result) => {
          setName('');
          setCreatedToken(result.token);
          showToast({
            message: localizeKey(localize, 'com_ui_enterprise_scim_token_created'),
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

  const handleRevoke = () => {
    if (!revokeTarget) return;
    revokeToken.mutate(revokeTarget.id, {
      onSuccess: () => {
        setRevokeTarget(null);
        showToast({
          message: localizeKey(localize, 'com_ui_enterprise_scim_revoked'),
          status: 'success',
        });
      },
      onError: (err) => {
        setRevokeTarget(null);
        showToast({
          message:
            err instanceof Error ? err.message : localizeKey(localize, 'com_ui_enterprise_error'),
          status: 'error',
        });
      },
    });
  };

  const columns: AdminColumn<EnterpriseScimToken>[] = [
    {
      id: 'name',
      header: localizeKey(localize, 'com_ui_enterprise_name'),
      cell: (token) => <span className="font-medium text-text-primary">{token.name}</span>,
    },
    {
      id: 'prefix',
      header: localizeKey(localize, 'com_ui_enterprise_scim_token_prefix'),
      cell: (token) => (
        <code className="rounded-md border border-border-light bg-surface-secondary px-1.5 py-0.5 text-xs text-text-secondary">
          {`${token.tokenPrefix}…`}
        </code>
      ),
    },
    {
      id: 'status',
      header: localizeKey(localize, 'com_ui_enterprise_status'),
      cell: (token) => (
        <span className="rounded-md border border-border-light px-1.5 py-0.5 text-xs text-text-secondary">
          {token.revokedAt
            ? localizeKey(localize, 'com_ui_enterprise_scim_revoked')
            : localizeKey(localize, 'com_ui_enterprise_enabled')}
        </span>
      ),
    },
    {
      id: 'createdAt',
      header: localizeKey(localize, 'com_ui_enterprise_created'),
      cell: (token) => <span className="text-text-secondary">{formatDate(token.createdAt)}</span>,
      hideOnMobile: true,
    },
    {
      id: 'lastUsedAt',
      header: localizeKey(localize, 'com_ui_enterprise_scim_last_used'),
      cell: (token) => (
        <span className="text-text-secondary">
          {token.lastUsedAt
            ? formatDate(token.lastUsedAt)
            : localizeKey(localize, 'com_ui_enterprise_never')}
        </span>
      ),
      hideOnMobile: true,
    },
    {
      id: 'actions',
      header: localizeKey(localize, 'com_ui_enterprise_actions'),
      cell: (token) => (
        <Button
          size="sm"
          variant="outline"
          disabled={Boolean(token.revokedAt) || revokeToken.isPending}
          onClick={() => setRevokeTarget(token)}
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
          {localizeKey(localize, 'com_ui_enterprise_scim_revoke')}
        </Button>
      ),
    },
  ];

  if (!isAdmin) {
    return null;
  }

  return (
    <AdminLayout
      title={localizeKey(localize, 'com_ui_enterprise_scim_title')}
      description={localizeKey(localize, 'com_ui_enterprise_scim_description')}
      icon={KeyRound}
      isLoading={isLoading}
      loadingLabel={localizeKey(localize, 'com_ui_enterprise_scim_title')}
      error={error != null ? localizeKey(localize, 'com_ui_enterprise_error') : null}
      onRetry={typeof refetch === 'function' ? () => void refetch() : undefined}
      isEmpty={!isLoading && error == null && tokens.length === 0}
      empty={
        <AdminEmptyState
          icon={KeyRound}
          description={localizeKey(localize, 'com_ui_enterprise_scim_tokens_empty')}
        />
      }
      toolbar={
        <AdminToolbar
          ariaLabel={localizeKey(localize, 'com_ui_enterprise_scim_title')}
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
              <Label htmlFor="enterprise-scim-token-name">
                {localizeKey(localize, 'com_ui_enterprise_scim_token_name')}
              </Label>
              <Input
                id="enterprise-scim-token-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={120}
                className="h-9 w-56"
              />
            </div>
            <Button
              size="sm"
              onClick={handleCreate}
              disabled={createToken.isPending || name.trim().length === 0}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              {localizeKey(localize, 'com_ui_enterprise_scim_create_token')}
            </Button>
          </div>
        </AdminToolbar>
      }
    >
      <div className="flex flex-col gap-3">
        {data != null && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border-light bg-surface-secondary p-3 text-xs text-text-secondary">
            <span className="inline-flex items-center gap-1.5 text-text-primary">
              <ShieldCheck className="size-3.5" aria-hidden="true" />
              {localizeKey(
                localize,
                data.enabled ? 'com_ui_enterprise_scim_enabled' : 'com_ui_enterprise_scim_disabled',
              )}
            </span>
            <span>
              {localizeKey(
                localize,
                data.staticTokenConfigured
                  ? 'com_ui_enterprise_scim_static_configured'
                  : 'com_ui_enterprise_scim_static_missing',
              )}
            </span>
            <span className="inline-flex items-center gap-1.5">
              {localizeKey(localize, 'com_ui_enterprise_scim_endpoint')}:
              <code className="text-text-primary">{data.scimBasePath}</code>
            </span>
          </div>
        )}
        {createdToken != null && (
          <div
            role="status"
            className="flex flex-col gap-1 rounded-xl border border-border-light bg-surface-secondary p-3"
          >
            <span className="text-xs text-text-secondary">
              {localizeKey(localize, 'com_ui_enterprise_scim_token_created')}
            </span>
            <code className="break-all rounded-md border border-border-light bg-surface-primary px-2 py-1 text-xs text-text-primary">
              {createdToken}
            </code>
          </div>
        )}
        <AdminDataTable
          rows={tokens}
          columns={columns}
          getRowId={(token) => token.id}
          ariaLabel={localizeKey(localize, 'com_ui_enterprise_scim_title')}
          isLoading={isLoading}
          error={error != null ? localizeKey(localize, 'com_ui_enterprise_error') : null}
          onRetry={typeof refetch === 'function' ? () => void refetch() : undefined}
          empty={
            <AdminEmptyState
              icon={KeyRound}
              description={localizeKey(localize, 'com_ui_enterprise_scim_tokens_empty')}
            />
          }
        />
      </div>
      <ConfirmDialog
        open={revokeTarget != null}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null);
        }}
        title={revokeTarget?.name ?? ''}
        description={localizeKey(localize, 'com_ui_enterprise_scim_revoke_confirm')}
        confirmLabel={localizeKey(localize, 'com_ui_enterprise_scim_revoke')}
        destructive
        loading={revokeToken.isPending}
        onConfirm={handleRevoke}
      />
    </AdminLayout>
  );
}
