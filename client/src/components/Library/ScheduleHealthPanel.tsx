/* eslint-disable no-nested-ternary */
import { Link } from 'react-router-dom';
import { Activity, Play } from 'lucide-react';
import { Button, Spinner, useToastContext } from '@librechat/client';
import { Permissions, PermissionTypes } from 'librechat-data-provider';
import type { ScheduleRunStatus, TSchedule } from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { useRunScheduleNowMutation, useSchedulesQuery } from '~/data-provider';
import { useHasAccess, useLocalize } from '~/hooks';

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
 * Compact schedule health view over the existing schedules response: last-run
 * outcome, run/failure counters and a run-now action per schedule. A paginated
 * run-history endpoint does not exist yet, so only the latest run is shown.
 */
export default function ScheduleHealthPanel() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { data, isLoading, isError, refetch } = useSchedulesQuery();
  const runSchedule = useRunScheduleNowMutation();
  const canWrite = useHasAccess({
    permissionType: PermissionTypes.SCHEDULES,
    permission: Permissions.CREATE,
  });
  const locale = typeof navigator !== 'undefined' ? navigator.language : 'en';

  const schedules: TSchedule[] = data?.schedules ?? [];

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
          onClick={() => void refetch()}
          aria-label={localize('com_ui_retry')}
        >
          <Spinner className={isLoading ? 'size-4' : 'hidden'} />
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
