/* Scheduled chats */
import { useQuery } from '@tanstack/react-query';
import { QueryKeys, dataService } from 'librechat-data-provider';
import type { TSchedulesResponse, TScheduleRunsResponse } from 'librechat-data-provider';
import type { UseQueryOptions, QueryObserverResult } from '@tanstack/react-query';

export const useSchedulesQuery = (
  config?: UseQueryOptions<TSchedulesResponse>,
): QueryObserverResult<TSchedulesResponse> => {
  return useQuery<TSchedulesResponse>([QueryKeys.schedules], () => dataService.getSchedules(), {
    // Automatic runs mutate nextRunAt/lastRun/auto-disable server-side while the
    // panel is open; refresh on focus and on a modest interval so it stays current.
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: 60_000,
    ...config,
  });
};

export const useScheduleRunsQuery = (
  limit?: number,
  config?: UseQueryOptions<TScheduleRunsResponse>,
): QueryObserverResult<TScheduleRunsResponse> => {
  return useQuery<TScheduleRunsResponse>(
    [QueryKeys.schedules, 'runs', limit ?? null],
    () => dataService.getScheduleRuns(limit),
    {
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      refetchInterval: 60_000,
      ...config,
    },
  );
};
