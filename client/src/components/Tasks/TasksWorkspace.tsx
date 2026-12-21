import {
  useCallback,
  useMemo,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useAtom } from 'jotai';
import { CalendarClock, CalendarDays, CheckCircle2, ListTodo, Plus } from 'lucide-react';
import { Alert, Button, ConfirmDialog, EmptyState, Input, Spinner } from '@librechat/client';
import type { Task, TasksTab, UpdateTaskPayload } from './types';
import type { TasksTranslationKey } from './useTasksLocalize';
import type { WorkspaceTab } from '~/components/Workspace';
import {
  useCompleteTaskMutation,
  useCreateTaskMutation,
  useDeleteTaskMutation,
  useGenerateBriefMutation,
  useMarkBriefReadMutation,
  useSnoozeTaskMutation,
  useTasksQuery,
  useTodayBriefQuery,
  useUpdateTaskMutation,
} from './hooks';
import { activeTasksTabAtom, deleteTaskIdAtom, editingTaskIdAtom } from './atoms';
import { WorkspaceShell } from '~/components/Workspace';
import useTasksLocalize from './useTasksLocalize';
import DailyBriefCard from './DailyBriefCard';
import { getBrowserTimezone } from './utils';
import TaskDialog from './TaskDialog';
import TaskItem from './TaskItem';

const EMPTY_KEYS: Record<
  TasksTab,
  { title: TasksTranslationKey; description: TasksTranslationKey }
> = {
  today: {
    title: 'com_ui_tasks_empty_today_title',
    description: 'com_ui_tasks_empty_today_description',
  },
  upcoming: {
    title: 'com_ui_tasks_empty_upcoming_title',
    description: 'com_ui_tasks_empty_upcoming_description',
  },
  all: {
    title: 'com_ui_tasks_empty_all_title',
    description: 'com_ui_tasks_empty_all_description',
  },
  completed: {
    title: 'com_ui_tasks_empty_completed_title',
    description: 'com_ui_tasks_empty_completed_description',
  },
};

