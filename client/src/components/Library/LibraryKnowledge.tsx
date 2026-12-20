import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LibraryBig, Pencil, Plus, PowerOff, Search, Trash2, TriangleAlert } from 'lucide-react';
import { Button, Chip, EmptyState, FilterInput, Skeleton, TooltipAnchor } from '@librechat/client';
import type { TKnowledgeCollection } from 'librechat-data-provider';
import {
  isKnowledgeDisabledError,
  useKnowledgeCollectionsEnabledQuery,
  useKnowledgeCollectionsQuery,
} from '~/data-provider';
import { getKnowledgeScopeLabel } from '~/components/Knowledge/KnowledgeCreateDialog';
import KnowledgeCreateDialog from '~/components/Knowledge/KnowledgeCreateDialog';
import KnowledgeDeleteDialog from '~/components/Knowledge/KnowledgeDeleteDialog';
import KnowledgeEditDialog from '~/components/Knowledge/KnowledgeEditDialog';
import { canWriteKnowledgeCollection } from '~/components/Knowledge/state';
import { useAuthContext, useLocalize } from '~/hooks';
import { formatResultCount } from './utils';

interface LibraryKnowledgeProps {
  onCountChange?: (count: number | null) => void;
}

function KnowledgeCardSkeleton() {
  return (
    <div className="grid gap-3 sm:grid-cols-2" aria-hidden="true">
      {Array.from({ length: 4 }, (_, index) => (
        <div
          key={index}
          className="flex min-h-[9rem] flex-col rounded-xl border border-border-light bg-surface-secondary p-4"
        >
          <Skeleton className="h-9 w-9 rounded-lg" />
          <Skeleton className="mt-3 h-5 w-2/3" />
          <Skeleton className="mt-2 h-4 w-full" />
          <Skeleton className="mt-auto h-5 w-32" />
        </div>
      ))}
    </div>
  );
}

function LibraryKnowledgeCard({
  collection,
  canWrite,
  onOpen,
}: {
  collection: TKnowledgeCollection;
  canWrite: boolean;
  onOpen: (collectionId: string) => void;
}) {
  const localize = useLocalize();
  const editButtonRef = useRef<HTMLButtonElement | null>(null);
  const deleteButtonRef = useRef<HTMLButtonElement | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  return (
    <article className="flex min-h-[9rem] flex-col rounded-xl border border-border-light bg-surface-secondary transition-colors duration-150 ease-out hover:bg-surface-hover">
      <button
        type="button"
        className="flex flex-1 flex-col rounded-xl p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring-primary"
        onClick={() => onOpen(collection.id)}
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-tertiary text-text-secondary">
          <LibraryBig className="size-4" aria-hidden="true" />
        </span>
        <span className="mt-3 truncate text-sm font-semibold text-text-primary">
          {collection.name}
        </span>
        {collection.description ? (
          <span className="mt-1 line-clamp-2 text-pretty text-xs leading-relaxed text-text-secondary">
            {collection.description}
          </span>
        ) : null}
      </button>
      <div className="flex items-center justify-between gap-2 px-4 pb-3">
        <span className="flex flex-wrap items-center gap-2 text-xs tabular-nums text-text-secondary">
          <Chip>
            <span className="text-text-secondary">{localize('com_ui_knowledge_scope')}</span>
            {getKnowledgeScopeLabel(collection.scope, localize)}
          </Chip>
          <span>
            {localize('com_ui_knowledge_documents_count', { count: collection.documentCount })}
          </span>
          <span aria-hidden="true">·</span>
          <span>{localize('com_ui_knowledge_chunks_count', { count: collection.chunkCount })}</span>
        </span>
        {canWrite ? (
          <span className="flex shrink-0 items-center gap-0.5">
            <TooltipAnchor
              description={localize('com_ui_knowledge_edit_collection')}
              render={
                <Button
                  ref={editButtonRef}
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={localize('com_ui_knowledge_edit_collection')}
                  onClick={() => setEditOpen(true)}
                >
                  <Pencil className="size-4" aria-hidden="true" />
                </Button>
              }
            />
            <TooltipAnchor
              description={localize('com_ui_knowledge_delete_collection')}
              render={
                <Button
                  ref={deleteButtonRef}
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={localize('com_ui_knowledge_delete_collection')}
                  onClick={() => setDeleteOpen(true)}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </Button>
              }
            />
          </span>
        ) : null}
      </div>
      {canWrite ? (
        <>
          <KnowledgeEditDialog
            open={editOpen}
            onOpenChange={setEditOpen}
            collection={collection}
            triggerRef={editButtonRef}
          />
          <KnowledgeDeleteDialog
            open={deleteOpen}
            onOpenChange={setDeleteOpen}
            collection={collection}
            triggerRef={deleteButtonRef}
          />
        </>
      ) : null}
    </article>
  );
}

