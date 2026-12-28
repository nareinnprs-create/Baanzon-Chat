import { useMemo, useState, useEffect, useCallback } from 'react';
import { matchSorter } from 'match-sorter';
import { Plus, Download } from 'lucide-react';
import { SystemRoles, PermissionTypes, Permissions } from 'librechat-data-provider';
import {
  Button,
  Checkbox,
  Dropdown,
  FilterInput,
  TooltipAnchor,
  OGDialogTrigger,
  useToastContext,
} from '@librechat/client';
import type { TUserMemory } from 'librechat-data-provider';
import {
  useUpdateMemoryPreferencesMutation,
  useMemoriesQuery,
  useGetUserQuery,
} from '~/data-provider';
import { useLocalize, useAuthContext, useHasAccess } from '~/hooks';
import { PanelFooter, PanelContent } from '~/components/ui';
import MemoryCardSkeleton from './MemoryCardSkeleton';
import MemoryCreateDialog from './MemoryCreateDialog';
import { useAuthToken } from '~/hooks/AuthContext';
import MemoryUsageBadge from './MemoryUsageBadge';
import AdminSettings from './AdminSettings';
import MemoryList from './MemoryList';
import { cn } from '~/utils';

/** Partition filter sentinels; any other value is an agent id */
const PARTITION_ALL = 'all';
const PARTITION_PERSONAL = 'personal';
const PROJECT_ALL = 'all';

type MemoryWithProject = TUserMemory & { excludeTemporaryChats?: boolean };

