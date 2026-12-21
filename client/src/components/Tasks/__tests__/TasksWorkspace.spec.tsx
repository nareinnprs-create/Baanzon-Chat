import { createStore, Provider } from 'jotai';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { DailyBrief, Task, TasksTab } from '../types';
import TasksWorkspace from '../TasksWorkspace';
import strings from '../i18n.json';

jest.setTimeout(30_000);

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: { defaultValue?: string }) =>
    options?.defaultValue ?? key,
}));

const mockUseTasksQuery = jest.fn();
const mockUseTodayBriefQuery = jest.fn();
const mockCreateMutate = jest.fn();
const mockUpdateMutate = jest.fn();
const mockDeleteMutate = jest.fn();
const mockCompleteMutate = jest.fn();
const mockSnoozeMutate = jest.fn();
const mockGenerateMutate = jest.fn();
const mockMarkReadMutate = jest.fn();
const mockRefetchTasks = jest.fn();
const mockRefetchBrief = jest.fn();

let mockTasksQueryState: {
  data?: { tasks: Task[] };
  isLoading: boolean;
  isError: boolean;
  refetch: jest.Mock;
} = {
  data: { tasks: [] },
  isLoading: false,
  isError: false,
  refetch: mockRefetchTasks,
};

let mockBriefQueryState: {
  data?: { brief: DailyBrief | null; dateKey: string; timezone: string };
  isLoading: boolean;
  isError: boolean;
  refetch: jest.Mock;
} = {
  data: { brief: null, dateKey: '2026-12-21', timezone: 'UTC' },
  isLoading: false,
  isError: false,
  refetch: mockRefetchBrief,
};

jest.mock('../hooks', () => ({
  useTasksQuery: (tab: TasksTab, timezone: string) => {
    mockUseTasksQuery(tab, timezone);
    return mockTasksQueryState;
  },
  useTodayBriefQuery: (timezone: string) => {
    mockUseTodayBriefQuery(timezone);
    return mockBriefQueryState;
  },
  useCreateTaskMutation: () => ({ mutate: mockCreateMutate, isLoading: false }),
  useUpdateTaskMutation: () => ({ mutate: mockUpdateMutate, isLoading: false }),
  useDeleteTaskMutation: () => ({ mutate: mockDeleteMutate, isLoading: false }),
  useCompleteTaskMutation: () => ({ mutate: mockCompleteMutate, isLoading: false }),
  useSnoozeTaskMutation: () => ({ mutate: mockSnoozeMutate, isLoading: false }),
  useGenerateBriefMutation: () => ({ mutate: mockGenerateMutate, isLoading: false }),
  useMarkBriefReadMutation: () => ({ mutate: mockMarkReadMutate, isLoading: false }),
}));

