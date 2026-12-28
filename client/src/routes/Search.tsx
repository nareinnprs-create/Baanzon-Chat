import { memo, useCallback, useEffect, useMemo, useRef, useState, type FC } from 'react';
import { useAtomValue } from 'jotai';
import throttle from 'lodash/throttle';
import { useRecoilValue } from 'recoil';
import { Link } from 'react-router-dom';
import { Bot, FileText, MessageSquare, Search as SearchIcon } from 'lucide-react';
import { Spinner, useToastContext } from '@librechat/client';
import { List, CellMeasurer, CellMeasurerCache } from 'react-virtualized';
import type { Index, ListRowProps } from 'react-virtualized';
import type { TMessage, TSearchAllRecordType } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { useElementSize, useLocalize, useAuthContext } from '~/hooks';
import SearchMessage from '~/components/Chat/Messages/SearchMessage';
import { useCrossEntitySearch, useMessagesInfiniteQuery } from '~/data-provider';
import { useAgentsMapContext, useFileMapContext } from '~/Providers';
import { fontSizeAtom } from '~/store/fontSize';
import { cn } from '~/utils';
import store from '~/store';

type SearchTab = 'messages' | 'chats' | 'files' | 'agents';

const ENTITY_TYPE_BY_TAB: Partial<Record<SearchTab, TSearchAllRecordType>> = {
  chats: 'conversation',
  files: 'file',
};

const TAB_LABEL_KEYS: Record<Exclude<SearchTab, 'messages'>, TranslationKeys> = {
  chats: 'com_ui_chats',
  files: 'com_ui_files',
  agents: 'com_ui_agents',
};

/** Splits text on case-insensitive query matches and wraps each hit in `<mark>`. */
function HighlightMatch({ text, query }: { text: string; query: string }) {
  const needle = query.trim().toLowerCase();
  if (needle === '') {
    return <>{text}</>;
  }
  const lower = text.toLowerCase();
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  let match = lower.indexOf(needle);
  while (match !== -1) {
    if (match > cursor) {
      parts.push(text.slice(cursor, match));
    }
    parts.push(
      <mark
        key={`${match}-${parts.length}`}
        className="rounded-sm bg-accent-primary/15 px-0.5 text-text-primary"
      >
        {text.slice(match, match + needle.length)}
      </mark>,
    );
    cursor = match + needle.length;
    match = lower.indexOf(needle, cursor);
  }
  if (cursor < text.length) {
    parts.push(text.slice(cursor));
  }
  return <>{parts}</>;
}

type MeasuredCellParent = {
  invalidateCellSizeAfterRender?: (cell: { columnIndex: number; rowIndex: number }) => void;
  recomputeGridSize?: (cell: { columnIndex: number; rowIndex: number }) => void;
};

/** Fixed trailing spacer so the last result clears the bottom gradient/spinner
 *  overlay instead of sitting underneath it. */
const FOOTER_HEIGHT = 64;

/** Virtualized row wrapper that reports its measured height back to the cache.
 *  A ResizeObserver on the content re-measures when a row later grows or shrinks
 *  (a tool/code output expands, a late image loads), so the cached height that
 *  the List now lays out from never goes stale. */
const MeasuredRow: FC<{
  cache: CellMeasurerCache;
  rowKey: string;
  parent: MeasuredCellParent;
  index: number;
  style: React.CSSProperties;
  onResize: (index: number) => void;
  children: React.ReactNode;
}> = memo(({ cache, rowKey, parent, index, style, onResize, children }) => {
  const contentRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = contentRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const height = entries[0]?.contentRect.height ?? 0;
      /** Invalidate whenever the content differs from the height the List is
       *  laying out from — including the first callback, since a cached/fast
       *  image can already be taller than what CellMeasurer recorded at mount. */
      if (height > 0 && Math.abs(height - cache.getHeight(index, 0)) > 1) {
        onResize(index);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [cache, index, onResize]);

  return (
    <CellMeasurer
      cache={cache}
      columnIndex={0}
      key={rowKey}
      parent={parent as ListRowProps['parent']}
      rowIndex={index}
    >
      {({ registerChild }) => (
        <div
          ref={registerChild as React.LegacyRef<HTMLDivElement>}
          style={style}
          data-testid="search-result-row"
        >
          <div ref={contentRef}>{children}</div>
        </div>
      )}
    </CellMeasurer>
  );
});

MeasuredRow.displayName = 'SearchMeasuredRow';

