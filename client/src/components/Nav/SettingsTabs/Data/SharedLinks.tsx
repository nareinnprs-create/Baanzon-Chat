import { useCallback, useEffect, useState, useMemo, useRef } from 'react';
import { Trans } from 'react-i18next';
import { useRecoilValue } from 'recoil';
import { Link } from 'react-router-dom';
import { ResourceType } from 'librechat-data-provider';
import { TrashIcon, ExternalLink, MessageSquare, Lock, Pencil, Users } from 'lucide-react';
import {
  Label,
  Button,
  Spinner,
  OGDialog,
  useMediaQuery,
  OGDialogTitle,
  TooltipAnchor,
  OGDialogHeader,
  OGDialogDescription,
  OGDialogTrigger,
  OGDialogContent,
  useToastContext,
  OGDialogTemplate,
  VirtualizedDataTable,
} from '@librechat/client';
import type { SharedLinkItem, SharedLinksListParams } from 'librechat-data-provider';
import type { SortingState, Updater } from '@tanstack/react-table';
import type { TableColumn } from '@librechat/client';
import type { TranslationKeys } from '~/hooks';
import {
  useDeleteSharedLinkMutation,
  useSharedLinksQuery,
  useUpdateSharedLinkMutation,
} from '~/data-provider';
import GenericGrantAccessDialog from '~/components/Sharing/GenericGrantAccessDialog';
import UndoToast from '~/components/Sharing/UndoToast';
import { NotificationSeverity } from '~/common';
import { useLocalize } from '~/hooks';
import { formatDate } from '~/utils';
import store from '~/store';

const PAGE_SIZE = 25;
const UNDO_WINDOW_MS = 5000;
const EXPIRY_OPTIONS: ReadonlyArray<{ value: string; labelKey: TranslationKeys }> = [
  { value: 'keep', labelKey: 'com_ui_shared_link_expiry_keep' },
  { value: 'never', labelKey: 'com_ui_shared_link_expiry_never' },
  { value: '24', labelKey: 'com_ui_shared_link_expiry_24h' },
  { value: '168', labelKey: 'com_ui_shared_link_expiry_7d' },
  { value: '720', labelKey: 'com_ui_shared_link_expiry_30d' },
];

const DEFAULT_PARAMS: SharedLinksListParams = {
  pageSize: PAGE_SIZE,
  sortBy: 'createdAt',
  sortDirection: 'desc',
  search: '',
};

type SharedLinkRow = SharedLinkItem & Record<string, unknown>;

