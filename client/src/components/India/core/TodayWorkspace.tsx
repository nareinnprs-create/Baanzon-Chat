import { useMemo, useState, type FormEvent } from 'react';
import { CalendarDays, Plus } from 'lucide-react';
import { Button, Input, Label } from '@librechat/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Habit } from '~/components/India/shared/types';
import {
  ErrorAlert,
  LoadingState,
  SectionCard,
  StatusBadge,
  ValueList,
  itemText,
} from '~/components/India/shared/ui';
import { localizeOrFallback } from '~/components/India/shared/localize';
import { errorMessage, indiaApi } from '~/components/India/shared/api';
import { WorkspaceShell } from '~/components/Workspace';
import { useLocalize } from '~/hooks';

const SECTION_KEYS = [
  'tasks',
  'habits',
  'study',
  'business',
  'research',
  'reminders',
  'notifications',
] as const;

const QUICK_LINKS: { href: string; key: string; fallback: string }[] = [
  { href: '/tasks', key: 'com_ui_india_link_tasks', fallback: 'Tasks' },
  { href: '/document-ai', key: 'com_ui_india_link_documents', fallback: 'Document AI' },
  { href: '/student', key: 'com_ui_india_link_study', fallback: 'Study' },
  { href: '/business', key: 'com_ui_india_link_business', fallback: 'Business' },
  { href: '/research', key: 'com_ui_india_link_research', fallback: 'Research' },
  { href: '/language', key: 'com_ui_india_link_language', fallback: 'Language' },
  { href: '/trust', key: 'com_ui_india_link_trust', fallback: 'Trust & privacy' },
  { href: '/messaging', key: 'com_ui_india_link_messaging', fallback: 'Messaging' },
  { href: '/payments', key: 'com_ui_india_link_payments', fallback: 'Payments' },
  { href: '/templates', key: 'com_ui_india_link_templates', fallback: 'Templates' },
  { href: '/experts', key: 'com_ui_india_link_experts', fallback: 'Experts' },
  { href: '/india-connectors', key: 'com_ui_india_link_connectors', fallback: 'Connectors' },
];

function isHabitDone(habit: Habit): boolean {
  return habit.doneToday === true || habit.checkedInToday === true;
}