export default function Search() {
  const localize = useLocalize();
  const fileMap = useFileMapContext();
  const agentsMap = useAgentsMapContext();
  const { showToast } = useToastContext();
  const { isAuthenticated } = useAuthContext();
  const search = useRecoilValue(store.search);
  const fontSize = useAtomValue(fontSizeAtom);
  const searchQuery = search.debouncedQuery;
  const [tab, setTab] = useState<SearchTab>('messages');
  const copy = (key: string, fallback: string): string => {
    const value = localize(key as TranslationKeys);
    return value === key ? fallback : value;
  };

  const {
    data: searchMessages,
    isLoading,
    isError,
    fetchNextPage,
    isFetchingNextPage,
    hasNextPage,
    isPreviousData,
  } = useMessagesInfiniteQuery(
    { search: searchQuery || undefined },
    { enabled: isAuthenticated && !!searchQuery, staleTime: 30000, cacheTime: 300000 },
  );

  const crossSearch = useCrossEntitySearch(searchQuery);
  const entityResults = useMemo(() => {
    const records = crossSearch.data?.results ?? [];
    const type = ENTITY_TYPE_BY_TAB[tab];
    return type == null ? [] : records.filter((record) => record.type === type);
  }, [crossSearch.data, tab]);

  const agentResults = useMemo(() => {
    if (tab !== 'agents') {
      return [];
    }
    const needle = searchQuery.trim().toLowerCase();
    if (needle === '') {
      return [];
    }
    return Object.values(agentsMap ?? {}).flatMap((agent) => {
      if (agent == null) {
        return [];
      }
      const haystack = `${agent.name ?? ''} ${agent.description ?? ''}`.toLowerCase();
      return haystack.includes(needle) ? [agent] : [];
    });
  }, [agentsMap, searchQuery, tab]);

  /** Stale-results window: `isTyping` clears the moment the debounce publishes
   *  the new `debouncedQuery`, but `keepPreviousData` keeps the OLD pages mounted
   *  until the new request lands (`isPreviousData`). Both must gate the dimming
   *  and pagination, or the outgoing results look and page like the new search. */
  const showingStale = search.isTyping || isPreviousData;

  const messages = useMemo(
    () =>
      searchMessages?.pages.flatMap((page) =>
        page.messages.map((message) => {
          if (!message.files || !fileMap) {
            return message;
          }
          return {
            ...message,
            files: message.files.map((file) => fileMap[file.file_id ?? ''] ?? file),
          };
        }),
      ) ?? [],
    [fileMap, searchMessages?.pages],
  );

  /** keyMapper reads a ref so the cache is created once and heights stay keyed
   *  to messageId (stable across pagination/reorders), not row index. */
  const itemsRef = useRef<TMessage[]>(messages);
  itemsRef.current = messages;

  const listRef = useRef<List>(null);
  const {
    ref: listContainerRef,
    width: listWidth,
    height: listHeight,
  } = useElementSize<HTMLDivElement>();

  const cache = useMemo(
    () =>
      new CellMeasurerCache({
        fixedWidth: true,
        defaultHeight: 140,
        keyMapper: (index) => itemsRef.current[index]?.messageId ?? `search-row-${index}`,
      }),
    [],
  );

  const recompute = useCallback(
    (clear: boolean) => {
      if (clear) {
        cache.clearAll();
      }
      listRef.current?.recomputeRowHeights(0);
    },
    [cache],
  );

  /** A new query reseeds the list: prior results stay mounted (keepPreviousData)
   *  so the List keeps its old scrollTop — drop measured heights AND scroll back
   *  to the top, or the next search can open mid-list and hide the top matches. */
  useEffect(() => {
    const frameId = requestAnimationFrame(() => {
      recompute(true);
      listRef.current?.scrollToPosition(0);
    });
    return () => cancelAnimationFrame(frameId);
  }, [searchQuery, recompute]);

  /** A font-size change alters every row's height but keeps the user's place. */
  useEffect(() => {
    const frameId = requestAnimationFrame(() => recompute(true));
    return () => cancelAnimationFrame(frameId);
  }, [fontSize, recompute]);

  /** Appending a page keeps existing measures; any other content change at the
   *  same row count (a file preview resolving, a refetch) can alter a row's
   *  rendered height, so drop the stale heights and re-measure. */
  const prevCountRef = useRef(0);
  useEffect(() => {
    const grew = messages.length > prevCountRef.current;
    prevCountRef.current = messages.length;
    const frameId = requestAnimationFrame(() => recompute(!grew));
    return () => cancelAnimationFrame(frameId);
  }, [messages, recompute]);

  /** fixedWidth cache keys heights by row, not width — re-measure on width change. */
  const measuredWidthRef = useRef(0);
  useEffect(() => {
    if (listWidth === 0 || listWidth === measuredWidthRef.current) {
      return;
    }
    measuredWidthRef.current = listWidth;
    const frameId = requestAnimationFrame(() => recompute(true));
    return () => cancelAnimationFrame(frameId);
  }, [listWidth, recompute]);

  /** Row-local size change (tool output expands, image loads): drop that row's
   *  cached height and recompute from it so the layout below stays correct. */
  const invalidateRowHeight = useCallback(
    (index: number) => {
      cache.clear(index, 0);
      listRef.current?.recomputeRowHeights(index);
    },
    [cache],
  );

  /** `trailing: false` so a burst near the bottom can't queue a fetch that fires
   *  after the guard passed; cancel on query change so a pending page can't land
   *  on a new search. */
  const throttledFetchNext = useMemo(
    () => throttle(() => fetchNextPage(), 500, { leading: true, trailing: false }),
    [fetchNextPage],
  );
  useEffect(() => () => throttledFetchNext.cancel(), [throttledFetchNext]);

  const handleRowsRendered = useCallback(
    ({ stopIndex }: { stopIndex: number }) => {
      /** Don't page while the outgoing results are still mounted (typing, or the
       *  new query is still fetching and previous data is shown). */
      if (showingStale || !hasNextPage || isFetchingNextPage) {
        return;
      }
      if (stopIndex >= messages.length - 8) {
        throttledFetchNext();
      }
    },
    [showingStale, hasNextPage, isFetchingNextPage, messages.length, throttledFetchNext],
  );

  const rowRenderer = useCallback(
    ({ index, key, parent, style }: ListRowProps) => {
      const message = messages[index];
      if (!message) {
        /** Trailing spacer row (see FOOTER_HEIGHT). */
        return (
          <div key="search-footer" style={style} data-testid="search-footer" aria-hidden="true" />
        );
      }
      /** react-virtualized's `key` is positional; key by messageId so React
       *  reconciles rows by message, not slot — otherwise a scroll reuses a row
       *  instance for a different result and re-parses/reruns its subtree. */
      const rowKey = message.messageId ?? key;
      return (
        <MeasuredRow
          key={rowKey}
          cache={cache}
          rowKey={rowKey}
          parent={parent as MeasuredCellParent}
          index={index}
          style={style}
          onResize={invalidateRowHeight}
        >
          <SearchMessage message={message} />
        </MeasuredRow>
      );
    },
    [cache, messages, invalidateRowHeight],
  );

  const getRowHeight = useCallback(
    ({ index }: Index) => (index >= messages.length ? FOOTER_HEIGHT : cache.getHeight(index, 0)),
    [cache, messages.length],
  );

  useEffect(() => {
    if (isError && searchQuery) {
      showToast({ message: localize('com_ui_error_connection'), status: 'error' });
    }
  }, [isError, searchQuery, showToast, localize]);

  const resultsCount = messages.length;
  const resultsAnnouncement = useMemo(() => {
    if (resultsCount === 0) {
      return localize('com_ui_nothing_found');
    }
    if (resultsCount === 1) {
      return localize('com_ui_result_found', { count: resultsCount });
    }
    return localize('com_ui_results_found', { count: resultsCount });
  }, [resultsCount, localize]);

  const loadingSpinner = (
    <div className="absolute inset-0 flex items-center justify-center">
      <Spinner className="text-text-primary" />
    </div>
  );

  if (!searchQuery) {
    /** A fresh query is typed but its debounce hasn't fired yet: show loading
     *  rather than a blank route during that first delay. */
    if (search.query && search.isTyping) {
      return loadingSpinner;
    }
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-presentation p-6 text-center">
        <SearchIcon className="size-8 text-text-secondary" aria-hidden="true" />
        <h2 className="text-lg font-medium text-text-primary">
          {localize('com_nav_search_placeholder')}
        </h2>
        <p className="max-w-md text-sm text-text-secondary">
          {localize('com_ui_recall_search')}
        </p>
      </div>
    );
  }

  const tabs: Array<{ id: SearchTab; label: string; Icon: typeof MessageSquare }> = [
    { id: 'messages', label: copy('com_ui_search_tab_messages', 'Messages'), Icon: MessageSquare },
    { id: 'chats', label: localize(TAB_LABEL_KEYS.chats), Icon: MessageSquare },
    { id: 'files', label: localize(TAB_LABEL_KEYS.files), Icon: FileText },
    { id: 'agents', label: localize(TAB_LABEL_KEYS.agents), Icon: Bot },
  ];

  const tabsBar = (
    <div
      role="tablist"
      aria-label={localize('com_ui_search')}
      className="flex flex-wrap items-center gap-1.5 border-b border-border-light px-4 pb-2"
    >
      {tabs.map(({ id, label, Icon }) => {
        const active = tab === id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => setTab(id)}
            className={cn(
              'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
              active
                ? 'border-accent-primary bg-accent-primary text-text-inverted'
                : 'border-border-light bg-surface-primary text-text-secondary hover:bg-surface-hover hover:text-text-primary',
            )}
          >
            <Icon className="size-3.5" aria-hidden="true" />
            {label}
          </button>
        );
      })}
    </div>
  );

  const emptyState = (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="rounded-lg bg-surface-secondary p-6 text-lg text-text-secondary">
        {localize('com_ui_nothing_found')}
      </div>
    </div>
  );

  if (tab !== 'messages') {
    const entityLoading =
      tab !== 'agents' &&
      (crossSearch.isLoading || (crossSearch.isFetching && entityResults.length === 0));
    let entityBody: React.ReactNode;
    if (entityLoading) {
      entityBody = loadingSpinner;
    } else if (tab === 'agents') {
      entityBody =
        agentResults.length === 0 ? (
          emptyState
        ) : (
          <ul className="divide-y divide-border-light">
            {agentResults.map((agent) => (
              <li key={agent.id}>
                <Link
                  to="/agents"
                  className="block rounded-lg px-4 py-3 transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                >
                  <span className="block truncate font-medium text-text-primary">
                    <HighlightMatch text={agent.name ?? agent.id} query={searchQuery} />
                  </span>
                  {agent.description != null && agent.description !== '' && (
                    <span className="mt-0.5 block truncate text-xs text-text-secondary">
                      <HighlightMatch text={agent.description} query={searchQuery} />
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        );
    } else {
      const typeLabel = localize(TAB_LABEL_KEYS[tab]);
      entityBody =
        entityResults.length === 0 ? (
          emptyState
        ) : (
          <ul className="divide-y divide-border-light">
            {entityResults.map((record) => (
              <li key={`${record.type}:${record.id}`}>
                <Link
                  to={record.href}
                  className="block rounded-lg px-4 py-3 transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                >
                  <span className="block truncate font-medium text-text-primary">
                    <HighlightMatch text={record.title ?? record.id} query={searchQuery} />
                  </span>
                  <span className="mt-0.5 block text-xs text-text-secondary">
                    {typeLabel}
                    {record.updatedAt != null
                      ? ` · ${new Date(record.updatedAt).toLocaleString()}`
                      : ''}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        );
    }
    return (
      <div className="relative flex h-full w-full flex-col bg-presentation pt-4">
        {tabsBar}
        <div
          role="tabpanel"
          aria-label={localize(TAB_LABEL_KEYS[tab])}
          className="relative min-h-0 flex-1 overflow-y-auto"
        >
          {entityBody}
        </div>
      </div>
    );
  }

  const hasResults = resultsCount > 0;

  /** Spinner while there is nothing to show AND we're loading or the current
   *  results are stale — `showingStale` covers the case where the previous
   *  search was empty and `keepPreviousData` holds those empty pages during the
   *  new request, which would otherwise flash a false "nothing found". */
  if ((isLoading || showingStale) && !hasResults) {
    return (
      <div className="relative flex h-full w-full flex-col bg-presentation pt-4">
        {tabsBar}
        <div className="relative min-h-0 flex-1">{loadingSpinner}</div>
      </div>
    );
  }

  if (!hasResults) {
    return (
      <div className="relative flex h-full w-full flex-col bg-presentation pt-4">
        <div className="sr-only" role="alert" aria-atomic="true">
          {resultsAnnouncement}
        </div>
        {tabsBar}
        {emptyState}
      </div>
    );
  }

  return (
    <div className="relative flex h-full w-full flex-col bg-presentation pt-4">
      <div className="sr-only" role="alert" aria-atomic="true">
        {resultsAnnouncement}
      </div>
      {tabsBar}
      <div ref={listContainerRef} className="min-h-0 flex-1">
        <List
          ref={listRef}
          width={listWidth}
          height={listHeight}
          deferredMeasurementCache={cache}
          rowCount={resultsCount + 1}
          rowHeight={getRowHeight}
          rowRenderer={rowRenderer}
          onRowsRendered={handleRowsRendered}
          overscanRowCount={10}
          aria-label={localize('com_nav_search_placeholder')}
          className={cn(
            'outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring-primary',
            showingStale && 'opacity-70',
          )}
          style={{ outline: 'none' }}
        />
      </div>
      {isFetchingNextPage && (
        <div className="pointer-events-none absolute bottom-0 left-0 right-0 flex justify-center py-4">
          <Spinner className="text-text-primary" />
        </div>
      )}
      <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-[5%] bg-gradient-to-t from-presentation to-transparent" />
    </div>
  );
}