export default function SharedLinks() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [isOpen, setIsOpen] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);
  const searchStore = useRecoilValue(store.search);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const isSmallScreen = useMediaQuery('(max-width: 768px)');
  const [deleteRow, setDeleteRow] = useState<SharedLinkItem | null>(null);
  const [queryParams, setQueryParams] = useState<SharedLinksListParams>(DEFAULT_PARAMS);
  const [pendingDelete, setPendingDelete] = useState<SharedLinkItem | null>(null);
  const pendingDeleteRef = useRef<SharedLinkItem | null>(null);
  const deleteTimerRef = useRef<number | null>(null);
  const [editRow, setEditRow] = useState<SharedLinkItem | null>(null);
  const [editExpiry, setEditExpiry] = useState('keep');
  const [editPassword, setEditPassword] = useState('');
  const [editRemovePassword, setEditRemovePassword] = useState(false);

  const { data, fetchNextPage, hasNextPage, isFetchingNextPage, refetch, isLoading, isFetching } =
    useSharedLinksQuery(queryParams, {
      enabled: isOpen,
      staleTime: 0,
      cacheTime: 5 * 60 * 1000,
      refetchOnWindowFocus: false,
      refetchOnMount: false,
    });

  const handleFilterChange = useCallback((value: string) => {
    setQueryParams((prev) => ({
      ...prev,
      search: value.trim(),
    }));
  }, []);

  const getRowId = useCallback((row: SharedLinkRow) => row.shareId, []);

  /** Radix would otherwise seat focus on the search field, flashing its ring every
   *  time the dialog opens. Anchor focus to the content instead: it is a landing
   *  spot rather than a tab stop, so it shows no ring and the first Tab reaches a
   *  real control that does. */
  const handleOpenAutoFocus = useCallback((event: Event) => {
    event.preventDefault();
    contentRef.current?.focus();
  }, []);

  const allLinks = useMemo<SharedLinkRow[]>(() => {
    if (!data?.pages) {
      return [];
    }

    const links = data.pages.flatMap((page) => page.links.filter(Boolean));
    if (pendingDelete == null) {
      return links;
    }
    return links.filter((link) => link.shareId !== pendingDelete.shareId);
  }, [data?.pages, pendingDelete]);

  const sorting = useMemo<SortingState>(
    () => [
      {
        id: queryParams.sortBy,
        desc: queryParams.sortDirection === 'desc',
      },
    ],
    [queryParams.sortBy, queryParams.sortDirection],
  );

  const handleSortingChange = useCallback((updater: Updater<SortingState>) => {
    setQueryParams((prev) => {
      const currentSorting: SortingState = [
        { id: prev.sortBy, desc: prev.sortDirection === 'desc' },
      ];
      const nextSorting = typeof updater === 'function' ? updater(currentSorting) : updater;
      const nextSort = nextSorting[0];

      if (nextSort?.id !== 'title' && nextSort?.id !== 'createdAt') {
        return {
          ...prev,
          sortBy: DEFAULT_PARAMS.sortBy,
          sortDirection: DEFAULT_PARAMS.sortDirection,
        };
      }

      return {
        ...prev,
        sortBy: nextSort.id,
        sortDirection: nextSort.desc ? 'desc' : 'asc',
      };
    });
  }, []);

  const deleteMutation = useDeleteSharedLinkMutation({
    onSuccess: async () => {
      setIsDeleteOpen(false);
      setDeleteRow(null);
      await refetch();
    },
    onError: (error) => {
      console.error('Delete error:', error);
      showToast({
        message: localize('com_ui_share_delete_error'),
        severity: NotificationSeverity.ERROR,
      });
    },
  });
  const deleteMutationRef = useRef(deleteMutation);
  deleteMutationRef.current = deleteMutation;

  const updateMutation = useUpdateSharedLinkMutation({
    onSuccess: async () => {
      setEditRow(null);
      await refetch();
      showToast({
        message: localize('com_ui_shared_link_updated'),
        severity: NotificationSeverity.SUCCESS,
      });
    },
    onError: (error) => {
      console.error('Update shared link error:', error);
      showToast({
        message: localize('com_ui_shared_link_update_error'),
        severity: NotificationSeverity.ERROR,
      });
    },
  });

  const clearDeleteTimer = useCallback(() => {
    if (deleteTimerRef.current != null) {
      window.clearTimeout(deleteTimerRef.current);
      deleteTimerRef.current = null;
    }
  }, []);

  const commitPendingDelete = useCallback(async () => {
    const row = pendingDeleteRef.current;
    if (!row) {
      return;
    }
    pendingDeleteRef.current = null;
    clearDeleteTimer();
    setPendingDelete(null);
    try {
      await deleteMutation.mutateAsync({ shareId: row.shareId });
      showToast({
        message: localize('com_ui_shared_link_delete_success'),
        severity: NotificationSeverity.SUCCESS,
      });
    } catch (error) {
      console.error('Failed to delete shared link:', error);
    }
  }, [clearDeleteTimer, deleteMutation, localize, showToast]);

  const commitPendingDeleteRef = useRef(commitPendingDelete);
  commitPendingDeleteRef.current = commitPendingDelete;

  useEffect(
    () => () => {
      const row = pendingDeleteRef.current;
      if (!row) {
        return;
      }
      pendingDeleteRef.current = null;
      if (deleteTimerRef.current != null) {
        window.clearTimeout(deleteTimerRef.current);
        deleteTimerRef.current = null;
      }
      void deleteMutationRef.current.mutateAsync({ shareId: row.shareId }).catch(() => {});
    },
    [],
  );

  const scheduleDelete = useCallback(
    (row: SharedLinkItem) => {
      if (typeof row.shareId !== 'string' || row.shareId.length === 0) {
        return;
      }
      if (pendingDeleteRef.current != null) {
        void commitPendingDelete();
      }
      pendingDeleteRef.current = row;
      setPendingDelete(row);
      clearDeleteTimer();
      deleteTimerRef.current = window.setTimeout(() => {
        void commitPendingDeleteRef.current();
      }, UNDO_WINDOW_MS);
    },
    [clearDeleteTimer, commitPendingDelete],
  );

  const undoDelete = useCallback(() => {
    pendingDeleteRef.current = null;
    clearDeleteTimer();
    setPendingDelete(null);
    showToast({
      message: localize('com_ui_shared_link_restored'),
      severity: NotificationSeverity.SUCCESS,
    });
  }, [clearDeleteTimer, localize, showToast]);

  const openEdit = useCallback((row: SharedLinkItem) => {
    setEditRow(row);
    setEditExpiry('keep');
    setEditPassword('');
    setEditRemovePassword(false);
  }, []);

  const saveEdit = useCallback(async () => {
    if (!editRow) {
      return;
    }
    const payload: { shareId: string; expiresInHours?: number | null; password?: string | null } = {
      shareId: editRow.shareId,
    };
    if (editExpiry !== 'keep') {
      payload.expiresInHours = editExpiry === 'never' ? null : Number(editExpiry);
    }
    if (editRemovePassword) {
      payload.password = null;
    } else if (editPassword.trim() !== '') {
      payload.password = editPassword;
    }
    try {
      await updateMutation.mutateAsync(payload);
    } catch {
      /* onError shows the toast */
    }
  }, [editExpiry, editPassword, editRemovePassword, editRow, updateMutation]);

  const handleFetchNextPage = useCallback(async () => {
    if (hasNextPage !== true || isFetchingNextPage) {
      return;
    }
    await fetchNextPage();
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

  const confirmDelete = useCallback(() => {
    if (!deleteRow) {
      return;
    }
    const row = deleteRow;
    setIsDeleteOpen(false);
    setDeleteRow(null);
    scheduleDelete(row);
  }, [deleteRow, scheduleDelete]);

  const columns = useMemo<TableColumn<SharedLinkRow, unknown>[]>(
    () => [
      {
        accessorKey: 'title',
        header: localize('com_ui_name'),
        cell: ({ row }) => {
          const { title, shareId } = row.original;
          const link = (
            <Link
              to={`/share/${shareId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center gap-1.5 truncate rounded-sm font-medium text-text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
            >
              <span className="truncate">{title}</span>
              <ExternalLink
                className="size-3.5 flex-shrink-0 text-text-tertiary transition-colors group-hover:text-text-secondary"
                aria-hidden="true"
              />
            </Link>
          );
          return (
            <div className="flex items-center gap-2">
              {title ? <TooltipAnchor description={title} render={link} /> : link}
              {row.original.passwordProtected === true && (
                <Lock
                  className="size-3.5 flex-shrink-0 text-text-tertiary"
                  aria-label={localize('com_ui_share_password')}
                />
              )}
            </div>
          );
        },
        meta: {
          width: 55,
          isRowHeader: true,
        },
      },
      {
        accessorKey: 'viewCount',
        header: localize('com_ui_share_views'),
        enableSorting: false,
        cell: ({ row }) => <span className="tabular-nums">{row.original.viewCount ?? 0}</span>,
        meta: {
          width: 12,
          desktopOnly: true,
        },
      },
      {
        accessorKey: 'createdAt',
        header: localize('com_ui_date'),
        cell: ({ row }) => formatDate(row.original.createdAt?.toString() ?? '', isSmallScreen),
        meta: {
          width: 25,
          desktopOnly: true,
        },
      },
      {
        accessorKey: 'expiredAt',
        header: localize('com_ui_shared_link_expiry_column'),
        enableSorting: false,
        cell: ({ row }) => {
          const expiredAt = row.original.expiredAt;
          if (!expiredAt) {
            return (
              <span className="text-text-secondary">
                {localize('com_ui_shared_link_no_expiry')}
              </span>
            );
          }
          const date = new Date(expiredAt);
          const expired = !Number.isNaN(date.getTime()) && date.getTime() <= Date.now();
          return (
            <span className={expired ? 'text-status-error' : 'text-text-secondary'}>
              {expired
                ? localize('com_ui_shared_link_expired')
                : formatDate(expiredAt, isSmallScreen)}
            </span>
          );
        },
        meta: {
          width: 20,
          desktopOnly: true,
        },
      },
      {
        id: 'actions',
        header: localize('com_assistants_actions'),
        enableSorting: false,
        meta: {
          width: 24,
        },
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <TooltipAnchor
              description={localize('com_ui_open_source_chat_new_tab')}
              render={
                <Button asChild variant="row-action" size="icon-sm">
                  <a
                    href={`/c/${row.original.conversationId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={localize('com_ui_open_source_chat_new_tab_title', {
                      title: row.original.title || localize('com_ui_untitled'),
                    })}
                  >
                    <MessageSquare className="size-4" aria-hidden="true" />
                  </a>
                </Button>
              }
            />
            {row.original._id && (
              <GenericGrantAccessDialog
                resourceType={ResourceType.SHARED_LINK}
                resourceDbId={row.original._id}
                resourceName={row.original.shareId}
              >
                <Button
                  variant="row-action"
                  size="icon-sm"
                  aria-label={localize('com_ui_shared_link_manage_access')}
                  aria-haspopup="dialog"
                >
                  <Users className="size-4" aria-hidden="true" />
                </Button>
              </GenericGrantAccessDialog>
            )}
            <TooltipAnchor
              description={localize('com_ui_shared_link_edit')}
              render={
                <Button
                  variant="row-action"
                  size="icon-sm"
                  onClick={() => openEdit(row.original)}
                  aria-label={localize('com_ui_shared_link_edit')}
                  aria-haspopup="dialog"
                >
                  <Pencil className="size-4" aria-hidden="true" />
                </Button>
              }
            />
            <TooltipAnchor
              description={localize('com_ui_delete_shared_link_heading')}
              render={
                <Button
                  variant="row-action"
                  size="icon-sm"
                  onClick={() => {
                    setDeleteRow(row.original);
                    setIsDeleteOpen(true);
                  }}
                  aria-label={localize('com_ui_delete_shared_link', {
                    title: row.original.title || localize('com_ui_untitled'),
                  })}
                  aria-haspopup="dialog"
                  aria-controls="delete-shared-link-dialog"
                >
                  <TrashIcon className="size-4" aria-hidden="true" />
                </Button>
              }
            />
          </div>
        ),
      },
    ],
    [isSmallScreen, localize, openEdit],
  );

  return (
    <div className="flex items-center justify-between">
      <Label id="shared-links-label">{localize('com_nav_shared_links')}</Label>

      <OGDialog open={isOpen} onOpenChange={setIsOpen}>
        <OGDialogTrigger asChild onClick={() => setIsOpen(true)}>
          <Button aria-labelledby="shared-links-label" variant="outline">
            {localize('com_ui_manage')}
          </Button>
        </OGDialogTrigger>

        <OGDialogContent
          ref={contentRef}
          tabIndex={-1}
          onOpenAutoFocus={handleOpenAutoFocus}
          className="w-11/12 max-w-3xl shadow-2xl focus:outline-none"
        >
          <OGDialogHeader>
            <OGDialogTitle>{localize('com_nav_shared_links')}</OGDialogTitle>
          </OGDialogHeader>
          <VirtualizedDataTable
            columns={columns}
            data={allLinks}
            getRowId={getRowId}
            className="scrollbar-gutter-stable max-h-[60vh] min-h-80"
            hasNextPage={hasNextPage}
            isFetchingNextPage={isFetchingNextPage}
            isFetching={isFetching}
            fetchNextPage={handleFetchNextPage}
            sorting={sorting}
            onSortingChange={handleSortingChange}
            onFilterChange={handleFilterChange}
            filterValue={queryParams.search}
            isLoading={isLoading}
            config={{
              selection: { enableRowSelection: false, showCheckboxes: false },
              skeleton: { count: 6 },
              search: { enableSearch: searchStore.enabled === true, debounce: 300 },
            }}
          />
        </OGDialogContent>
      </OGDialog>
      <OGDialog open={isDeleteOpen} onOpenChange={setIsDeleteOpen}>
        <OGDialogTemplate
          showCloseButton={false}
          title={localize('com_ui_delete_shared_link_heading')}
          className="max-w-[450px]"
          main={
            <>
              <div
                id="delete-shared-link-dialog"
                className="flex w-full flex-col items-center gap-2"
              >
                <div className="grid w-full items-center gap-2">
                  <Label htmlFor="dialog-confirm-delete" className="text-left text-sm font-medium">
                    <Trans
                      i18nKey="com_ui_delete_confirm_strong"
                      values={{ title: deleteRow?.title }}
                      components={{ strong: <strong /> }}
                    />
                  </Label>
                </div>
              </div>
            </>
          }
          selection={{
            selectHandler: confirmDelete,
            selectClasses: `bg-surface-destructive hover:bg-surface-destructive-hover text-text-on-status ${
              deleteMutation.isLoading ? 'cursor-not-allowed opacity-80' : ''
            }`,
            selectText: deleteMutation.isLoading ? <Spinner /> : localize('com_ui_delete'),
          }}
        />
      </OGDialog>

      <OGDialog open={editRow != null} onOpenChange={(open) => !open && setEditRow(null)}>
        <OGDialogContent
          className="w-11/12 max-w-md"
          showCloseButton={false}
          data-testid="shared-link-edit-dialog"
        >
          <OGDialogHeader>
            <OGDialogTitle>{localize('com_ui_shared_link_edit_title')}</OGDialogTitle>
            <OGDialogDescription className="text-sm text-text-secondary">
              {localize('com_ui_shared_link_edit_description')}
            </OGDialogDescription>
          </OGDialogHeader>
          <div className="mt-4 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="shared-link-edit-expiry" className="text-sm font-medium">
                {localize('com_ui_share_expiry')}
              </Label>
              <select
                id="shared-link-edit-expiry"
                value={editExpiry}
                onChange={(event) => setEditExpiry(event.target.value)}
                className="w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              >
                {EXPIRY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {localize(option.labelKey)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="shared-link-edit-password" className="text-sm font-medium">
                {localize('com_ui_shared_link_password')}
              </Label>
              <input
                id="shared-link-edit-password"
                type="password"
                autoComplete="new-password"
                value={editPassword}
                disabled={editRemovePassword}
                onChange={(event) => setEditPassword(event.target.value)}
                placeholder={
                  editRow?.passwordProtected === true
                    ? localize('com_ui_shared_link_password_keep')
                    : localize('com_ui_shared_link_password_placeholder')
                }
                className="w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary disabled:opacity-50"
              />
              {editRow?.passwordProtected === true && (
                <label className="flex items-center gap-2 text-xs text-text-secondary">
                  <input
                    type="checkbox"
                    checked={editRemovePassword}
                    onChange={(event) => setEditRemovePassword(event.target.checked)}
                  />
                  {localize('com_ui_shared_link_password_remove')}
                </label>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditRow(null)}
                disabled={updateMutation.isLoading}
              >
                {localize('com_ui_cancel')}
              </Button>
              <Button
                type="button"
                variant="submit"
                onClick={() => void saveEdit()}
                disabled={updateMutation.isLoading}
                data-testid="shared-link-edit-save"
              >
                {updateMutation.isLoading ? (
                  <Spinner className="size-4" />
                ) : (
                  localize('com_ui_shared_link_save')
                )}
              </Button>
            </div>
          </div>
        </OGDialogContent>
      </OGDialog>

      {pendingDelete != null && (
        <UndoToast
          message={localize('com_ui_shared_link_deleted_undo', {
            title: pendingDelete.title || localize('com_ui_untitled'),
          })}
          undoLabel={localize('com_ui_shared_link_undo')}
          onUndo={undoDelete}
          onDismiss={() => void commitPendingDelete()}
          testId="shared-link-undo-toast"
        />
      )}
    </div>
  );
}
