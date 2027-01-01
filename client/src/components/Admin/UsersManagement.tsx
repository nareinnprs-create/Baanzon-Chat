import { useMemo, useState } from 'react';
import { Users } from 'lucide-react';
import { Navigate } from 'react-router-dom';
import {
  Alert,
  Button,
  ConfirmDialog,
  Input,
  Label,
  Spinner,
  useToastContext,
} from '@librechat/client';
import type { TAdminUser } from 'librechat-data-provider';
import type { AdminColumn } from './AdminDataTable';
import type { AdminUserDetail } from './adminApi';
import type { TranslationKeys } from '~/hooks';
import {
  AdminDataTable,
  AdminEmptyState,
  AdminLayout,
  AdminToolbar,
  localizeKey,
  useIsAdmin,
} from './index';
import {
  addRoleMember,
  deleteUser,
  getUserDetail,
  isEndpointUnavailable,
  updateUser,
} from './adminApi';
import { useAdminUsersQuery, useAdminUsersSearchQuery } from '~/data-provider/Admin/Users';
import { listAdminRoles } from '~/data-provider/Admin/Console';
import { useLocalize } from '~/hooks';

const PAGE_SIZE = 50;

function formatDate(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString();
}

function describeActionError(
  err: unknown,
  unavailableMessage: string,
  localize: (key: TranslationKeys) => string,
): string {
  if (isEndpointUnavailable(err)) {
    return unavailableMessage;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return localize('com_ui_admin_console_action_error');
}

type UserRow = TAdminUser & { suspended?: boolean; provider?: string };

/**
 * Admin view of every account (`GET /api/admin/users`, offset-paged) with
 * server-side search (`GET /api/admin/users/search?q`), user detail, role
 * change, suspend/enable and delete actions.
 */
export default function UsersManagement() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const { showToast } = useToastContext();
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [selectedUser, setSelectedUser] = useState<UserRow | null>(null);
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailUnavailable, setDetailUnavailable] = useState(false);
  const [roles, setRoles] = useState<string[]>([]);
  const [selectedRole, setSelectedRole] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<UserRow | null>(null);

  const trimmed = search.trim();
  const searching = trimmed.length >= 2;
  const listQuery = useAdminUsersQuery(
    !isAdmin || searching ? undefined : { limit: PAGE_SIZE, offset },
  );
  const searchQuery = useAdminUsersSearchQuery(isAdmin ? trimmed : '');

  const { users, total } = useMemo(() => {
    if (searching) {
      const data = searchQuery.data;
      return { users: data?.users ?? [], total: data?.total ?? 0 };
    }
    const data = listQuery.data;
    return { users: data?.users ?? [], total: data?.total ?? 0 };
  }, [searching, searchQuery.data, listQuery.data]);

  const activeQuery = searching ? searchQuery : listQuery;
  const isLoading = activeQuery.isLoading;
  const error = activeQuery.error;
  const refetch = activeQuery.refetch;

  const openDetails = async (user: UserRow) => {
    setSelectedUser(user);
    setSelectedRole(user.role);
    setDetail(null);
    setDetailError(null);
    setDetailUnavailable(false);
    setActionError(null);
    setDetailLoading(true);
    try {
      const [detailResult, rolesResult] = await Promise.allSettled([
        getUserDetail(user.id),
        roles.length > 0
          ? Promise.resolve({ roles: roles.map((name) => ({ name })) })
          : listAdminRoles(),
      ]);
      if (detailResult.status === 'fulfilled') {
        setDetail(detailResult.value);
        if (detailResult.value.role) setSelectedRole(detailResult.value.role);
      } else if (isEndpointUnavailable(detailResult.reason)) {
        setDetailUnavailable(true);
      } else {
        setDetailError(
          detailResult.reason instanceof Error
            ? detailResult.reason.message
            : localizeKey(localize, 'com_ui_admin_console_action_error'),
        );
      }
      if (rolesResult.status === 'fulfilled') {
        const names = (rolesResult.value.roles ?? []).map((role) => role.name).filter(Boolean);
        setRoles(names);
      }
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSaveRole = async (user: UserRow) => {
    if (!selectedRole || selectedRole === user.role) return;
    setBusyAction(true);
    setActionError(null);
    try {
      try {
        await updateUser(user.id, { role: selectedRole });
      } catch (err) {
        if (!isEndpointUnavailable(err)) throw err;
        await addRoleMember(selectedRole, user.id);
      }
      showToast({
        message: localizeKey(localize, 'com_ui_admin_users_role_updated'),
        status: 'success',
      });
      await refetch?.();
      setSelectedUser((current) => (current ? { ...current, role: selectedRole } : current));
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : localizeKey(localize, 'com_ui_admin_console_action_error'),
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleSuspend = async (user: UserRow) => {
    setBusyAction(true);
    setActionError(null);
    const nextSuspended = !(detail?.suspended ?? user.suspended ?? false);
    try {
      const updated = await updateUser(user.id, { active: !nextSuspended });
      const suspended = updated.suspended ?? nextSuspended;
      showToast({
        message: localizeKey(
          localize,
          suspended ? 'com_ui_admin_users_disabled' : 'com_ui_admin_users_enabled',
        ),
        status: 'success',
      });
      setDetail((current) => (current ? { ...current, suspended } : current));
      setSelectedUser((current) => (current ? { ...current, suspended } : current));
      await refetch?.();
    } catch (err) {
      setActionError(
        describeActionError(
          err,
          localizeKey(localize, 'com_ui_admin_users_action_unavailable'),
          localize,
        ),
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusyAction(true);
    setActionError(null);
    try {
      await deleteUser(deleteTarget.id);
      showToast({
        message: localizeKey(localize, 'com_ui_admin_users_deleted'),
        status: 'success',
      });
      if (selectedUser?.id === deleteTarget.id) setSelectedUser(null);
      setDeleteTarget(null);
      await refetch?.();
    } catch (err) {
      setDeleteTarget(null);
      setActionError(
        describeActionError(
          err,
          localizeKey(localize, 'com_ui_admin_users_action_unavailable'),
          localize,
        ),
      );
    } finally {
      setBusyAction(false);
    }
  };

  const columns: AdminColumn<TAdminUser>[] = [
    {
      id: 'name',
      header: localize('com_ui_name'),
      cell: (user) => (
        <span className="truncate font-medium text-text-primary">
          {user.name || user.username || user.email}
        </span>
      ),
    },
    {
      id: 'email',
      header: localize('com_auth_email'),
      cell: (user) => <span className="truncate text-text-secondary">{user.email}</span>,
    },
    {
      id: 'role',
      header: localize('com_ui_role'),
      cell: (user) => {
        const row = user as UserRow;
        return (
          <span className="inline-flex flex-wrap items-center gap-1">
            <span className="rounded-md border border-border-light px-1.5 py-0.5 text-xs text-text-secondary">
              {user.role}
            </span>
            {row.suspended && (
              <span className="rounded-md border border-border-light px-1.5 py-0.5 text-xs text-text-secondary">
                {localizeKey(localize, 'com_ui_admin_users_suspended_badge')}
              </span>
            )}
          </span>
        );
      },
    },
    {
      id: 'createdAt',
      header: localize('com_ui_created'),
      cell: (user) => <span className="text-text-secondary">{formatDate(user.createdAt)}</span>,
    },
    {
      id: 'actions',
      header: localizeKey(localize, 'com_ui_admin_users_actions'),
      cell: (user) => {
        const row = user as UserRow;
        const open = selectedUser?.id === row.id;
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-expanded={open}
              onClick={() => void openDetails(row)}
            >
              {localizeKey(localize, 'com_ui_admin_users_details')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busyAction}
              onClick={() => void handleToggleSuspend(row)}
            >
              {row.suspended
                ? localizeKey(localize, 'com_ui_admin_users_enable')
                : localizeKey(localize, 'com_ui_admin_users_disable')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busyAction}
              onClick={() => setDeleteTarget(row)}
            >
              {localizeKey(localize, 'com_ui_admin_users_delete')}
            </Button>
          </div>
        );
      },
    },
  ];

  if (!isAdmin) {
    return <Navigate to="/c/new" replace />;
  }

  const detailFields = detail ?? selectedUser ?? null;

  return (
    <AdminLayout
      title={localize('com_ui_admin_users')}
      description={localize('com_ui_admin_users_search')}
      icon={Users}
      isLoading={isLoading}
      loadingLabel={localize('com_ui_admin_users')}
      error={error != null ? localize('com_ui_admin_users_error') : null}
      onRetry={refetch != null ? () => void refetch() : undefined}
      isEmpty={!isLoading && error == null && users.length === 0}
      empty={<AdminEmptyState description={localize('com_ui_admin_users_empty')} />}
      toolbar={
        <AdminToolbar ariaLabel={localize('com_ui_admin_users')}>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <Label id="admin-users-label" className="text-xs text-text-secondary">
              {localize('com_ui_admin_users')}
            </Label>
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setOffset(0);
              }}
              placeholder={localize('com_ui_admin_users_search')}
              aria-labelledby="admin-users-label"
              className="w-full"
            />
          </div>
        </AdminToolbar>
      }
    >
      <div className="flex flex-col gap-3">
        {actionError != null && (
          <Alert variant="error" role="alert">
            {actionError}
          </Alert>
        )}
        {selectedUser != null && (
          <section
            data-testid="admin-user-detail"
            aria-label={localizeKey(localize, 'com_ui_admin_users_details')}
            className="flex flex-col gap-2 rounded-xl border border-border-light bg-surface-secondary p-3 text-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-text-primary">
                {localizeKey(localize, 'com_ui_admin_users_details')}
              </h3>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setSelectedUser(null)}
              >
                {localizeKey(localize, 'com_ui_admin_users_close')}
              </Button>
            </div>
            {detailLoading ? (
              <div role="status" className="flex items-center gap-2 text-xs text-text-secondary">
                <Spinner className="size-4" aria-hidden="true" />
                {localizeKey(localize, 'com_ui_admin_console_loading')}
              </div>
            ) : (
              <>
                {detailUnavailable && (
                  <p className="text-xs text-text-secondary">
                    {localizeKey(localize, 'com_ui_admin_users_detail_unavailable')}
                  </p>
                )}
                {detailError != null && (
                  <p role="alert" className="text-xs text-text-destructive">
                    {detailError}
                  </p>
                )}
                <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-[minmax(6rem,auto)_1fr]">
                  <dt className="text-text-secondary">ID</dt>
                  <dd className="break-all font-mono text-text-primary">{selectedUser.id}</dd>
                  <dt className="text-text-secondary">{localize('com_ui_name')}</dt>
                  <dd className="text-text-primary">
                    {detailFields?.name || selectedUser.name || '—'}
                  </dd>
                  <dt className="text-text-secondary">{localize('com_auth_email')}</dt>
                  <dd className="text-text-primary">
                    {detailFields?.email || selectedUser.email || '—'}
                  </dd>
                  <dt className="text-text-secondary">{localize('com_ui_role')}</dt>
                  <dd className="text-text-primary">
                    {detailFields?.role || selectedUser.role || '—'}
                  </dd>
                  {detailFields?.provider && (
                    <>
                      <dt className="text-text-secondary">
                        {localizeKey(localize, 'com_ui_admin_users_provider')}
                      </dt>
                      <dd className="text-text-primary">{detailFields.provider}</dd>
                    </>
                  )}
                  <dt className="text-text-secondary">{localize('com_ui_created')}</dt>
                  <dd className="text-text-primary">
                    {formatDate(detailFields?.createdAt ?? selectedUser.createdAt)}
                  </dd>
                </dl>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="min-w-36 flex-1">
                    <Label htmlFor="admin-user-role-select">
                      {localizeKey(localize, 'com_ui_admin_users_role')}
                    </Label>
                    <select
                      id="admin-user-role-select"
                      value={selectedRole}
                      onChange={(event) => setSelectedRole(event.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-border-light bg-surface-primary px-2 text-sm text-text-primary"
                    >
                      {!roles.includes(selectedRole) && selectedRole && (
                        <option value={selectedRole}>{selectedRole}</option>
                      )}
                      {roles.map((roleName) => (
                        <option key={roleName} value={roleName}>
                          {roleName}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busyAction || !selectedRole || selectedRole === selectedUser.role}
                    onClick={() => void handleSaveRole(selectedUser)}
                  >
                    {localizeKey(localize, 'com_ui_admin_users_save_role')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyAction}
                    onClick={() => void handleToggleSuspend(selectedUser)}
                  >
                    {(detail?.suspended ?? selectedUser.suspended)
                      ? localizeKey(localize, 'com_ui_admin_users_enable')
                      : localizeKey(localize, 'com_ui_admin_users_disable')}
                  </Button>
                </div>
              </>
            )}
          </section>
        )}
        <AdminDataTable
          rows={users}
          columns={columns}
          getRowId={(user) => user.id}
          ariaLabel={localize('com_ui_admin_users')}
          pagination={
            !searching && total > PAGE_SIZE
              ? { offset, limit: PAGE_SIZE, total, onOffsetChange: setOffset }
              : undefined
          }
        />
      </div>
      <ConfirmDialog
        open={deleteTarget != null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={deleteTarget?.email ?? ''}
        description={localizeKey(localize, 'com_ui_admin_users_delete_confirm')}
        confirmLabel={localizeKey(localize, 'com_ui_admin_users_delete')}
        destructive
        loading={busyAction}
        onConfirm={() => void handleDelete()}
      />
    </AdminLayout>
  );
}
