import { Button } from '@librechat/client';
import { CheckCircle2, Circle, Clock, Pencil, Trash2 } from 'lucide-react';
import type { TasksTranslationKey } from './useTasksLocalize';
import type { Task, TaskPriority } from './types';
import useTasksLocalize from './useTasksLocalize';
import { formatTaskDate } from './utils';
import { cn } from '~/utils';

interface TaskItemProps {
  task: Task;
  timezone: string;
  busy?: boolean;
  onEdit: (task: Task) => void;
  onComplete: (task: Task) => void;
  onSnooze: (task: Task) => void;
  onDelete: (task: Task) => void;
}

const PRIORITY_CLASSES: Record<TaskPriority, string> = {
  high: 'border-status-warning-border bg-status-warning-subtle text-status-warning',
  medium: 'border-status-info-border bg-status-info-subtle text-status-info',
  low: 'border-border-light bg-surface-tertiary text-text-secondary',
};

const PRIORITY_KEYS: Record<TaskPriority, TasksTranslationKey> = {
  low: 'com_ui_tasks_priority_low',
  medium: 'com_ui_tasks_priority_medium',
  high: 'com_ui_tasks_priority_high',
};

export default function TaskItem({
  task,
  timezone,
  busy = false,
  onEdit,
  onComplete,
  onSnooze,
  onDelete,
}: TaskItemProps) {
  const t = useTasksLocalize();
  const completed = task.status === 'completed';
  const dueText = formatTaskDate(task.dueAt, task.timezone || timezone);
  const remindText = formatTaskDate(task.remindAt, task.timezone || timezone);
  const repeats = task.recurrence?.frequency != null && task.recurrence.frequency !== 'none';

  return (
    <li
      data-testid="task-item"
      className="flex items-start gap-3 rounded-xl border border-border-light bg-surface-primary p-3 transition-colors hover:bg-surface-secondary"
    >
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="mt-0.5 shrink-0"
        aria-label={t('com_ui_tasks_complete', { title: task.title })}
        aria-pressed={completed}
        disabled={busy || completed}
        onClick={() => onComplete(task)}
      >
        {completed ? (
          <CheckCircle2 className="size-4 text-status-success" aria-hidden="true" />
        ) : (
          <Circle className="size-4" aria-hidden="true" />
        )}
      </Button>

      <div className="min-w-0 flex-1">
        <p
          className={cn(
            'break-words text-sm font-medium text-text-primary',
            completed && 'text-text-secondary line-through',
          )}
        >
          {task.title}
        </p>
        {task.notes != null && task.notes.length > 0 && (
          <p className="mt-1 line-clamp-2 break-words text-xs text-text-secondary">{task.notes}</p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
          <span
            className={cn(
              'rounded-full border px-2 py-0.5 text-[11px] font-medium capitalize',
              PRIORITY_CLASSES[task.priority] ?? PRIORITY_CLASSES.medium,
            )}
          >
            {t(PRIORITY_KEYS[task.priority] ?? PRIORITY_KEYS.medium)}
          </span>
          {dueText.length > 0 && (
            <span className="rounded-full bg-surface-tertiary px-2 py-0.5 text-text-secondary">
              {t('com_ui_tasks_due', { date: dueText })}
            </span>
          )}
          {remindText.length > 0 && (
            <span className="rounded-full bg-surface-tertiary px-2 py-0.5 text-text-secondary">
              {t('com_ui_tasks_remind', { date: remindText })}
            </span>
          )}
          {repeats && (
            <span className="rounded-full bg-surface-tertiary px-2 py-0.5 text-text-secondary">
              {t('com_ui_tasks_recurring')}
            </span>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        {!completed && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t('com_ui_tasks_snooze', { title: task.title })}
            disabled={busy}
            onClick={() => onSnooze(task)}
          >
            <Clock className="size-4" aria-hidden="true" />
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('com_ui_tasks_edit', { title: task.title })}
          disabled={busy}
          onClick={() => onEdit(task)}
        >
          <Pencil className="size-4" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('com_ui_tasks_delete', { title: task.title })}
          disabled={busy}
          onClick={() => onDelete(task)}
        >
          <Trash2 className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </li>
  );
}
