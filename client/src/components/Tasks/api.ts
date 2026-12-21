import { apiBaseUrl, request } from 'librechat-data-provider';
import type {
  CreateTaskPayload,
  DailyBrief,
  DailyBriefPreference,
  Task,
  UpdateTaskPayload,
} from './types';

const base = () => `${apiBaseUrl()}/api/tasks`;

const httpGet = <T>(path: string) => request.get(path) as Promise<T>;
const httpPost = <T>(path: string, body?: unknown) => request.post(path, body) as Promise<T>;
const httpPut = <T>(path: string, body?: unknown) => request.put(path, body) as Promise<T>;
const httpPatch = <T>(path: string, body?: unknown) => request.patch(path, body) as Promise<T>;
const httpDelete = <T>(path: string) => request.delete(path) as Promise<T>;

function withQuery(path: string, params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value != null && value !== '') {
      query.set(key, String(value));
    }
  }
  const suffix = query.toString();
  return suffix.length > 0 ? `${path}?${suffix}` : path;
}

export interface TasksListResponse {
  tasks: Task[];
}

export interface TodayBriefResponse {
  brief: DailyBrief | null;
  dateKey: string;
  timezone: string;
}

export const tasksApi = {
  list: (params: { status?: string; from?: string; to?: string; limit?: number } = {}) =>
    httpGet<TasksListResponse>(withQuery(base(), params)),
  today: (timezone: string) =>
    httpGet<TasksListResponse>(withQuery(`${base()}/today`, { timezone })),
  upcoming: (timezone: string, days = 7) =>
    httpGet<TasksListResponse>(withQuery(`${base()}/upcoming`, { timezone, days })),
  get: (id: string) => httpGet<{ task: Task }>(`${base()}/${encodeURIComponent(id)}`),
  create: (payload: CreateTaskPayload) => httpPost<{ task: Task }>(base(), payload),
  update: (id: string, payload: UpdateTaskPayload) =>
    httpPatch<{ task: Task }>(`${base()}/${encodeURIComponent(id)}`, payload),
  remove: (id: string) => httpDelete<{ id: string }>(`${base()}/${encodeURIComponent(id)}`),
  complete: (id: string, completed = true) =>
    httpPost<{ task: Task; nextTask?: Task }>(`${base()}/${encodeURIComponent(id)}/complete`, {
      completed,
    }),
  snooze: (id: string, until: string) =>
    httpPost<{ task: Task }>(`${base()}/${encodeURIComponent(id)}/snooze`, { until }),
  getPreferences: () => httpGet<{ preferences: DailyBriefPreference }>(`${base()}/preferences`),
  updatePreferences: (preferences: Partial<DailyBriefPreference>) =>
    httpPut<{ preferences: DailyBriefPreference }>(`${base()}/preferences`, preferences),
  listBriefs: (limit?: number) =>
    httpGet<{ briefs: DailyBrief[] }>(withQuery(`${base()}/briefs`, { limit })),
  getTodayBrief: (timezone: string) =>
    httpGet<TodayBriefResponse>(withQuery(`${base()}/briefs/today`, { timezone })),
  generateBrief: (payload: { timezone?: string; date?: string } = {}) =>
    httpPost<{ brief: DailyBrief; created: boolean }>(`${base()}/briefs/generate`, payload),
  markBriefRead: (id: string) =>
    httpPost<{ brief: DailyBrief }>(`${base()}/briefs/${encodeURIComponent(id)}/read`, {}),
};