export default function LibraryKnowledge({ onCountChange }: LibraryKnowledgeProps) {
  const localize = useLocalize();
  const navigate = useNavigate();
  const { user } = useAuthContext();
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const deferredSearch = useDeferredValue(search);

  const {
    data,
    isLoading,
    isError,
    isFetching,
    error: collectionsError,
    refetch,
  } = useKnowledgeCollectionsQuery();
  const { error: availabilityError } = useKnowledgeCollectionsEnabledQuery();
  const isDisabled =
    isKnowledgeDisabledError(collectionsError) || isKnowledgeDisabledError(availabilityError);

  const collections = useMemo(() => data?.collections ?? [], [data?.collections]);
  const visibleCollections = useMemo(() => {
    const term = deferredSearch.trim().toLowerCase();
    if (!term) {
      return collections;
    }
    return collections.filter(
      (collection) =>
        collection.name.toLowerCase().includes(term) ||
        collection.description?.toLowerCase().includes(term),
    );
  }, [collections, deferredSearch]);

  const total = isDisabled || isError ? null : collections.length;
  useEffect(() => {
    onCountChange?.(total);
  }, [total, onCountChange]);

  const openCollection = (collectionId: string) => {
    navigate(`/knowledge/${collectionId}`);
  };

  const createButton = !isDisabled ? (
    <Button
      type="button"
      variant="default"
      size="sm"
      className="shrink-0 gap-1.5"
      onClick={() => setCreateOpen(true)}
    >
      <Plus className="size-4" aria-hidden="true" />
      {localize('com_ui_knowledge_create_collection')}
    </Button>
  ) : null;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <div role="search" className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <FilterInput
          inputId="library-knowledge-search"
          label={localize('com_ui_knowledge_search')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          containerClassName="min-w-0 flex-1"
          type="search"
        />
        {createButton}
      </div>

      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium text-text-primary">
          {localize('com_ui_knowledge_collections')}
        </h2>
        {!isDisabled && !isLoading && !isError ? (
          <p className="text-sm tabular-nums text-text-secondary">
            {formatResultCount(localize, visibleCollections.length)}
          </p>
        ) : null}
      </div>

      {!isDisabled ? (
        <KnowledgeCreateDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          onCreated={(collection) => {
            setCreateOpen(false);
            openCollection(collection.id);
          }}
        />
      ) : null}

      {isDisabled ? (
        <div role="alert">
          <EmptyState
            icon={PowerOff}
            description={localize('com_ui_knowledge_error_disabled')}
            className="py-12"
          />
        </div>
      ) : null}

      {!isDisabled && isLoading ? (
        <div role="status" aria-live="polite">
          <span className="sr-only">{localize('com_ui_loading')}</span>
          <KnowledgeCardSkeleton />
        </div>
      ) : null}

      {!isDisabled && !isLoading && isError ? (
        <div role="alert">
          <EmptyState
            icon={TriangleAlert}
            description={localize('com_ui_knowledge_error_generic')}
            className="py-12"
            action={
              <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
                {localize('com_ui_retry')}
              </Button>
            }
          />
        </div>
      ) : null}

      {!isDisabled && !isLoading && !isError && collections.length === 0 ? (
        <div role="status">
          <EmptyState
            icon={LibraryBig}
            title={localize('com_ui_knowledge_no_collections')}
            description={localize('com_ui_knowledge_no_collections_description')}
            className="py-12"
            action={createButton}
          />
        </div>
      ) : null}

      {!isDisabled &&
      !isLoading &&
      !isError &&
      collections.length > 0 &&
      visibleCollections.length === 0 ? (
        <div role="status">
          <EmptyState
            icon={Search}
            title={localize('com_ui_knowledge_no_matching_collections')}
            description={localize('com_ui_knowledge_no_matching_collections_description')}
            className="py-12"
          />
        </div>
      ) : null}

      {!isDisabled && !isLoading && !isError && visibleCollections.length > 0 ? (
        <section
          aria-label={localize('com_ui_knowledge_collections')}
          className={isFetching ? 'opacity-60 transition-opacity' : 'transition-opacity'}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {visibleCollections.map((collection) => (
              <LibraryKnowledgeCard
                key={collection.id}
                collection={collection}
                canWrite={canWriteKnowledgeCollection(collection, user?.id)}
                onOpen={openCollection}
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
