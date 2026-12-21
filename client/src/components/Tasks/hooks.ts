import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateTaskPayload,
  DailyBrief,
  DailyBriefPreference,
  Task,
  TasksTab,
  UpdateTaskPayload,
} from './types';
import type { TasksListResponse, TodayBriefResponse } from './api';
import { tasksApi } from './api';

const TASKS_KEY = 'tasks';

function invalidateTasks(queryClient: ReturnType<typeof useQueryClient>) {
  return queryClient.invalidateQueries([TASKS_KEY]);
}

export function useTasksQuery(tab: TasksTab, timezone: string) {
  return useQuery<TasksListResponse, Error>(
    [TASKS_KEY, tab, timezone],
    () => {
      if (tab === 'today') {
        return tasksApi.today(timezone);
      }
      if (tab === 'upcoming') {
        return tasksApi.upcoming(timezone, 7);
      }
      if (tab === 'completed') {
        return tasksApi.list({ status: 'completed' });
      }
      return tasksApi.list({ status: 'open' });
    },
    {
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      keepPreviousData: true,
    },
  );
}

export function useTodayBriefQuery(timezone: string) {
  return useQuery<TodayBriefResponse, Error>(
    [TASKS_KEY, 'brief', 'today', timezone],
    () => tasksApi.getTodayBrief(timezone),
    {
      staleTime: 60_000,
      refetchOnWindowFocus: true,
    },
  );
}

export function useDailyBriefPreferencesQuery() {
  return useQuery<{ preferences: DailyBriefPreference }, Error>(
    [TASKS_KEY, 'preferences'],
    () => tasksApi.getPreferences(),
    { staleTime: 300_000 },
  );
}

export function useCreateTaskMutation() {
  const queryClient = useQueryClient();
  return useMutation<Task, Error, CreateTaskPayload>(
    (payload) => tasksApi.create(payload).then((response) => response.task),
    {
      onSuccess: () => invalidateTasks(queryClient),
    },
  );
}

export interface UpdateTaskVariables {
  id: string;
  payload: UpdateTaskPayload;
}

export function useUpdateTaskMutation() {
  const queryClient = useQueryClient();
  return useMutation<Task, Error, UpdateTaskVariables>(
    ({ id, payload }) => tasksApi.update(id, payload).then((response) => response.task),
    {
      onSuccess: () => invalidateTasks(queryClient),
    },
  );
}

export function useDeleteTaskMutation() {
  const queryClient = useQueryClient();
  return useMutation<{ id: string }, Error, string>((id) => tasksApi.remove(id), {
    onSuccess: () => invalidateTasks(queryClient),
  });
}

export function useCompleteTaskMutation() {
  const queryClient = useQueryClient();
  return useMutation<{ task: Task; nextTask?: Task }, Error, string>(
    (id) => tasksApi.complete(id, true),
    {
      onSuccess: () => invalidateTasks(queryClient),
    },
  );
}

export interface SnoozeTaskVariables {
  id: string;
  until: string;
}

export function useSnoozeTaskMutation() {
  const queryClient = useQueryClient();
  return useMutation<Task, Error, SnoozeTaskVariables>(
    ({ id, until }) => tasksApi.snooze(id, until).then((response) => response.task),
    {
      onSuccess: () => invalidateTasks(queryClient),
    },
  );
}

export function useGenerateBriefMutation() {
  const queryClient = useQueryClient();
  return useMutation<{ brief: DailyBrief; created: boolean }, Error, { timezone: string }>(
    (payload) => tasksApi.generateBrief(payload),
    {
      onSuccess: () => invalidateTasks(queryClient),
    },
  );
}

export function useMarkBriefReadMutation() {
  const queryClient = useQueryClient();
  return useMutation<DailyBrief, Error, string>(
    (id) => tasksApi.markBriefRead(id).then((response) => response.brief),
    {
      onSuccess: () => invalidateTasks(queryClient),
    },
  );
}
