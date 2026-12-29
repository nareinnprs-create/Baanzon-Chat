/* eslint-disable no-nested-ternary */
import { Link } from 'react-router-dom';
import { Activity, Play } from 'lucide-react';
import { Button, Spinner, useToastContext } from '@librechat/client';
import { Permissions, PermissionTypes } from 'librechat-data-provider';
import type { ScheduleRunStatus, TSchedule, TScheduleRun } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import {
  useRunScheduleNowMutation,
  useScheduleRunsQuery,
  useSchedulesQuery,
} from '~/data-provider';
import { useHasAccess, useLocalize } from '~/hooks';

const RUN_HISTORY_LIMIT = 50;
const RUNS_PER_SCHEDULE = 5;

const STATUS_LABELS: Record<ScheduleRunStatus, TranslationKeys> = {
  success: 'com_ui_schedule_last_run',
  error: 'com_ui_schedule_last_run_failed',
  interrupted: 'com_ui_schedule_last_run_failed',
  requires_action: 'com_ui_schedule_needs_approval',
  started: 'com_ui_schedule_run_started',
  skipped_overlap: 'com_ui_schedule_run_skipped',
  skipped_balance: 'com_ui_schedule_run_skipped',
};

function formatWhen(value: string | undefined, locale: string): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString(locale);
}

/**
 * Compact schedule health view: last-run outcome, run/failure counters, a
 * bounded recent run history per schedule and a run-now action.
 */
