import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Permissions, PermissionTypes } from 'librechat-data-provider';
import { NotebookPen, Plus, Search, TriangleAlert } from 'lucide-react';
import { Button, Dropdown, EmptyState, FilterInput, Spinner } from '@librechat/client';
import type { TPromptGroup } from 'librechat-data-provider';
import CreatePromptDialog from '~/components/Prompts/dialogs/CreatePromptDialog';
import PromptGroupSkeleton from '~/components/Prompts/lists/PromptGroupSkeleton';
import ChatGroupItem from '~/components/Prompts/lists/ChatGroupItem';
import { useAuthContext, useHasAccess, useLocalize } from '~/hooks';
import { usePromptGroupsContext } from '~/Providers';
import { formatResultCount } from './utils';

type PromptScope = 'all' | 'mine' | 'shared';

interface LibraryPromptsProps {
  onCountChange?: (count: number | null) => void;
}

function matchesScope(group: TPromptGroup, scope: PromptScope, userId?: string) {
  if (scope === 'all') {
    return true;
  }
  const isShared = group.author !== userId && Boolean(group.authorName);
  return scope === 'shared' ? isShared : !isShared;
}

function matchesSearch(group: TPromptGroup, term: string) {
  if (!term) {
    return true;
  }
  return [group.name, group.oneliner, group.category, group.command, group.productionPrompt?.prompt]
    .filter((value): value is string => typeof value === 'string' && value.length > 0)
    .some((value) => value.toLowerCase().includes(term));
}

export default function LibraryPrompts({ onCountChange }: LibraryPromptsProps) {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const context = usePromptGroupsContext();
  const hasAccess = context?.hasAccess ?? false;
  const promptGroups = useMemo(() => context?.promptGroups ?? [], [context?.promptGroups]);
  const groupsQuery = context?.groupsQuery;
  const hasCreateAccess = useHasAccess({
    permissionType: PermissionTypes.PROMPTS,
    permission: Permissions.CREATE,
  });

  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<PromptScope>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const deferredSearch = useDeferredValue(search);

  const isLoading = hasAccess && groupsQuery?.isLoading === true;
  const isError = hasAccess && groupsQuery?.isError === true;

  const filteredGroups = useMemo(() => {
    const term = deferredSearch.trim().toLowerCase();
    return promptGroups.filter(
      (group) => matchesScope(group, scope, user?.id) && matchesSearch(group, term),
    );
  }, [promptGroups, deferredSearch, scope, user?.id]);

  const total = hasAccess ? promptGroups.length : null;
  useEffect(() => {
    onCountChange?.(total);
  }, [total, onCountChange]);

  const scopeOptions = useMemo(
    () => [
      { value: 'all', label: localize('com_ui_all_proper') },
      { value: 'mine', label: localize('com_ui_my_prompts') },
      { value: 'shared', label: localize('com_ui_shared_prompts') },
    ],
    [localize],
  );

  const createButton = hasCreateAccess ? (
    <Button
      type="button"
      variant="default"
      size="sm"
      className="shrink-0 gap-1.5"
      onClick={() => setCreateOpen(true)}
    >
      <Plus className="size-4" aria-hidden="true" />
      {localize('com_ui_create_prompt')}
    </Button>
  ) : null;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <div role="search" className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <FilterInput
          inputId="library-prompts-search"
          label={localize('com_ui_filter_prompts_name')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          containerClassName="min-w-0 flex-1"
          type="search"
        />
        <div className="flex items-center gap-2">
          <Dropdown
            value={scope}
            onChange={(value) => setScope(value as PromptScope)}
            options={scopeOptions}
            className="min-w-0 flex-1 sm:w-44 sm:flex-none"
            triggerClassName="w-full"
            ariaLabel={localize('com_ui_filter_prompts')}
          />
          {createButton}
        </div>
      </div>

      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium text-text-primary">{localize('com_ui_prompts')}</h2>
        {hasAccess && !isLoading && !isError ? (
          <p className="text-sm tabular-nums text-text-secondary">
            {formatResultCount(localize, filteredGroups.length)}
          </p>
        ) : null}
      </div>

      {hasCreateAccess ? (
        <CreatePromptDialog open={createOpen} onOpenChange={setCreateOpen} />
      ) : null}

      {!hasAccess ? (
        <div role="status">
          <EmptyState
            icon={NotebookPen}
            title={localize('com_ui_prompts')}
            description={localize('com_ui_no_prompts_title')}
            className="py-12"
          />
        </div>
      ) : null}

      {hasAccess && isLoading ? (
        <div role="status" aria-live="polite">
          <span className="sr-only">{localize('com_ui_loading')}</span>
          <PromptGroupSkeleton />
        </div>
      ) : null}

      {hasAccess && !isLoading && isError ? (
        <div role="alert">
          <EmptyState
            icon={TriangleAlert}
            title={localize('com_ui_error')}
            description={localize('com_ui_error_connection')}
            className="py-12"
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void groupsQuery?.refetch?.()}
              >
                {localize('com_ui_retry')}
              </Button>
            }
          />
        </div>
      ) : null}

      {hasAccess && !isLoading && !isError && promptGroups.length === 0 ? (
        <div role="status">
          <EmptyState
            icon={NotebookPen}
            title={localize('com_ui_no_prompts_title')}
            description={localize('com_ui_add_first_prompt')}
            className="py-12"
            action={createButton}
          />
        </div>
      ) : null}

      {hasAccess &&
      !isLoading &&
      !isError &&
      promptGroups.length > 0 &&
      filteredGroups.length === 0 ? (
        <div role="status">
          <EmptyState
            icon={Search}
            title={localize('com_ui_no_results_found')}
            description={localize('com_ui_no_search_results')}
            className="py-12"
          />
        </div>
      ) : null}

      {hasAccess && !isLoading && !isError && filteredGroups.length > 0 ? (
        <section aria-label={localize('com_ui_prompt_groups')} className="flex flex-col gap-2">
          {filteredGroups.map((group, index) => (
            <ChatGroupItem
              key={group._id ?? `${group.name}-${index}`}
              group={group}
              isChatRoute={false}
            />
          ))}
          {context?.nextCursor ? (
            <div className="flex justify-center pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={context.isFetchingNextPage}
                onClick={() => void context.fetchNextPage?.()}
              >
                {context.isFetchingNextPage ? <Spinner className="size-4" /> : null}
                {localize('com_ui_load_more')}
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
