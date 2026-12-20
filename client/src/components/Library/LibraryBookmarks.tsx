import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Button, EmptyState, FilterInput } from '@librechat/client';
import { Bookmark, Plus, Search, TriangleAlert } from 'lucide-react';
import { Permissions, PermissionTypes } from 'librechat-data-provider';
import type { TConversationTag } from 'librechat-data-provider';
import BookmarkCardSkeleton from '~/components/SidePanel/Bookmarks/BookmarkCardSkeleton';
import DeleteBookmarkButton from '~/components/Bookmarks/DeleteBookmarkButton';
import BookmarkEditDialog from '~/components/Bookmarks/BookmarkEditDialog';
import EditBookmarkButton from '~/components/Bookmarks/EditBookmarkButton';
import { useConversationTagsQuery } from '~/data-provider';
import { useHasAccess, useLocalize } from '~/hooks';
import { formatResultCount } from './utils';

interface LibraryBookmarksProps {
  onCountChange?: (count: number | null) => void;
}

function sortBookmarks(bookmarks: TConversationTag[]) {
  const seen = new Set<string>();
  return bookmarks
    .filter((bookmark) => {
      const key = bookmark._id ?? bookmark.tag;
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.position - b.position);
}

export default function LibraryBookmarks({ onCountChange }: LibraryBookmarksProps) {
  const localize = useLocalize();
  const hasAccess = useHasAccess({
    permissionType: PermissionTypes.BOOKMARKS,
    permission: Permissions.USE,
  });
  const { data, isLoading, isError, refetch } = useConversationTagsQuery({ enabled: hasAccess });
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const deferredSearch = useDeferredValue(search);

  const bookmarks = useMemo(() => sortBookmarks(data ?? []), [data]);
  const filteredBookmarks = useMemo(() => {
    const term = deferredSearch.trim().toLowerCase();
    if (!term) {
      return bookmarks;
    }
    return bookmarks.filter(
      (bookmark) =>
        bookmark.tag.toLowerCase().includes(term) ||
        bookmark.description?.toLowerCase().includes(term),
    );
  }, [bookmarks, deferredSearch]);

  const total = hasAccess ? bookmarks.length : null;
  useEffect(() => {
    onCountChange?.(total);
  }, [total, onCountChange]);

  const showLoading = hasAccess && isLoading;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <div role="search" className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <FilterInput
          inputId="library-bookmarks-search"
          label={localize('com_ui_bookmarks_filter')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          containerClassName="min-w-0 flex-1"
          type="search"
        />
        {hasAccess ? (
          <Button
            type="button"
            variant="default"
            size="sm"
            className="shrink-0 gap-1.5"
            onClick={() => setCreateOpen(true)}
          >
            <Plus className="size-4" aria-hidden="true" />
            {localize('com_ui_bookmarks_new')}
          </Button>
        ) : null}
      </div>

      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium text-text-primary">{localize('com_ui_bookmarks')}</h2>
        {hasAccess && !showLoading && !isError ? (
          <p className="text-sm tabular-nums text-text-secondary">
            {formatResultCount(localize, filteredBookmarks.length)}
          </p>
        ) : null}
      </div>

      {hasAccess ? (
        <BookmarkEditDialog context="LibraryBookmarks" open={createOpen} setOpen={setCreateOpen} />
      ) : null}

      {!hasAccess ? (
        <div role="status">
          <EmptyState
            icon={Bookmark}
            title={localize('com_ui_no_bookmarks_title')}
            description={localize('com_ui_add_first_bookmark')}
            className="py-12"
          />
        </div>
      ) : null}

      {showLoading ? (
        <div role="status" aria-live="polite">
          <span className="sr-only">{localize('com_ui_loading')}</span>
          <BookmarkCardSkeleton />
        </div>
      ) : null}

      {hasAccess && !showLoading && isError ? (
        <div role="alert">
          <EmptyState
            icon={TriangleAlert}
            title={localize('com_ui_error')}
            description={localize('com_ui_error_connection')}
            className="py-12"
            action={
              <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
                {localize('com_ui_retry')}
              </Button>
            }
          />
        </div>
      ) : null}

      {hasAccess && !showLoading && !isError && bookmarks.length === 0 ? (
        <div role="status">
          <EmptyState
            icon={Bookmark}
            title={localize('com_ui_no_bookmarks_title')}
            description={localize('com_ui_add_first_bookmark')}
            className="py-12"
            action={
              <Button
                type="button"
                variant="default"
                size="sm"
                className="gap-1.5"
                onClick={() => setCreateOpen(true)}
              >
                <Plus className="size-4" aria-hidden="true" />
                {localize('com_ui_bookmarks_new')}
              </Button>
            }
          />
        </div>
      ) : null}

      {hasAccess &&
      !showLoading &&
      !isError &&
      bookmarks.length > 0 &&
      filteredBookmarks.length === 0 ? (
        <div role="status">
          <EmptyState
            icon={Search}
            title={localize('com_ui_no_results_found')}
            description={localize('com_ui_no_bookmarks_match')}
            className="py-12"
          />
        </div>
      ) : null}

      {hasAccess && !showLoading && !isError && filteredBookmarks.length > 0 ? (
        <div role="list" aria-label={localize('com_ui_bookmarks')} className="flex flex-col gap-2">
          {filteredBookmarks.map((bookmark) => (
            <div
              key={bookmark._id ?? bookmark.tag}
              role="listitem"
              className="flex items-start gap-3 rounded-xl border border-border-light bg-surface-secondary px-4 py-3 transition-colors hover:bg-surface-hover"
            >
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-tertiary text-text-secondary">
                <Bookmark className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-semibold text-text-primary">
                    {bookmark.tag}
                  </span>
                  <span
                    className="shrink-0 rounded-full bg-surface-tertiary px-2 py-0.5 text-xs tabular-nums text-text-secondary"
                    title={`${bookmark.count} ${localize(
                      bookmark.count === 1 ? 'com_ui_conversation' : 'com_ui_conversations',
                    )}`}
                  >
                    {bookmark.count}
                  </span>
                </div>
                {bookmark.description ? (
                  <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-text-secondary">
                    {bookmark.description}
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <EditBookmarkButton bookmark={bookmark} />
                <DeleteBookmarkButton bookmark={bookmark.tag} />
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
