import { useCallback, useId, useMemo, useState } from 'react';
import { useRecoilValue } from 'recoil';
import * as Ariakit from '@ariakit/react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { Constants, QueryKeys } from 'librechat-data-provider';
import {
  Button,
  DropdownPopup,
  TooltipAnchor,
  useMediaQuery,
  useToastContext,
} from '@librechat/client';
import {
  Activity,
  ArrowLeft,
  ArrowUpDown,
  Check,
  CheckCircle2,
  FileText,
  Folder,
  LibraryBig,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import type { ConversationListResponse } from 'librechat-data-provider';
import type { WorkspaceTab } from '~/components/Workspace';
import type { MenuItemProps, RenderProp } from '~/common';
import {
  useConversationsInfiniteQuery,
  useProjectQuery,
  useUpdateProjectMutation,
} from '~/data-provider';
import { canEditProject, toUpdateProjectRequest, type ProjectWithContext } from './projectContext';
import { useLocalize, useNewConvo, useAuthContext } from '~/hooks';
import OpenSidebar from '~/components/Chat/Menus/OpenSidebar';
import { WorkspaceShell } from '~/components/Workspace';
import ProjectInstructions from './ProjectInstructions';
import ProjectDeleteDialog from './ProjectDeleteDialog';
import ProjectEditDialog from './ProjectEditDialog';
import ProjectKnowledge from './ProjectKnowledge';
import ProjectDecisions from './ProjectDecisions';
import { cn, clearMessagesCache } from '~/utils';
import ProjectActivity from './ProjectActivity';
import ProjectChatList from './ProjectChatList';
import { NotificationSeverity } from '~/common';
import ProjectMembers from './ProjectMembers';
import store from '~/store';

type ChatSortField = 'updatedAt' | 'createdAt';
type ProjectTab = 'chats' | 'instructions' | 'knowledge' | 'decisions' | 'members' | 'activity';

function renderSortMenuItem(label: string, isSelected: boolean): RenderProp {
  return function SortMenuItem({ className, ...props }) {
    return (
      <div {...props} className={cn(className, 'justify-between gap-5')}>
        <span className="truncate">{label}</span>
        {isSelected ? (
          <Check className="h-4 w-4 shrink-0 text-text-primary" aria-hidden="true" />
        ) : (
          <span className="h-4 w-4 shrink-0" aria-hidden="true" />
        )}
      </div>
    );
  };
}

export default function ProjectWorkspace() {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showToast } = useToastContext();
  const { projectId = '' } = useParams();
  const [sortBy, setSortBy] = useState<ChatSortField>('updatedAt');
  const [activeTab, setActiveTab] = useState<ProjectTab>('chats');
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const sortMenuId = useId();
  const [isSortMenuOpen, setIsSortMenuOpen] = useState(false);
  const {
    data: projectData,
    isLoading: isProjectLoading,
    isError: isProjectError,
    refetch: refetchProject,
  } = useProjectQuery(projectId);
  const project = projectData as ProjectWithContext | undefined;
  const updateProject = useUpdateProjectMutation();
  const conversation = useRecoilValue(store.conversationByIndex(0));
  const { newConversation } = useNewConvo();
  const activeProjectId = project?._id;
  const canEdit = canEditProject(project, user?.id);
  const isSmallScreen = useMediaQuery('(max-width: 768px)');

  const sortOptions = useMemo(
    () => [
      { value: 'updatedAt' as const, label: localize('com_ui_sort_updated') },
      { value: 'createdAt' as const, label: localize('com_ui_sort_created') },
    ],
    [localize],
  );
  const selectedSortLabel =
    sortOptions.find((option) => option.value === sortBy)?.label ?? localize('com_ui_sort_updated');
  const sortMenuItems = useMemo<MenuItemProps[]>(
    () =>
      sortOptions.map((option) => {
        const isSelected = sortBy === option.value;
        return {
          id: `project-chat-sort-${option.value}`,
          ariaLabel: option.label,
          ariaChecked: isSelected,
          onClick: () => setSortBy(option.value),
          render: renderSortMenuItem(option.label, isSelected),
        };
      }),
    [sortBy, sortOptions],
  );

  const tabs = useMemo<WorkspaceTab[]>(
    () => [
      {
        id: 'chats',
        label: localize('com_ui_chats'),
        icon: <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />,
      },
      {
        id: 'instructions',
        label: localize('com_ui_instructions'),
        icon: <FileText className="h-3.5 w-3.5" aria-hidden="true" />,
      },
      {
        id: 'knowledge',
        label: localize('com_ui_project_knowledge_and_files'),
        icon: <LibraryBig className="h-3.5 w-3.5" aria-hidden="true" />,
      },
      {
        id: 'decisions',
        label: localize('com_ui_project_decisions'),
        icon: <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />,
      },
      {
        id: 'members',
        label: localize('com_ui_project_members'),
        icon: <Users className="h-3.5 w-3.5" aria-hidden="true" />,
      },
      {
        id: 'activity',
        label: localize('com_ui_project_activity'),
        icon: <Activity className="h-3.5 w-3.5" aria-hidden="true" />,
      },
    ],
    [localize],
  );

  const {
    data,
    fetchNextPage,
    isFetchingNextPage,
    isLoading: isConversationsLoading,
  } = useConversationsInfiniteQuery(
    {
      projectId: activeProjectId,
      sortBy,
      sortDirection: 'desc',
    },
    {
      enabled: Boolean(activeProjectId),
      staleTime: 30000,
      cacheTime: 300000,
    },
  );

  const conversations = useMemo(
    () => data?.pages.flatMap((page) => page.conversations) ?? [],
    [data?.pages],
  );

  const hasNextPage = useMemo(() => {
    const pages = data?.pages;
    if (!pages?.length) {
      return false;
    }
    const lastPage: ConversationListResponse = pages[pages.length - 1];
    return lastPage.nextCursor !== null;
  }, [data?.pages]);

  const startProjectChat = useCallback(() => {
    if (!activeProjectId) {
      return;
    }
    clearMessagesCache(queryClient, conversation?.conversationId);
    queryClient.invalidateQueries([QueryKeys.messages]);
    navigate(`/c/${Constants.NEW_CONVO}?projectId=${encodeURIComponent(activeProjectId)}`);
    newConversation({ template: { chatProjectId: activeProjectId } });
  }, [activeProjectId, conversation?.conversationId, navigate, newConversation, queryClient]);

  const togglePinned = useCallback(() => {
    if (!project || !canEdit || updateProject.isLoading) {
      return;
    }
    updateProject.mutate(toUpdateProjectRequest(project._id, { pinned: !project.pinned }), {
      onSuccess: () =>
        showToast({
          message: localize('com_ui_project_pin_updated'),
          severity: NotificationSeverity.SUCCESS,
          showIcon: true,
        }),
      onError: () =>
        showToast({
          message: localize('com_ui_project_pin_error'),
          severity: NotificationSeverity.ERROR,
          showIcon: true,
        }),
    });
  }, [canEdit, localize, project, showToast, updateProject]);

  if (isProjectLoading && !project) {
    return (
      <WorkspaceShell
        title={localize('com_ui_projects')}
        loading={true}
        loadingLabel={localize('com_ui_loading')}
      >
        {null}
      </WorkspaceShell>
    );
  }

  if (isProjectError && !project) {
    return (
      <WorkspaceShell
        title={localize('com_ui_projects')}
        error={localize('com_ui_project_load_error')}
        onRetry={() => void refetchProject()}
      >
        {null}
      </WorkspaceShell>
    );
  }

  if (!project) {
    return (
      <WorkspaceShell
        title={localize('com_ui_project_not_found')}
        empty={true}
        emptyTitle={localize('com_ui_project_not_found')}
        emptyDescription={localize('com_ui_project_not_found_description')}
        emptyIcon={Folder}
        emptyAction={
          <Button type="button" variant="outline" size="sm" onClick={() => navigate('/projects')}>
            {localize('com_ui_all_projects')}
          </Button>
        }
      >
        {null}
      </WorkspaceShell>
    );
  }

  const memberCount = (project.members?.length ?? 0) + 1;
  const isOwner = project.user != null && project.user === user?.id;
  const activeTabLabel = tabs.find((tab) => tab.id === activeTab)?.label ?? '';
  const instructions = project.instructions?.trim() ?? '';

  const actions = (
    <>
      {isSmallScreen ? <OpenSidebar className="size-9 shrink-0" /> : null}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => navigate('/projects')}
        className="-ml-1.5 text-text-secondary hover:text-text-primary"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {localize('com_ui_all_projects')}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={
          project.pinned ? localize('com_ui_project_unpin') : localize('com_ui_project_pin')
        }
        aria-pressed={Boolean(project.pinned)}
        disabled={!canEdit || updateProject.isLoading}
        onClick={togglePinned}
        className={cn(
          'size-8 shrink-0 text-text-secondary hover:text-text-primary',
          project.pinned && 'text-text-primary',
        )}
      >
        {project.pinned ? (
          <PinOff className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Pin className="h-4 w-4" aria-hidden="true" />
        )}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => setActiveTab('members')}
        aria-label={localize('com_ui_project_members_count', { count: memberCount })}
        className="text-text-secondary hover:text-text-primary"
      >
        <Users className="h-4 w-4" aria-hidden="true" />
        <span className="tabular-nums">{memberCount}</span>
      </Button>
      <Button
        type="button"
        variant="default"
        size="sm"
        onClick={startProjectChat}
        aria-label={localize('com_ui_new_chat_in_project', { name: project.name })}
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
        <span className="hidden sm:inline">{localize('com_ui_new_chat')}</span>
      </Button>
      <TooltipAnchor
        description={localize('com_ui_edit_project')}
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 shrink-0 text-text-secondary hover:text-text-primary"
            aria-label={localize('com_ui_edit_project')}
            disabled={!canEdit}
            onClick={() => setIsEditOpen(true)}
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </Button>
        }
      />
      <TooltipAnchor
        description={localize('com_ui_delete_project_action')}
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 shrink-0 text-text-secondary hover:text-text-destructive"
            aria-label={localize('com_ui_delete_project_action')}
            disabled={!isOwner}
            onClick={() => setIsDeleteOpen(true)}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </Button>
        }
      />
    </>
  );

  return (
    <>
      <WorkspaceShell
        title={project.name}
        description={project.description || undefined}
        icon={<Folder className="h-5 w-5" aria-hidden="true" />}
        actions={actions}
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={(id) => setActiveTab(id as ProjectTab)}
      >
        <div
          role="tabpanel"
          aria-label={activeTabLabel}
          className="mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 sm:p-6"
        >
          {activeTab === 'chats' ? (
            <>
              <section
                aria-labelledby="project-instructions-summary-heading"
                className="rounded-2xl border border-border-light bg-surface-secondary p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2
                      id="project-instructions-summary-heading"
                      className="text-sm font-semibold tracking-tight text-text-primary"
                    >
                      {localize('com_ui_project_instructions')}
                    </h2>
                    <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
                      {localize('com_ui_project_instructions_description')}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setActiveTab('instructions')}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    {instructions ? localize('com_ui_edit') : localize('com_ui_add')}
                  </Button>
                </div>
                <p className="mt-3 line-clamp-4 whitespace-pre-wrap text-sm leading-relaxed text-text-primary">
                  {instructions || localize('com_ui_project_instructions_empty')}
                </p>
              </section>

              <section
                className="flex min-h-0 flex-1 flex-col"
                aria-labelledby="project-chats-heading"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <h2
                    id="project-chats-heading"
                    className="flex items-baseline gap-2 text-sm font-semibold tracking-tight text-text-primary"
                  >
                    {localize('com_ui_chats')}
                    <span className="text-xs font-normal tabular-nums text-text-secondary">
                      {project.conversationCount ?? conversations.length}
                    </span>
                  </h2>
                  <DropdownPopup
                    portal={true}
                    focusLoop={true}
                    unmountOnHide={true}
                    menuId={sortMenuId}
                    isOpen={isSortMenuOpen}
                    setIsOpen={setIsSortMenuOpen}
                    className="z-[125] min-w-44"
                    trigger={
                      <Ariakit.MenuButton
                        aria-label={localize('com_ui_sort_chats_by')}
                        className={cn(
                          'inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-sm font-medium text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary',
                          isSortMenuOpen && 'bg-surface-hover text-text-primary',
                        )}
                      >
                        <ArrowUpDown className="h-4 w-4" aria-hidden="true" />
                        {selectedSortLabel}
                      </Ariakit.MenuButton>
                    }
                    items={sortMenuItems}
                  />
                </div>
                <ProjectChatList
                  conversations={conversations}
                  isLoading={isConversationsLoading}
                  isFetchingNextPage={isFetchingNextPage}
                  hasNextPage={hasNextPage}
                  sortBy={sortBy}
                  emptyLabel={localize('com_ui_no_project_chats')}
                  loadMore={() => fetchNextPage()}
                />
              </section>
            </>
          ) : null}

          {activeTab === 'instructions' ? (
            <ProjectInstructions
              projectId={project._id}
              instructions={project.instructions}
              canEdit={canEdit}
            />
          ) : null}

          {activeTab === 'knowledge' ? (
            <ProjectKnowledge
              projectId={project._id}
              knowledgeCollectionIds={project.knowledgeCollectionIds}
              fileIds={project.fileIds}
              canEdit={canEdit}
            />
          ) : null}

          {activeTab === 'decisions' ? (
            <ProjectDecisions
              projectId={project._id}
              decisions={project.decisions}
              canEdit={canEdit}
            />
          ) : null}

          {activeTab === 'members' ? (
            <ProjectMembers projectId={project._id} isOwner={isOwner} />
          ) : null}

          {activeTab === 'activity' ? <ProjectActivity project={project} /> : null}
        </div>
      </WorkspaceShell>
      <ProjectEditDialog open={isEditOpen} onOpenChange={setIsEditOpen} project={project} />
      <ProjectDeleteDialog open={isDeleteOpen} onOpenChange={setIsDeleteOpen} project={project} />
    </>
  );
}
