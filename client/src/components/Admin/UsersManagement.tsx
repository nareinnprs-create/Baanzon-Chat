import { useMemo, useState } from 'react';
import { Users } from 'lucide-react';
import { Input, Label } from '@librechat/client';
import type { TAdminUser } from 'librechat-data-provider';
import type { AdminColumn } from './AdminDataTable';
import { AdminDataTable, AdminEmptyState, AdminLayout, AdminToolbar, useIsAdmin } from './index';
import { useAdminUsersQuery, useAdminUsersSearchQuery } from '~/data-provider/Admin/Users';
import { useLocalize } from '~/hooks';

const PAGE_SIZE = 50;

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString();
}

/**
 * Admin view of every account (`GET /api/admin/users`, offset-paged) with
 * server-side search (`GET /api/admin/users/search?q`). Role management lives
 * with the roles backend; this page is read-only by design for now.
 */
export default function UsersManagement() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);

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
      cell: (user) => (
        <span className="rounded-md border border-border-light px-1.5 py-0.5 text-xs text-text-secondary">
          {user.role}
        </span>
      ),
    },
    {
      id: 'createdAt',
      header: localize('com_ui_created'),
      cell: (user) => <span className="text-text-secondary">{formatDate(user.createdAt)}</span>,
    },
  ];

  if (!isAdmin) {
    return null;
  }

  return (
    <AdminLayout
      title={localize('com_ui_admin_users')}
      description={localize('com_ui_admin_users_search')}
      icon={Users}
      isLoading={isLoading}
      loadingLabel={localize('com_ui_admin_users')}
      error={error != null ? localize('com_ui_admin_users_error') : null}
      onRetry={activeQuery.refetch != null ? () => void activeQuery.refetch() : undefined}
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
    </AdminLayout>
  );
}
