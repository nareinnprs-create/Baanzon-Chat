import { useEffect, useId, useState, type FormEvent } from 'react';
import {
  Button,
  Checkbox,
  FieldMessage,
  Input,
  Label,
  OGDialog,
  OGDialogTemplate,
  Spinner,
  Textarea,
} from '@librechat/client';
import type {
  Task,
  TaskPriority,
  TaskRecurrence,
  TaskRecurrenceFrequency,
  UpdateTaskPayload,
} from './types';
import type { TasksTranslationKey } from './useTasksLocalize';
import { fromDateTimeLocal, toDateTimeLocal } from './utils';
import useTasksLocalize from './useTasksLocalize';

interface TaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: Task | null;
  defaultTimezone: string;
  isSaving?: boolean;
  onSave: (payload: UpdateTaskPayload) => void;
}

const FREQUENCY_KEYS: Record<TaskRecurrenceFrequency, TasksTranslationKey> = {
  none: 'com_ui_tasks_recurrence_none',
  daily: 'com_ui_tasks_recurrence_daily',
  weekly: 'com_ui_tasks_recurrence_weekly',
  monthly: 'com_ui_tasks_recurrence_monthly',
  custom: 'com_ui_tasks_recurrence_custom',
};

const PRIORITY_KEYS: Record<TaskPriority, TasksTranslationKey> = {
  low: 'com_ui_tasks_priority_low',
  medium: 'com_ui_tasks_priority_medium',
  high: 'com_ui_tasks_priority_high',
};

const DAY_KEYS: TasksTranslationKey[] = [
  'com_ui_tasks_day_sun',
  'com_ui_tasks_day_mon',
  'com_ui_tasks_day_tue',
  'com_ui_tasks_day_wed',
  'com_ui_tasks_day_thu',
  'com_ui_tasks_day_fri',
  'com_ui_tasks_day_sat',
];

const SELECT_CLASS =
  'h-9 w-full rounded-lg border border-border-medium bg-transparent px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary';

const FORM_ID = 'task-edit-form';