export default function TasksWorkspace() {
  const t = useTasksLocalize();
  const timezone = useMemo(() => getBrowserTimezone(), []);
  const [activeTab, setActiveTab] = useAtom(activeTasksTabAtom);
  const [editingTaskId, setEditingTaskId] = useAtom(editingTaskIdAtom);
  const [deleteTaskId, setDeleteTaskId] = useAtom(deleteTaskIdAtom);
  const [quickTitle, setQuickTitle] = useState('');
  const [mutationError, setMutationError] = useState<string | null>(null);

  const tasksQuery = useTasksQuery(activeTab, timezone);
  const briefQuery = useTodayBriefQuery(timezone);
  const tasks = useMemo(() => tasksQuery.data?.tasks ?? [], [tasksQuery.data?.tasks]);
  const brief = briefQuery.data?.brief ?? null;

  const createTask = useCreateTaskMutation();
  const updateTask = useUpdateTaskMutation();
  const deleteTask = useDeleteTaskMutation();
  const completeTask = useCompleteTaskMutation();
  const snoozeTask = useSnoozeTaskMutation();
  const generateBrief = useGenerateBriefMutation();
  const markBriefRead = useMarkBriefReadMutation();

  const editingTask = useMemo(
    () => tasks.find((task) => task.id === editingTaskId) ?? null,
    [tasks, editingTaskId],
  );
  const deletingTask = useMemo(
    () => tasks.find((task) => task.id === deleteTaskId) ?? null,
    [tasks, deleteTaskId],
  );

  const reportError = useCallback(() => {
    setMutationError(t('com_ui_tasks_mutation_error'));
  }, [t]);

  const clearError = useCallback(() => setMutationError(null), []);

  const tabs = useMemo<WorkspaceTab[]>(
    () => [
      {
        id: 'today',
        label: t('com_ui_tasks_tab_today'),
        icon: <CalendarDays className="size-3.5" aria-hidden="true" />,
      },
      {
        id: 'upcoming',
        label: t('com_ui_tasks_tab_upcoming'),
        icon: <CalendarClock className="size-3.5" aria-hidden="true" />,
      },
      {
        id: 'all',
        label: t('com_ui_tasks_tab_all'),
        icon: <ListTodo className="size-3.5" aria-hidden="true" />,
      },
      {
        id: 'completed',
        label: t('com_ui_tasks_tab_completed'),
        icon: <CheckCircle2 className="size-3.5" aria-hidden="true" />,
      },
    ],
    [t],
  );

  const handleTabChange = useCallback(
    (id: string) => {
      if (id === 'today' || id === 'upcoming' || id === 'all' || id === 'completed') {
        setActiveTab(id);
      }
    },
    [setActiveTab],
  );

  const handleTabKeyDown = useCallback((event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.getAttribute('role') !== 'tab') {
      return;
    }
    const tablist = target.closest('[role="tablist"]');
    if (!tablist) {
      return;
    }
    const tabElements = Array.from(tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const currentIndex = tabElements.indexOf(target as HTMLButtonElement);
    if (currentIndex < 0) {
      return;
    }
    let nextIndex: number;
    switch (event.key) {
      case 'ArrowRight':
        nextIndex = (currentIndex + 1) % tabElements.length;
        break;
      case 'ArrowLeft':
        nextIndex = (currentIndex - 1 + tabElements.length) % tabElements.length;
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = tabElements.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    tabElements[nextIndex]?.focus();
    tabElements[nextIndex]?.click();
  }, []);

  const handleQuickAdd = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const title = quickTitle.trim();
      if (title.length === 0) {
        return;
      }
      createTask.mutate(
        { title, timezone },
        {
          onSuccess: () => {
            setQuickTitle('');
            clearError();
          },
          onError: reportError,
        },
      );
    },
    [clearError, createTask, quickTitle, reportError, timezone],
  );

  const handleComplete = useCallback(
    (task: Task) => {
      completeTask.mutate(task.id, { onSuccess: clearError, onError: reportError });
    },
    [clearError, completeTask, reportError],
  );

  const handleSnooze = useCallback(
    (task: Task) => {
      const until = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      snoozeTask.mutate({ id: task.id, until }, { onSuccess: clearError, onError: reportError });
    },
    [clearError, reportError, snoozeTask],
  );

  const handleDeleteConfirm = useCallback(() => {
    if (deleteTaskId == null) {
      return;
    }
    deleteTask.mutate(deleteTaskId, {
      onSuccess: () => {
        setDeleteTaskId(null);
        clearError();
      },
      onError: reportError,
    });
  }, [clearError, deleteTask, deleteTaskId, reportError, setDeleteTaskId]);

  const handleSaveTask = useCallback(
    (payload: UpdateTaskPayload) => {
      if (editingTaskId == null) {
        return;
      }
      updateTask.mutate(
        { id: editingTaskId, payload },
        {
          onSuccess: () => {
            setEditingTaskId(null);
            clearError();
          },
          onError: reportError,
        },
      );
    },
    [clearError, editingTaskId, reportError, setEditingTaskId, updateTask],
  );

  const handleGenerateBrief = useCallback(() => {
    generateBrief.mutate({ timezone }, { onSuccess: clearError, onError: reportError });
  }, [clearError, generateBrief, reportError, timezone]);

  const handleMarkBriefRead = useCallback(() => {
    if (brief == null) {
      return;
    }
    markBriefRead.mutate(brief.id, { onSuccess: clearError, onError: reportError });
  }, [brief, clearError, markBriefRead, reportError]);

  const emptyKeys = EMPTY_KEYS[activeTab];
  const busy =
    completeTask.isLoading || snoozeTask.isLoading || deleteTask.isLoading || updateTask.isLoading;

  let listContent: ReactNode;
  if (tasksQuery.isLoading) {
    listContent = (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-[8rem] items-center justify-center gap-2 rounded-xl border border-border-light bg-surface-primary p-6 text-sm text-text-secondary"
      >
        <Spinner className="size-4" aria-hidden="true" />
        {t('com_ui_tasks_loading')}
      </div>
    );
  } else if (tasksQuery.isError) {
    listContent = (
      <Alert variant="error">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">{t('com_ui_tasks_error')}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void tasksQuery.refetch()}
          >
            {t('com_ui_tasks_retry')}
          </Button>
        </div>
      </Alert>
    );
  } else if (tasks.length === 0) {
    listContent = (
      <EmptyState
        icon={ListTodo}
        title={t(emptyKeys.title)}
        description={t(emptyKeys.description)}
        className="bg-surface-primary py-10"
      />
    );
  } else {
    listContent = (
      <ul className="flex flex-col gap-2">
        {tasks.map((task) => (
          <TaskItem
            key={task.id}
            task={task}
            timezone={timezone}
            busy={busy}
            onEdit={(item) => setEditingTaskId(item.id)}
            onComplete={handleComplete}
            onSnooze={handleSnooze}
            onDelete={(item) => setDeleteTaskId(item.id)}
          />
        ))}
      </ul>
    );
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col" onKeyDown={handleTabKeyDown}>
      <WorkspaceShell
        title={t('com_ui_tasks')}
        description={t('com_ui_tasks_description')}
        icon={<ListTodo className="size-4" aria-hidden="true" />}
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={handleTabChange}
        contentClassName="p-4 sm:p-6"
      >
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
          <form
            onSubmit={handleQuickAdd}
            className="flex flex-col gap-2 rounded-xl border border-border-light bg-surface-primary p-3 sm:flex-row sm:items-center"
          >
            <label htmlFor="tasks-quick-add" className="sr-only">
              {t('com_ui_tasks_quick_add_label')}
            </label>
            <Input
              id="tasks-quick-add"
              value={quickTitle}
              onChange={(event) => setQuickTitle(event.target.value)}
              placeholder={t('com_ui_tasks_quick_add_placeholder')}
              className="flex-1"
            />
            <Button
              type="submit"
              variant="default"
              size="sm"
              disabled={createTask.isLoading || quickTitle.trim().length === 0}
            >
              <Plus className="size-4" aria-hidden="true" />
              {t('com_ui_tasks_add')}
            </Button>
          </form>

          {mutationError != null && (
            <Alert variant="error">
              <span className="text-sm">{mutationError}</span>
            </Alert>
          )}

          <DailyBriefCard
            brief={brief}
            timezone={timezone}
            isLoading={briefQuery.isLoading}
            isError={briefQuery.isError}
            onRetry={() => void briefQuery.refetch()}
            onGenerate={handleGenerateBrief}
            onMarkRead={handleMarkBriefRead}
            isGenerating={generateBrief.isLoading}
            isMarkingRead={markBriefRead.isLoading}
          />

          <section aria-label={t('com_ui_tasks')} className="flex flex-col gap-2">
            {listContent}
          </section>
        </div>
      </WorkspaceShell>

      <TaskDialog
        open={editingTaskId != null && editingTask != null}
        onOpenChange={(open) => {
          if (!open) {
            setEditingTaskId(null);
          }
        }}
        task={editingTask}
        defaultTimezone={timezone}
        isSaving={updateTask.isLoading}
        onSave={handleSaveTask}
      />

      <ConfirmDialog
        open={deleteTaskId != null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTaskId(null);
          }
        }}
        title={t('com_ui_tasks_delete_title')}
        description={t('com_ui_tasks_delete_description', {
          title: deletingTask?.title ?? '',
        })}
        confirmLabel={t('com_ui_tasks_delete_confirm')}
        destructive
        loading={deleteTask.isLoading}
        onConfirm={handleDeleteConfirm}
      />
    </div>
  );
}