export default function MemoryPanel() {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const token = useAuthToken();
  const { data: userData } = useGetUserQuery();
  const { data: memData, isLoading } = useMemoriesQuery();
  const { showToast } = useToastContext();
  const [searchQuery, setSearchQuery] = useState('');
  const [partitionFilter, setPartitionFilter] = useState(PARTITION_ALL);
  const [projectFilter, setProjectFilter] = useState(PROJECT_ALL);
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [referenceSavedMemories, setReferenceSavedMemories] = useState(true);
  const [excludeTemporaryChats, setExcludeTemporaryChats] = useState(true);
  const [isSavingTempPref, setIsSavingTempPref] = useState(false);

  const updateMemoryPreferencesMutation = useUpdateMemoryPreferencesMutation({
    onSuccess: () => {
      showToast({
        message: localize('com_ui_preferences_updated'),
        status: 'success',
      });
    },
    onError: () => {
      showToast({
        message: localize('com_ui_error_updating_preferences'),
        status: 'error',
      });
      setReferenceSavedMemories((prev) => !prev);
    },
  });

  useEffect(() => {
    if (userData?.personalization?.memories !== undefined) {
      setReferenceSavedMemories(userData.personalization.memories);
    }
  }, [userData?.personalization?.memories]);

  const storedExcludeTemporaryChats = (memData as MemoryWithProject | undefined)
    ?.excludeTemporaryChats;
  useEffect(() => {
    if (typeof storedExcludeTemporaryChats === 'boolean') {
      setExcludeTemporaryChats(storedExcludeTemporaryChats);
    }
  }, [storedExcludeTemporaryChats]);

  const tempExclusionLabelKey = localize('com_ui_memory_exclude_temporary');
  const tempExclusionLabel =
    tempExclusionLabelKey === 'com_ui_memory_exclude_temporary'
      ? 'Exclude from temporary chats'
      : tempExclusionLabelKey;

  const handleTempExclusionToggle = useCallback(
    async (next: boolean) => {
      const previous = excludeTemporaryChats;
      setExcludeTemporaryChats(next);
      setIsSavingTempPref(true);
      try {
        const response = await fetch('/api/memories/preferences', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ excludeTemporaryChats: next }),
        });
        if (!response.ok) {
          throw new Error(`preferences failed (${response.status})`);
        }
        showToast({ message: localize('com_ui_preferences_updated'), status: 'success' });
      } catch {
        setExcludeTemporaryChats(previous);
        showToast({ message: localize('com_ui_error_updating_preferences'), status: 'error' });
      } finally {
        setIsSavingTempPref(false);
      }
    },
    [excludeTemporaryChats, localize, showToast, token],
  );

  const handleMemoryToggle = (checked: boolean) => {
    setReferenceSavedMemories(checked);
    updateMemoryPreferencesMutation.mutate({ memories: checked });
  };

  const hasReadAccess = useHasAccess({
    permissionType: PermissionTypes.MEMORIES,
    permission: Permissions.READ,
  });

  const hasUpdateAccess = useHasAccess({
    permissionType: PermissionTypes.MEMORIES,
    permission: Permissions.UPDATE,
  });

  const hasCreateAccess = useHasAccess({
    permissionType: PermissionTypes.MEMORIES,
    permission: Permissions.CREATE,
  });

  const hasOptOutAccess = useHasAccess({
    permissionType: PermissionTypes.MEMORIES,
    permission: Permissions.OPT_OUT,
  });

  const memories: TUserMemory[] = useMemo(() => memData?.memories ?? [], [memData]);
  const expiringSoon = useMemo(() => memData?.expiringSoon ?? [], [memData]);
  const expiringSoonKey = localize('com_ui_memory_expiring_soon');
  const expiringSoonLabel =
    expiringSoonKey === 'com_ui_memory_expiring_soon' ? 'Expiring soon' : expiringSoonKey;

  /** Data portability: the same JSON `POST /memories` accepts, one click. */
  const handleExport = useCallback(async () => {
    try {
      const response = await fetch('/api/memories/export', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!response.ok) {
        throw new Error(`export failed (${response.status})`);
      }
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `baanzon-memory-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch {
      showToast({ message: localize('com_ui_export_failed'), status: 'error' });
    }
  }, [localize, showToast, token]);

  const partitionOptions = useMemo(() => {
    const agentsById = new Map<string, string>();
    for (const memory of memories) {
      if (memory.agentId != null && !agentsById.has(memory.agentId)) {
        agentsById.set(memory.agentId, memory.agentName ?? memory.agentId);
      }
    }
    if (agentsById.size === 0) {
      return null;
    }
    return [
      { value: PARTITION_ALL, label: localize('com_ui_memories_all') },
      { value: PARTITION_PERSONAL, label: localize('com_ui_memories_personal') },
      ...[...agentsById.entries()].map(([value, label]) => ({ value, label })),
    ];
  }, [memories, localize]);

  /** Falls back to "all" when the selected partition no longer exists
   *  (e.g. the last memory of that agent was deleted), so the panel never
   *  gets stuck filtering on a removed partition. */
  const activePartition = useMemo(() => {
    if (partitionFilter === PARTITION_ALL || partitionFilter === PARTITION_PERSONAL) {
      return partitionFilter;
    }
    return partitionOptions?.some((option) => option.value === partitionFilter)
      ? partitionFilter
      : PARTITION_ALL;
  }, [partitionOptions, partitionFilter]);

  const projectOptions = useMemo(() => {
    const projects = new Set<string>();
    for (const memory of memories) {
      const projectId = memory.metadata?.projectId;
      if (typeof projectId === 'string' && projectId.trim() !== '') {
        projects.add(projectId.trim());
      }
    }
    if (projects.size === 0) {
      return null;
    }
    return [
      { value: PROJECT_ALL, label: localize('com_ui_all_projects') },
      ...[...projects].sort().map((projectId) => ({ value: projectId, label: projectId })),
    ];
  }, [memories, localize]);

  const activeProject = useMemo(() => {
    if (projectFilter === PROJECT_ALL) {
      return PROJECT_ALL;
    }
    return projectOptions?.some((option) => option.value === projectFilter)
      ? projectFilter
      : PROJECT_ALL;
  }, [projectOptions, projectFilter]);

  const filteredMemories = useMemo(() => {
    const partitionMemories =
      activePartition === PARTITION_ALL
        ? memories
        : memories.filter((memory) =>
            activePartition === PARTITION_PERSONAL
              ? memory.agentId == null
              : memory.agentId === activePartition,
          );
    const projectMemories =
      activeProject === PROJECT_ALL
        ? partitionMemories
        : partitionMemories.filter(
            (memory) => memory.metadata?.projectId === activeProject,
          );
    return matchSorter(projectMemories, searchQuery, {
      keys: ['key', 'value'],
    });
  }, [memories, searchQuery, activePartition, activeProject]);

  if (!hasReadAccess) {
    return (
      <div className="flex h-full w-full items-center justify-center p-4">
        <div className="text-center">
          <p className="text-sm text-text-secondary">{localize('com_ui_no_read_access')}</p>
        </div>
      </div>
    );
  }

  const tokenLimit = memData?.tokenLimit ?? null;
  const showUsageBadge = tokenLimit != null;

  return (
    <div
      role="region"
      aria-label={localize('com_ui_memories')}
      className="flex h-full w-full flex-col overflow-hidden pt-2"
    >
      {/* Sticky header: filter, partition, usage + toggle */}
      <div className="shrink-0 space-y-2 px-3 pb-2">
        {/* Header: Filter + Create Button */}
        <div className="flex items-center gap-2">
          <FilterInput
            inputId="memory-search"
            label={localize('com_ui_memories_filter')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            containerClassName="flex-1"
          />
          {hasReadAccess && memories.length > 0 && (
            <TooltipAnchor
              description={localize('com_ui_export_memories')}
              side="bottom"
              render={
                <Button
                  variant="outline"
                  size="icon"
                  className="size-9 shrink-0 bg-transparent"
                  aria-label={localize('com_ui_export_memories')}
                  onClick={() => void handleExport()}
                  data-testid="export-memories"
                >
                  <Download className="size-4" aria-hidden="true" />
                </Button>
              }
            />
          )}
          {hasCreateAccess && (
            <MemoryCreateDialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
              <OGDialogTrigger asChild>
                <TooltipAnchor
                  description={localize('com_ui_create_memory')}
                  side="bottom"
                  render={
                    <Button
                      variant="outline"
                      size="icon"
                      className="size-9 shrink-0 bg-transparent"
                      aria-label={localize('com_ui_create_memory')}
                      onClick={() => setCreateDialogOpen(true)}
                    >
                      <Plus className="size-4" aria-hidden="true" />
                    </Button>
                  }
                />
              </OGDialogTrigger>
            </MemoryCreateDialog>
          )}
        </div>

        {/* Partition filter (only when agent-scoped memories exist) */}
        {partitionOptions && (
          <Dropdown
            value={activePartition}
            onChange={setPartitionFilter}
            options={partitionOptions}
            className="w-full"
            triggerClassName="w-full"
            ariaLabel={localize('com_ui_memories_partition_filter')}
            testId="memory-partition-filter"
          />
        )}

        {/* Project filter (only when project-scoped memories exist) */}
        {projectOptions && (
          <Dropdown
            value={activeProject}
            onChange={setProjectFilter}
            options={projectOptions}
            className="w-full"
            triggerClassName="w-full"
            ariaLabel="Project filter"
            testId="memory-project-filter"
          />
        )}

        {expiringSoon.length > 0 && (
          <section
            aria-label="Expiring soon"
            data-testid="memory-expiring-soon"
            className="rounded-lg border border-border-light bg-surface-secondary px-3 py-2"
          >
            <p className="text-xs font-medium text-text-primary">{expiringSoonLabel}</p>
            <ul className="mt-1 space-y-0.5 text-xs text-text-secondary">
              {expiringSoon.map((item) => (
                <li
                  key={`${item.id ?? item.agentId ?? ''}:${item.key}:${item.expiresAt}`}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="truncate">{item.key || localize('com_ui_memory')}</span>
                  <span className="shrink-0">
                    {new Date(item.expiresAt).toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Controls: Usage Badge + Memory Toggle */}
        {(showUsageBadge || hasOptOutAccess) && (
          <div className="flex items-center justify-between">
            {/* Usage Badge */}
            {showUsageBadge && (
              <MemoryUsageBadge
                percentage={memData?.usagePercentage ?? 0}
                tokenLimit={tokenLimit}
                totalTokens={memData?.totalTokens ?? 0}
              />
            )}

            {/* Memory Toggle */}
            {hasOptOutAccess && (
              <Button
                size="sm"
                variant="outline"
                className={cn(
                  showUsageBadge ? 'ml-auto' : 'w-full',
                  referenceSavedMemories && 'bg-surface-hover hover:bg-surface-hover',
                )}
                onClick={() => handleMemoryToggle(!referenceSavedMemories)}
                aria-label={localize('com_ui_use_memory')}
                aria-pressed={referenceSavedMemories}
                disabled={updateMemoryPreferencesMutation.isLoading}
              >
                <Checkbox
                  checked={referenceSavedMemories}
                  tabIndex={-1}
                  aria-hidden="true"
                  aria-label={localize('com_ui_use_memory')}
                  className="pointer-events-none"
                />
                {localize('com_ui_use_memory')}
              </Button>
            )}
          </div>
        )}

        {/* Temporary chat exclusion toggle */}
        {hasOptOutAccess && (
          <Button
            size="sm"
            variant="outline"
            className={cn(
              'w-full',
              excludeTemporaryChats && 'bg-surface-hover hover:bg-surface-hover',
            )}
            onClick={() => void handleTempExclusionToggle(!excludeTemporaryChats)}
            aria-label={tempExclusionLabel}
            aria-pressed={excludeTemporaryChats}
            disabled={isSavingTempPref}
            data-testid="memory-temp-exclusion-toggle"
          >
            <Checkbox
              checked={excludeTemporaryChats}
              tabIndex={-1}
              aria-hidden="true"
              aria-label={tempExclusionLabel}
              className="pointer-events-none"
            />
            {tempExclusionLabel}
          </Button>
        )}
      </div>

      {/* Only the list scrolls */}
      <PanelContent isLoading={isLoading} skeleton={<MemoryCardSkeleton />} className="px-3 pb-3">
        <MemoryList
          memories={filteredMemories}
          hasUpdateAccess={hasUpdateAccess}
          isFiltered={searchQuery.length > 0}
        />
      </PanelContent>

      {user?.role === SystemRoles.ADMIN && (
        <PanelFooter>
          <AdminSettings />
        </PanelFooter>
      )}
    </div>
  );
}