const STRINGS = strings as Record<string, string>;
function label(key: keyof typeof strings): string {
  return STRINGS[key];
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    title: 'Prepare launch notes',
    notes: 'Include metrics',
    dueAt: '2026-12-21T10:00:00.000Z',
    remindAt: null,
    recurrence: { frequency: 'none' },
    priority: 'medium',
    status: 'open',
    conversationId: null,
    chatProjectId: null,
    completedAt: null,
    reminderSentAt: null,
    timezone: 'UTC',
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

function makeBrief(overrides: Partial<DailyBrief> = {}): DailyBrief {
  return {
    id: 'brief-1',
    dateKey: '2026-12-21',
    timezone: 'UTC',
    summary: '## Daily brief\n\nFocus on the launch.',
    source: 'fallback',
    data: null,
    readAt: null,
    generatedAt: '2026-12-21T08:00:00.000Z',
    createdAt: '2026-12-21T08:00:00.000Z',
    updatedAt: '2026-12-21T08:00:00.000Z',
    ...overrides,
  };
}

function renderWorkspace() {
  const store = createStore();
  return render(
    <Provider store={store}>
      <TasksWorkspace />
    </Provider>,
  );
}

beforeEach(() => {
  mockUseTasksQuery.mockReset();
  mockUseTodayBriefQuery.mockReset();
  mockCreateMutate.mockReset();
  mockUpdateMutate.mockReset();
  mockDeleteMutate.mockReset();
  mockCompleteMutate.mockReset();
  mockSnoozeMutate.mockReset();
  mockGenerateMutate.mockReset();
  mockMarkReadMutate.mockReset();
  mockRefetchTasks.mockReset();
  mockRefetchBrief.mockReset();
  mockTasksQueryState = {
    data: { tasks: [] },
    isLoading: false,
    isError: false,
    refetch: mockRefetchTasks,
  };
  mockBriefQueryState = {
    data: { brief: null, dateKey: '2026-12-21', timezone: 'UTC' },
    isLoading: false,
    isError: false,
    refetch: mockRefetchBrief,
  };
});

describe('TasksWorkspace', () => {
  it('renders Today by default and switches tabs by click and keyboard', () => {
    mockTasksQueryState.data = { tasks: [makeTask()] };
    renderWorkspace();

    expect(screen.getByRole('heading', { name: label('com_ui_tasks') })).toBeInTheDocument();
    const todayTab = screen.getByRole('tab', { name: label('com_ui_tasks_tab_today') });
    expect(todayTab).toHaveAttribute('aria-selected', 'true');
    expect(mockUseTasksQuery).toHaveBeenCalledWith('today', expect.any(String));
    expect(screen.getByText('Prepare launch notes')).toBeInTheDocument();
    expect(screen.getByText('Include metrics')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: label('com_ui_tasks_tab_upcoming') }));
    expect(screen.getByRole('tab', { name: label('com_ui_tasks_tab_upcoming') })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(mockUseTasksQuery).toHaveBeenLastCalledWith('upcoming', expect.any(String));

    const upcomingTab = screen.getByRole('tab', { name: label('com_ui_tasks_tab_upcoming') });
    upcomingTab.focus();
    fireEvent.keyDown(upcomingTab, { key: 'End' });
    expect(screen.getByRole('tab', { name: label('com_ui_tasks_tab_completed') })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(mockUseTasksQuery).toHaveBeenLastCalledWith('completed', expect.any(String));
  });

  it('quick-adds a task from the header form', () => {
    renderWorkspace();

    const input = screen.getByLabelText(label('com_ui_tasks_quick_add_label'));
    const addButton = screen.getByRole('button', { name: label('com_ui_tasks_add') });
    expect(addButton).toBeDisabled();

    fireEvent.change(input, { target: { value: 'Book flights' } });
    fireEvent.click(addButton);

    expect(mockCreateMutate).toHaveBeenCalledWith(
      { title: 'Book flights', timezone: expect.any(String) },
      expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
    );
  });

  it('completes, snoozes and deletes a task', async () => {
    const task = makeTask();
    mockTasksQueryState.data = { tasks: [task] };
    renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: 'Mark "Prepare launch notes" complete' }));
    expect(mockCompleteMutate).toHaveBeenCalledWith('task-1', expect.any(Object));

    fireEvent.click(
      screen.getByRole('button', { name: 'Snooze "Prepare launch notes" for 1 hour' }),
    );
    expect(mockSnoozeMutate).toHaveBeenCalledWith(
      { id: 'task-1', until: expect.any(String) },
      expect.any(Object),
    );
    const snoozeCall = mockSnoozeMutate.mock.calls[0][0] as { until: string };
    expect(new Date(snoozeCall.until).getTime()).toBeGreaterThan(Date.now());

    fireEvent.click(screen.getByRole('button', { name: 'Delete "Prepare launch notes"' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(label('com_ui_tasks_delete_title'))).toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole('button', { name: label('com_ui_tasks_delete_confirm') }),
    );
    expect(mockDeleteMutate).toHaveBeenCalledWith('task-1', expect.any(Object));
  });

  it('edits a task with recurrence, reminder and timezone', async () => {
    const task = makeTask({ priority: 'high' });
    mockTasksQueryState.data = { tasks: [task] };
    renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: 'Edit "Prepare launch notes"' }));
    const dialog = await screen.findByRole('dialog');
    const titleInput = within(dialog).getByLabelText(label('com_ui_tasks_title_label'));
    expect(titleInput).toHaveValue('Prepare launch notes');

    fireEvent.change(titleInput, { target: { value: 'Updated launch notes' } });
    fireEvent.change(within(dialog).getByLabelText(label('com_ui_tasks_due_label')), {
      target: { value: '2026-12-22T09:30' },
    });
    fireEvent.change(within(dialog).getByLabelText(label('com_ui_tasks_remind_label')), {
      target: { value: '2026-12-22T09:00' },
    });
    fireEvent.change(within(dialog).getByLabelText(label('com_ui_tasks_recurrence_label')), {
      target: { value: 'weekly' },
    });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: label('com_ui_tasks_day_mon') }));
    fireEvent.change(within(dialog).getByLabelText(label('com_ui_tasks_timezone_label')), {
      target: { value: 'America/New_York' },
    });

    fireEvent.click(within(dialog).getByRole('button', { name: label('com_ui_tasks_save') }));

    await waitFor(() => expect(mockUpdateMutate).toHaveBeenCalledTimes(1));
    const call = mockUpdateMutate.mock.calls[0][0] as {
      id: string;
      payload: Record<string, unknown>;
    };
    expect(call.id).toBe('task-1');
    expect(call.payload).toMatchObject({
      title: 'Updated launch notes',
      notes: 'Include metrics',
      priority: 'high',
      timezone: 'America/New_York',
      dueAt: new Date('2026-12-22T09:30').toISOString(),
      remindAt: new Date('2026-12-22T09:00').toISOString(),
      recurrence: { frequency: 'weekly', interval: 1, daysOfWeek: [1] },
    });
  });

  it('validates the edit dialog before saving', async () => {
    mockTasksQueryState.data = { tasks: [makeTask()] };
    renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: 'Edit "Prepare launch notes"' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(label('com_ui_tasks_title_label')), {
      target: { value: '' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: label('com_ui_tasks_save') }));

    expect(
      await within(dialog).findByText(label('com_ui_tasks_title_required')),
    ).toBeInTheDocument();
    expect(mockUpdateMutate).not.toHaveBeenCalled();
  });

  it('generates a daily brief when empty and marks an unread brief read', () => {
    const first = renderWorkspace();

    expect(screen.getByText(label('com_ui_tasks_brief_empty_title'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: label('com_ui_tasks_brief_generate') }));
    expect(mockGenerateMutate).toHaveBeenCalledWith(
      { timezone: expect.any(String) },
      expect.any(Object),
    );
    first.unmount();

    mockBriefQueryState.data = {
      brief: makeBrief(),
      dateKey: '2026-12-21',
      timezone: 'UTC',
    };
    renderWorkspace();
    expect(screen.getByText(/Focus on the launch/)).toBeInTheDocument();
    expect(screen.getByText(label('com_ui_tasks_brief_unread'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: label('com_ui_tasks_brief_mark_read') }));
    expect(mockMarkReadMutate).toHaveBeenCalledWith('brief-1', expect.any(Object));
  });

  it('shows loading, error and empty states', () => {
    mockTasksQueryState.isLoading = true;
    const first = renderWorkspace();
    expect(screen.getByText(label('com_ui_tasks_loading'))).toBeInTheDocument();
    first.unmount();

    mockTasksQueryState.isLoading = false;
    mockTasksQueryState.isError = true;
    const second = renderWorkspace();
    expect(screen.getByText(label('com_ui_tasks_error'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: label('com_ui_tasks_retry') }));
    expect(mockRefetchTasks).toHaveBeenCalled();
    second.unmount();

    mockTasksQueryState.isError = false;
    mockTasksQueryState.data = { tasks: [] };
    renderWorkspace();
    expect(screen.getByText(label('com_ui_tasks_empty_today_title'))).toBeInTheDocument();
  });
});