export default function TodayWorkspace() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const queryClient = useQueryClient();
  const timezone = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', []);
  const [habitTitle, setHabitTitle] = useState('');
  const [cadence, setCadence] = useState('daily');
  const [targetPerWeek, setTargetPerWeek] = useState('');
  const [mutationError, setMutationError] = useState<string | null>(null);

  const todayQuery = useQuery(['india', 'today', timezone], () => indiaApi.getToday(timezone), {
    staleTime: 30_000,
  });
  const habitsQuery = useQuery(['india', 'habits', timezone], () => indiaApi.getHabits(timezone), {
    staleTime: 30_000,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries(['india', 'today']);
    void queryClient.invalidateQueries(['india', 'habits']);
  };

  const createHabit = useMutation(
    (payload: { title: string; cadence: string; targetPerWeek?: number; timezone?: string }) =>
      indiaApi.createHabit(payload),
    {
      onSuccess: () => {
        setHabitTitle('');
        setTargetPerWeek('');
        setMutationError(null);
        invalidate();
      },
      onError: (error) =>
        setMutationError(
          errorMessage(error, l('com_ui_india_habit_error', 'Could not save habit.')),
        ),
    },
  );

  const checkinHabit = useMutation((id: string) => indiaApi.checkinHabit(id, timezone), {
    onSuccess: () => {
      setMutationError(null);
      invalidate();
    },
    onError: (error) =>
      setMutationError(
        errorMessage(error, l('com_ui_india_habit_checkin_error', 'Could not check in habit.')),
      ),
  });

  const handleCreate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = habitTitle.trim();
    if (title === '') {
      return;
    }
    const parsedTarget = Number.parseInt(targetPerWeek, 10);
    createHabit.mutate({
      title,
      cadence,
      timezone,
      ...(Number.isFinite(parsedTarget) && parsedTarget > 0 ? { targetPerWeek: parsedTarget } : {}),
    });
  };

  const today = todayQuery.data;
  const habits = habitsQuery.data?.habits ?? [];
  const sections = today?.sections ?? {};
  const proactive = today?.proactive;

  let content;
  if (todayQuery.isLoading) {
    content = <LoadingState label={l('com_ui_india_today_loading', 'Loading your day...')} />;
  } else if (todayQuery.isError) {
    content = (
      <ErrorAlert
        message={errorMessage(
          todayQuery.error,
          l('com_ui_india_today_error', 'Could not load today.'),
        )}
        onRetry={() => void todayQuery.refetch()}
        retryLabel={l('com_ui_india_retry', 'Retry')}
      />
    );
  } else {
    content = (
      <>
        <SectionCard
          title={today?.greeting ?? l('com_ui_india_today_greeting', 'Hello!')}
          description={[today?.dateKey, today?.timezone].filter(Boolean).join(' · ')}
        >
          <ValueList
            value={today?.summary}
            emptyLabel={l('com_ui_india_today_no_summary', 'No summary for today yet.')}
          />
        </SectionCard>

        {proactive != null ? (
          <SectionCard
            title={l('com_ui_india_proactive_title', 'Your proactive brief')}
            description={proactive.summary}
          >
            <p className="whitespace-pre-wrap break-words text-sm text-text-primary">
              {proactive.text}
            </p>
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                {l('com_ui_india_proactive_next_actions', 'Next actions')}
              </h3>
              {proactive.nextActions.length === 0 ? (
                <p className="mt-1 text-xs text-text-secondary">
                  {l(
                    'com_ui_india_proactive_no_actions',
                    'Nothing needs your attention right now.',
                  )}
                </p>
              ) : (
                <ul
                  aria-label={l('com_ui_india_proactive_next_actions', 'Next actions')}
                  className="mt-1 flex flex-col gap-1.5"
                >
                  {proactive.nextActions.map((action, index) => (
                    <li
                      key={`${action.kind}-${index}`}
                      className="rounded-lg border border-border-light bg-surface-secondary px-3 py-2 text-sm text-text-primary"
                    >
                      {action.link != null && action.link !== '' ? (
                        <a
                          href={action.link}
                          className="font-medium underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
                        >
                          {action.title}
                        </a>
                      ) : (
                        <span className="font-medium">{action.title}</span>
                      )}
                      {action.detail != null && action.detail !== '' && (
                        <span className="ml-1 text-xs text-text-secondary">{action.detail}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </SectionCard>
        ) : (
          <SectionCard title={l('com_ui_india_proactive_title', 'Your proactive brief')}>
            <p className="text-xs text-text-secondary">
              {l('com_ui_india_proactive_empty', 'No proactive brief for today yet.')}
            </p>
          </SectionCard>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          {SECTION_KEYS.map((key) => (
            <SectionCard
              key={key}
              title={l(`com_ui_india_section_${key}`, key.charAt(0).toUpperCase() + key.slice(1))}
            >
              <ValueList
                value={sections[key]}
                emptyLabel={l('com_ui_india_section_empty', 'Nothing scheduled.')}
              />
            </SectionCard>
          ))}
        </div>
      </>
    );
  }

  return (
    <WorkspaceShell
      title={l('com_ui_india_today_title', 'Today')}
      description={l(
        'com_ui_india_today_description',
        'Your day across tasks, habits, study, business, research and reminders.',
      )}
      icon={<CalendarDays className="size-4" aria-hidden="true" />}
      contentClassName="p-4 sm:p-6"
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
        {content}

        <SectionCard title={l('com_ui_india_habits_title', 'Habits')}>
          <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-2">
            <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
              <Label htmlFor="india-habit-title" className="text-xs text-text-secondary">
                {l('com_ui_india_habit_title_label', 'New habit')}
              </Label>
              <Input
                id="india-habit-title"
                value={habitTitle}
                onChange={(event) => setHabitTitle(event.target.value)}
                placeholder={l('com_ui_india_habit_title_placeholder', 'e.g. Read 20 minutes')}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="india-habit-cadence" className="text-xs text-text-secondary">
                {l('com_ui_india_habit_cadence_label', 'Cadence')}
              </Label>
              <select
                id="india-habit-cadence"
                value={cadence}
                onChange={(event) => setCadence(event.target.value)}
                className="h-9 rounded-lg border border-border-medium bg-surface-primary px-3 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
              >
                <option value="daily">{l('com_ui_india_cadence_daily', 'Daily')}</option>
                <option value="weekly">{l('com_ui_india_cadence_weekly', 'Weekly')}</option>
              </select>
            </div>
            <div className="flex w-28 flex-col gap-1">
              <Label htmlFor="india-habit-target" className="text-xs text-text-secondary">
                {l('com_ui_india_habit_target_label', 'Per week')}
              </Label>
              <Input
                id="india-habit-target"
                type="number"
                min={1}
                max={7}
                value={targetPerWeek}
                onChange={(event) => setTargetPerWeek(event.target.value)}
              />
            </div>
            <Button
              type="submit"
              variant="default"
              size="sm"
              disabled={createHabit.isLoading || habitTitle.trim() === ''}
            >
              <Plus className="size-4" aria-hidden="true" />
              {l('com_ui_india_habit_add', 'Add habit')}
            </Button>
          </form>

          {mutationError != null && <ErrorAlert message={mutationError} />}

          {habitsQuery.isLoading ? (
            <LoadingState label={l('com_ui_india_habits_loading', 'Loading habits...')} />
          ) : habitsQuery.isError ? (
            <ErrorAlert
              message={errorMessage(
                habitsQuery.error,
                l('com_ui_india_habits_error', 'Could not load habits.'),
              )}
              onRetry={() => void habitsQuery.refetch()}
              retryLabel={l('com_ui_india_retry', 'Retry')}
            />
          ) : habits.length === 0 ? (
            <p className="text-xs text-text-secondary">
              {l('com_ui_india_habits_empty', 'No habits yet. Add one above to start a streak.')}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {habits.map((habit) => {
                const done = isHabitDone(habit);
                return (
                  <li
                    key={habit.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-light bg-surface-secondary px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-text-primary">{itemText(habit)}</p>
                      <p className="text-xs text-text-secondary">
                        {[
                          habit.cadence,
                          habit.targetPerWeek != null ? `${habit.targetPerWeek}/week` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                        {typeof habit.streak === 'number' ? ` · streak ${habit.streak}` : ''}
                      </p>
                    </div>
                    {done ? (
                      <StatusBadge tone="success">
                        {l('com_ui_india_habit_done', 'Checked in')}
                      </StatusBadge>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={l(
                          'com_ui_india_habit_checkin_label',
                          `Check in ${habit.title}`,
                        )}
                        disabled={checkinHabit.isLoading}
                        onClick={() => checkinHabit.mutate(habit.id)}
                      >
                        {l('com_ui_india_habit_checkin', 'Check in')}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>

        <SectionCard title={l('com_ui_india_quick_links_title', 'Quick links')}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {QUICK_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="rounded-lg border border-border-light bg-surface-secondary px-3 py-2 text-sm font-medium text-text-primary transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
              >
                {l(link.key, link.fallback)}
              </a>
            ))}
          </div>
        </SectionCard>
      </div>
    </WorkspaceShell>
  );
}