export default function ScheduleHealthPanel() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { data, isLoading, isError, refetch } = useSchedulesQuery();
  const {
    data: runsData,
    isLoading: runsLoading,
    isError: runsError,
    refetch: refetchRuns,
  } = useScheduleRunsQuery(RUN_HISTORY_LIMIT);
  const runSchedule = useRunScheduleNowMutation();
  const canWrite = useHasAccess({
    permissionType: PermissionTypes.SCHEDULES,
    permission: Permissions.CREATE,
  });
  const locale = typeof navigator !== 'undefined' ? navigator.language : 'en';

  const schedules: TSchedule[] = data?.schedules ?? [];
  const runsBySchedule = new Map<string, TScheduleRun[]>();
  for (const run of runsData?.runs ?? []) {
    const list = runsBySchedule.get(run.scheduleId);
    if (list) {
      list.push(run);
    } else {
      runsBySchedule.set(run.scheduleId, [run]);
    }
  }
  const refresh = () => {
    void refetch();
    void refetchRuns();
  };

  const handleRunNow = (schedule: TSchedule) => {
    runSchedule.mutate(schedule.id, {
      onSuccess: () =>
        showToast({
          message: localize('com_ui_schedule_health_run_started' as TranslationKeys),
          status: 'success',
        }),
      onError: () =>
        showToast({
          message: localize('com_ui_error'),
          status: 'error',
        }),
    });
  };

  return (
    <section
      aria-label={localize('com_ui_schedule_health_title' as TranslationKeys)}
      data-testid="schedule-health-panel"
      className="mb-3 rounded-xl border border-border-light bg-surface-primary p-3"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
            <Activity className="size-4" aria-hidden="true" />
            {localize('com_ui_schedule_health_title' as TranslationKeys)}
          </h2>
          <p className="mt-0.5 text-xs text-text-secondary">
            {localize('com_ui_schedule_health_description' as TranslationKeys)}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={refresh}
          aria-label={localize('com_ui_retry')}
        >
          <Spinner className={isLoading || runsLoading ? 'size-4' : 'hidden'} />
          {localize('com_ui_schedule_health_refresh' as TranslationKeys)}
        </Button>
      </div>

      {isError ? (
        <p role="alert" className="mt-2 text-xs text-status-error">
          {localize('com_ui_error')}
        </p>
      ) : isLoading ? (
        <div role="status" className="flex items-center gap-2 py-3 text-xs text-text-secondary">
          <Spinner className="size-4" aria-hidden="true" />
          {localize('com_ui_loading')}
        </div>
      ) : schedules.length === 0 ? (
        <p className="mt-2 text-xs text-text-secondary">
          {localize('com_ui_schedule_health_empty' as TranslationKeys)}
        </p>
      ) : (
        <ul className="mt-2 divide-y divide-border-light">
          {schedules.map((schedule) => {
            const lastRun = schedule.lastRun;
            const recentRuns = (runsBySchedule.get(schedule.id) ?? []).slice(0, RUNS_PER_SCHEDULE);
            return (
              <li
                key={schedule.id}
                data-testid={`schedule-health-${schedule.id}`}
                className="flex flex-wrap items-start justify-between gap-2 py-2.5"
              >
                <div className="min-w-0 text-xs text-text-secondary">
                  <p className="truncate text-sm font-medium text-text-primary">
                    {schedule.name}
                    {schedule.inFlight != null && schedule.inFlight.length > 0 && (
                      <span className="ml-2 rounded-full bg-surface-tertiary px-2 py-0.5 text-[10px] font-medium text-text-secondary">
                        {localize('com_ui_schedule_health_in_flight' as TranslationKeys)}
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                    <span>
                      {localize('com_ui_schedule_health_runs' as TranslationKeys, {
                        count: schedule.runCount ?? 0,
                      })}
                    </span>
                    <span
                      className={(schedule.failureCount ?? 0) > 0 ? 'text-status-error' : undefined}
                    >
                      {localize('com_ui_schedule_health_failures' as TranslationKeys, {
                        count: schedule.failureCount ?? 0,
                      })}
                    </span>
                  </p>
                  {lastRun ? (
                    <div className="mt-0.5 space-y-0.5">
                      <p>
                        {localize('com_ui_schedule_health_last_run' as TranslationKeys, {
                          status: localize(STATUS_LABELS[lastRun.status] ?? 'com_ui_status'),
                        })}
                        {lastRun.firedAt
                          ? ` · ${localize(
                              'com_ui_schedule_health_last_run_at' as TranslationKeys,
                              {
                                date: formatWhen(lastRun.firedAt, locale),
                              },
                            )}`
                          : ''}
                      </p>
                      {lastRun.error && (
                        <p className="text-status-error">
                          {localize('com_ui_schedule_health_last_run_error' as TranslationKeys, {
                            error: lastRun.error,
                          })}
                        </p>
                      )}
                      {lastRun.conversationId && (
                        <Link
                          to={`/c/${lastRun.conversationId}`}
                          className="inline-flex text-accent-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                        >
                          {localize('com_ui_schedule_health_open_chat' as TranslationKeys)}
                        </Link>
                      )}
                    </div>
                  ) : (
                    <p className="mt-0.5">
                      {localize('com_ui_schedule_health_no_runs' as TranslationKeys)}
                    </p>
                  )}
                  {runsError ? (
                    <p className="mt-1 text-status-error">
                      {localize('com_ui_schedule_health_history_error' as TranslationKeys)}
                    </p>
                  ) : recentRuns.length > 0 ? (
                    <ul className="mt-1 space-y-0.5" data-testid={`schedule-runs-${schedule.id}`}>
                      {recentRuns.map((run, index) => (
                        <li
                          key={run.id ?? `${run.scheduleId}-${run.scheduledFor}-${index}`}
                          className="flex flex-wrap items-center gap-x-2"
                        >
                          <span
                            className={
                              run.status === 'error' || run.status === 'interrupted'
                                ? 'text-status-error'
                                : undefined
                            }
                          >
                            {localize(STATUS_LABELS[run.status] ?? 'com_ui_status')}
                          </span>
                          <span>{formatWhen(run.firedAt ?? run.scheduledFor, locale)}</span>
                          {run.error && <span className="text-status-error">{run.error}</span>}
                          {run.conversationId && (
                            <Link
                              to={`/c/${run.conversationId}`}
                              className="text-accent-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                            >
                              {localize('com_ui_schedule_health_open_chat' as TranslationKeys)}
                            </Link>
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                {canWrite && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={runSchedule.isLoading}
                    onClick={() => handleRunNow(schedule)}
                    data-testid={`schedule-health-run-${schedule.id}`}
                  >
                    {runSchedule.isLoading ? (
                      <Spinner className="size-3.5" />
                    ) : (
                      <Play className="size-3.5" aria-hidden="true" />
                    )}
                    {localize('com_ui_schedule_health_run_now' as TranslationKeys)}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
