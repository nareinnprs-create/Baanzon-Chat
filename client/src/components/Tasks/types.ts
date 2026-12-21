export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskStatus = 'open' | 'completed';
export type TaskRecurrenceFrequency = 'none' | 'daily' | 'weekly' | 'monthly' | 'custom';

export interface TaskRecurrence {
  frequency: TaskRecurrenceFrequency;
  interval?: number;
  daysOfWeek?: number[];
  dayOfMonth?: number;
  rrule?: string;
}

export interface Task {
  id: string;
  title: string;
  notes: string | null;
  dueAt: string | null;
  remindAt: string | null;
  recurrence: TaskRecurrence;
  priority: TaskPriority;
  status: TaskStatus;
  conversationId: string | null;
  chatProjectId: string | null;
  completedAt: string | null;
  reminderSentAt: string | null;
  timezone: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface CreateTaskPayload {
  title: string;
  notes?: string | null;
  dueAt?: string | null;
  remindAt?: string | null;
  recurrence?: TaskRecurrence;
  priority?: TaskPriority;
  status?: TaskStatus;
  conversationId?: string | null;
  chatProjectId?: string | null;
  timezone?: string;
}

export interface UpdateTaskPayload {
  title?: string;
  notes?: string | null;
  dueAt?: string | null;
  remindAt?: string | null;
  recurrence?: TaskRecurrence;
  priority?: TaskPriority;
  status?: TaskStatus;
  conversationId?: string | null;
  chatProjectId?: string | null;
  timezone?: string;
}

export interface DailyBrief {
  id: string;
  dateKey: string;
  timezone: string;
  summary: string;
  source: 'llm' | 'fallback';
  data: Record<string, unknown> | null;
  readAt: string | null;
  generatedAt: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface DailyBriefPreference {
  enabled: boolean;
  timeOfDay: string;
  timezone: string;
  includeTasks: boolean;
  includeNotifications: boolean;
  includeSchedules: boolean;
  lastRunAt: string | null;
}

export type TasksTab = 'today' | 'upcoming' | 'all' | 'completed';
