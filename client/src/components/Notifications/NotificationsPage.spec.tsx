import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TNotification } from 'librechat-data-provider';
import type { UseNotificationsResult } from '~/hooks/useNotifications';
import useNotifications from '~/hooks/useNotifications';
import NotificationsPage from './NotificationsPage';

jest.mock('~/hooks/useNotifications', () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const mockedUseNotifications = useNotifications as jest.MockedFunction<typeof useNotifications>;

function notification(overrides: Partial<TNotification> = {}): TNotification {
  return {
    id: 'n-1',
    type: 'agent_run',
    title: 'Run finished',
    body: 'Your agent completed',
    read: false,
    readAt: null,
    createdAt: '2024-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function mockNotifications(
  overrides: Partial<UseNotificationsResult> = {},
): UseNotificationsResult {
  const value: UseNotificationsResult = {
    notifications: [],
    unreadCount: 0,
    hasMore: false,
    settings: { enabled: true, realtime: true, pollingIntervalMs: 60000 },
    isLoading: false,
    isError: false,
    isDisabled: false,
    refetch: jest.fn(),
    markRead: jest.fn(),
    markAllRead: jest.fn(),
    remove: jest.fn(),
    ...overrides,
  };
  mockedUseNotifications.mockReturnValue(value);
  return value;
}

function renderPage() {
  return render(
    <MemoryRouter>
      <NotificationsPage />
    </MemoryRouter>,
  );
}

describe('NotificationsPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    document.body.innerHTML = '';
  });

  it('renders loading, error and disabled states', () => {
    mockNotifications({ isLoading: true });
    const { unmount } = renderPage();
    expect(screen.getByRole('status')).toHaveTextContent('com_ui_activity_center_loading');
    unmount();

    const refetch = jest.fn();
    mockNotifications({ isError: true, refetch });
    const errorView = renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent('com_ui_activity_center_error');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_activity_center_retry' }));
    expect(refetch).toHaveBeenCalled();
    errorView.unmount();

    mockNotifications({ isDisabled: true });
    renderPage();
    expect(screen.getByText('com_ui_activity_center_empty')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'com_ui_notification_preferences' }),
    ).not.toBeInTheDocument();
  });

  it('shows the empty state when there are no notifications', () => {
    mockNotifications({ notifications: [], unreadCount: 0 });
    renderPage();
    expect(screen.getByText('com_ui_activity_center_empty')).toBeInTheDocument();
  });

  it('lists notifications, filters, marks read, deletes and marks all read', () => {
    const markRead = jest.fn();
    const markAllRead = jest.fn();
    const remove = jest.fn();
    mockNotifications({
      notifications: [
        notification({ id: 'u', title: 'Unread agent run', read: false, type: 'agent_run' }),
        notification({ id: 'r', title: 'Read mention', read: true, type: 'mention' }),
      ],
      unreadCount: 1,
      markRead,
      markAllRead,
      remove,
    });
    renderPage();

    expect(
      screen.getByRole('heading', { name: 'com_ui_activity_center_title' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Unread agent run')).toBeInTheDocument();
    expect(screen.getByText('Read mention')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_notification_unread' }));
    expect(screen.queryByText('Read mention')).not.toBeInTheDocument();
    expect(screen.getByText('Unread agent run')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_all_proper' }));
    expect(screen.getByText('Read mention')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Unread agent run/ }));
    expect(markRead).toHaveBeenCalledWith('u');

    fireEvent.click(screen.getAllByRole('button', { name: 'com_ui_notification_delete' })[0]);
    expect(remove).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_activity_center_mark_all_read' }));
    expect(markAllRead).toHaveBeenCalled();
  });

  it('shows a filtered empty state and lets the reader clear the filter', () => {
    mockNotifications({
      notifications: [notification({ id: 'r', title: 'Already read', read: true })],
      unreadCount: 0,
    });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_notification_unread' }));
    expect(screen.getByText('com_ui_activity_center_filter_empty')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_clear' }));
    expect(screen.getByText('Already read')).toBeInTheDocument();
  });

  it('opens notification preferences through the shell settings trigger', async () => {
    mockNotifications({ notifications: [notification()], unreadCount: 1 });
    const userTrigger = document.createElement('button');
    userTrigger.setAttribute('data-testid', 'nav-user');
    userTrigger.setAttribute('aria-expanded', 'true');
    const settingsClick = jest.fn();
    const settingsItem = document.createElement('button');
    settingsItem.setAttribute('data-testid', 'nav-settings');
    settingsItem.addEventListener('click', settingsClick);
    document.body.append(userTrigger, settingsItem);

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_notification_preferences' }));
    await waitFor(() => expect(settingsClick).toHaveBeenCalled());
  });
});