export default function TaskDialog({
  open,
  onOpenChange,
  task,
  defaultTimezone,
  isSaving = false,
  onSave,
}: TaskDialogProps) {
  const t = useTasksLocalize();
  const titleId = useId();
  const notesId = useId();
  const dueId = useId();
  const remindId = useId();
  const priorityId = useId();
  const recurrenceId = useId();
  const intervalId = useId();
  const dayOfMonthId = useId();
  const rruleId = useId();
  const timezoneId = useId();

  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [due, setDue] = useState('');
  const [remind, setRemind] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [frequency, setFrequency] = useState<TaskRecurrenceFrequency>('none');
  const [interval, setInterval] = useState('1');
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([]);
  const [dayOfMonth, setDayOfMonth] = useState('1');
  const [rrule, setRrule] = useState('FREQ=WEEKLY;BYDAY=MO');
  const [timezone, setTimezone] = useState(defaultTimezone);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [rruleError, setRruleError] = useState<string | null>(null);
  const [timezoneError, setTimezoneError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setTitle(task?.title ?? '');
    setNotes(task?.notes ?? '');
    setDue(toDateTimeLocal(task?.dueAt));
    setRemind(toDateTimeLocal(task?.remindAt));
    setPriority(task?.priority ?? 'medium');
    const recurrence = task?.recurrence;
    setFrequency(recurrence?.frequency ?? 'none');
    setInterval(String(recurrence?.interval ?? 1));
    setDaysOfWeek(recurrence?.daysOfWeek ?? []);
    setDayOfMonth(String(recurrence?.dayOfMonth ?? 1));
    setRrule(recurrence?.rrule ?? 'FREQ=WEEKLY;BYDAY=MO');
    setTimezone(task?.timezone ?? defaultTimezone);
    setTitleError(null);
    setRruleError(null);
    setTimezoneError(null);
  }, [open, task, defaultTimezone]);

  const buildRecurrence = (): TaskRecurrence => {
    if (frequency === 'none') {
      return { frequency: 'none' };
    }
    const parsedInterval = Number.parseInt(interval, 10);
    const safeInterval =
      Number.isFinite(parsedInterval) && parsedInterval >= 1 && parsedInterval <= 365
        ? parsedInterval
        : 1;
    const recurrence: TaskRecurrence = { frequency, interval: safeInterval };
    if (frequency === 'weekly') {
      recurrence.daysOfWeek = daysOfWeek;
    }
    if (frequency === 'monthly') {
      const parsedDay = Number.parseInt(dayOfMonth, 10);
      recurrence.dayOfMonth =
        Number.isFinite(parsedDay) && parsedDay >= 1 && parsedDay <= 31 ? parsedDay : 1;
    }
    if (frequency === 'custom') {
      recurrence.rrule = rrule.trim();
    }
    return recurrence;
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedTimezone = timezone.trim();
    const trimmedRule = rrule.trim();
    let valid = true;
    if (trimmedTitle.length === 0) {
      setTitleError(t('com_ui_tasks_title_required'));
      valid = false;
    } else {
      setTitleError(null);
    }
    if (trimmedTimezone.length === 0) {
      setTimezoneError(t('com_ui_tasks_timezone_required'));
      valid = false;
    } else {
      setTimezoneError(null);
    }
    if (frequency === 'custom' && trimmedRule.length === 0) {
      setRruleError(t('com_ui_tasks_rrule_required'));
      valid = false;
    } else {
      setRruleError(null);
    }
    if (!valid) {
      return;
    }
    onSave({
      title: trimmedTitle,
      notes: notes.trim().length > 0 ? notes.trim() : null,
      dueAt: fromDateTimeLocal(due),
      remindAt: fromDateTimeLocal(remind),
      priority,
      recurrence: buildRecurrence(),
      timezone: trimmedTimezone,
    });
  };

  const toggleDay = (day: number, checked: boolean) => {
    setDaysOfWeek((previous) => {
      if (checked) {
        return previous.includes(day) ? previous : [...previous, day].sort((a, b) => a - b);
      }
      return previous.filter((value) => value !== day);
    });
  };

  return (
    <OGDialog open={open} onOpenChange={onOpenChange}>
      <OGDialogTemplate
        title={t('com_ui_tasks_dialog_edit_title')}
        showCloseButton={false}
        className="w-11/12 max-w-2xl"
        main={
          <form
            id={FORM_ID}
            onSubmit={handleSubmit}
            className="max-h-[70dvh] space-y-4 overflow-y-auto px-6 py-2"
          >
            <div className="space-y-1.5">
              <Label htmlFor={titleId} className="text-sm font-medium text-text-primary">
                {t('com_ui_tasks_title_label')}
              </Label>
              <Input
                id={titleId}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={t('com_ui_tasks_title_placeholder')}
                aria-invalid={titleError != null}
                aria-describedby={`${titleId}-message`}
              />
              <FieldMessage id={`${titleId}-message`} message={titleError ?? undefined} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={notesId} className="text-sm font-medium text-text-primary">
                {t('com_ui_tasks_notes_label')}
              </Label>
              <Textarea
                id={notesId}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder={t('com_ui_tasks_notes_placeholder')}
                rows={3}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={dueId} className="text-sm font-medium text-text-primary">
                  {t('com_ui_tasks_due_label')}
                </Label>
                <Input
                  id={dueId}
                  type="datetime-local"
                  value={due}
                  onChange={(event) => setDue(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={remindId} className="text-sm font-medium text-text-primary">
                  {t('com_ui_tasks_remind_label')}
                </Label>
                <Input
                  id={remindId}
                  type="datetime-local"
                  value={remind}
                  onChange={(event) => setRemind(event.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={priorityId} className="text-sm font-medium text-text-primary">
                  {t('com_ui_tasks_priority_label')}
                </Label>
                <select
                  id={priorityId}
                  className={SELECT_CLASS}
                  value={priority}
                  onChange={(event) => setPriority(event.target.value as TaskPriority)}
                >
                  {(['low', 'medium', 'high'] as TaskPriority[]).map((value) => (
                    <option key={value} value={value}>
                      {t(PRIORITY_KEYS[value])}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={recurrenceId} className="text-sm font-medium text-text-primary">
                  {t('com_ui_tasks_recurrence_label')}
                </Label>
                <select
                  id={recurrenceId}
                  className={SELECT_CLASS}
                  value={frequency}
                  onChange={(event) => setFrequency(event.target.value as TaskRecurrenceFrequency)}
                >
                  {(
                    ['none', 'daily', 'weekly', 'monthly', 'custom'] as TaskRecurrenceFrequency[]
                  ).map((value) => (
                    <option key={value} value={value}>
                      {t(FREQUENCY_KEYS[value])}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {frequency !== 'none' && (
              <div className="space-y-3 rounded-lg border border-border-light bg-surface-secondary p-3">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor={intervalId} className="text-sm font-medium text-text-primary">
                      {t('com_ui_tasks_interval_label')}
                    </Label>
                    <Input
                      id={intervalId}
                      type="number"
                      min={1}
                      max={365}
                      value={interval}
                      onChange={(event) => setInterval(event.target.value)}
                    />
                  </div>
                  {frequency === 'monthly' && (
                    <div className="space-y-1.5">
                      <Label
                        htmlFor={dayOfMonthId}
                        className="text-sm font-medium text-text-primary"
                      >
                        {t('com_ui_tasks_month_day_label')}
                      </Label>
                      <Input
                        id={dayOfMonthId}
                        type="number"
                        min={1}
                        max={31}
                        value={dayOfMonth}
                        onChange={(event) => setDayOfMonth(event.target.value)}
                      />
                    </div>
                  )}
                </div>

                {frequency === 'weekly' && (
                  <div className="space-y-1.5">
                    <span className="text-sm font-medium text-text-primary">
                      {t('com_ui_tasks_days_label')}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {DAY_KEYS.map((key, day) => (
                        <label
                          key={key}
                          className="flex items-center gap-1.5 rounded-md border border-border-light bg-surface-primary px-2 py-1 text-xs text-text-primary"
                        >
                          <Checkbox
                            aria-label={t(key)}
                            checked={daysOfWeek.includes(day)}
                            onCheckedChange={(checked) => toggleDay(day, checked === true)}
                          />
                          <span>{t(key)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {frequency === 'custom' && (
                  <div className="space-y-1.5">
                    <Label htmlFor={rruleId} className="text-sm font-medium text-text-primary">
                      {t('com_ui_tasks_rrule_label')}
                    </Label>
                    <Input
                      id={rruleId}
                      value={rrule}
                      onChange={(event) => setRrule(event.target.value)}
                      placeholder={t('com_ui_tasks_rrule_placeholder')}
                      aria-invalid={rruleError != null}
                      aria-describedby={`${rruleId}-message`}
                    />
                    <FieldMessage id={`${rruleId}-message`} message={rruleError ?? undefined} />
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor={timezoneId} className="text-sm font-medium text-text-primary">
                {t('com_ui_tasks_timezone_label')}
              </Label>
              <Input
                id={timezoneId}
                value={timezone}
                onChange={(event) => setTimezone(event.target.value)}
                placeholder="UTC"
                aria-invalid={timezoneError != null}
                aria-describedby={`${timezoneId}-message`}
              />
              <FieldMessage id={`${timezoneId}-message`} message={timezoneError ?? undefined} />
            </div>
          </form>
        }
        buttons={
          <Button type="submit" form={FORM_ID} disabled={isSaving}>
            {isSaving ? (
              <>
                <Spinner className="size-4" aria-hidden="true" />
                {t('com_ui_tasks_saving')}
              </>
            ) : (
              t('com_ui_tasks_save')
            )}
          </Button>
        }
      />
    </OGDialog>
  );
}
