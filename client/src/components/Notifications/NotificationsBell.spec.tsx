import { createStore, Provider } from 'jotai';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { dataService } from 'librechat-data-provider';
import { render, screen } from '@testing-library/react';
import type { TNotification, TNotificationDigestResponse } from 'librechat-data-provider';
import type { UseNotificationsResult } from '~/hooks/useNotifications';
import useNotifications from '~/hooks/useNotifications';
import { notificationsPanelOpenAtom } from './atoms';
import NotificationsBell from './NotificationsBell';

jest.mock('~/hooks/useNotifications', () => ({
  __esModule: true,
  default: jest.fn(),
}));

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      getNotificationDigest: jest.fn(),
    },
  };
});

const mockedUseNotifications = useNotifications as jest.MockedFunction<typeof useNotifications>;
const mockedGetDigest = dataService.getNotificationDigest as jest.MockedFunction<
  typeof dataService.getNotificationDigest
>;

const EMPTY_DIGEST: TNotificationDigestResponse = {
  due: false,
  digest: null,
  preferences: { digest: 'off' },
  settings: { enabled: true, realtime: true, pollingIntervalMs: 60000 },
};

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

function renderBell(open = false) {
  const store = createStore();
  store.set(notificationsPanelOpenAtom, open);
  return render(
    <Provider store={store}>
      <MemoryRouter>
        <NotificationsBell />
      </MemoryRouter>
    </Provider>,
  );
}

describe('NotificationsBell', () => {
  beforeEach(() => {
    mockedGetDigest.mockReset().mockResolvedValue(EMPTY_DIGEST);
  });

  it('shows an unread badge and an accessible trigger label', () => {
    mockNotifications({ unreadCount: 3 });
    renderBell();

    expect(screen.getByRole('button', { name: 'Activity Center, 3 unread' })).toBeInTheDocument();
    expect(screen.getByTestId('activity-center-badge')).toHaveTextContent('3');
  });

  it('caps the badge at 99+', () => {
    mockNotifications({ unreadCount: 250 });
    renderBell();

    expect(screen.getByTestId('activity-center-badge')).toHaveTextContent('99+');
  });

  it('renders nothing when the feature is disabled', () => {
    mockNotifications({ isDisabled: true });
    const { container } = renderBell();

    expect(container).toBeEmptyDOMElement();
  });

  it('lists notifications and marks one read when opened', async () => {
    const markRead = jest.fn();
    mockNotifications({ notifications: [notification()], unreadCount: 1, markRead });
    const user = userEvent.setup();
    renderBell(true);

    const dialog = screen.getByRole('dialog', { name: 'Notifications' });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText('Run finished')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Run finished/ }));
    expect(markRead).toHaveBeenCalledWith('n-1');
  });

  it('marks all read and deletes', async () => {
    const markAllRead = jest.fn();
    const remove = jest.fn();
    mockNotifications({
      notifications: [notification()],
      unreadCount: 1,
      markAllRead,
      remove,
    });
    const user = userEvent.setup();
    renderBell(true);

    await user.click(screen.getByRole('button', { name: 'Mark all as read' }));
    expect(markAllRead).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Delete notification' }));
    expect(remove).toHaveBeenCalledWith('n-1');
  });

  it('shows the empty state with nothing to read', () => {
    mockNotifications({ notifications: [], unreadCount: 0 });
    renderBell(true);

    expect(screen.getByText("You're all caught up.")).toBeInTheDocument();
  });

  it('shows an error state that retries', async () => {
    const refetch = jest.fn();
    mockNotifications({ isError: true, refetch });
    const user = userEvent.setup();
    renderBell(true);

    expect(screen.getByText("We couldn't load your notifications.")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalled();
  });

  it('groups notifications into Today and Earlier', () => {
    mockNotifications({
      notifications: [
        notification({
          id: 'today',
          title: 'Today item',
          createdAt: new Date().toISOString(),
        }),
        notification({ id: 'old', title: 'Earlier item', createdAt: '2024-01-01T00:00:00.000Z' }),
      ],
      unreadCount: 2,
    });
    renderBell(true);

    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Earlier' })).toBeInTheDocument();
    expect(screen.getByText('Today item')).toBeInTheDocument();
    expect(screen.getByText('Earlier item')).toBeInTheDocument();
  });

  it('filters by unread and by notification type, with a clear path back', async () => {
    const user = userEvent.setup();
    mockNotifications({
      notifications: [
        notification({ id: 'u', title: 'Unread agent run', read: false, type: 'agent_run' }),
        notification({ id: 'r', title: 'Read mention', read: true, type: 'mention' }),
      ],
      unreadCount: 1,
    });
    renderBell(true);

    await user.click(screen.getByRole('button', { name: 'Unread' }));
    expect(screen.getByText('Unread agent run')).toBeInTheDocument();
    expect(screen.queryByText('Read mention')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Mentions' }));
    expect(screen.getByText('Read mention')).toBeInTheDocument();
    expect(screen.queryByText('Unread agent run')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByText('Unread agent run')).toBeInTheDocument();
    expect(screen.getByText('Read mention')).toBeInTheDocument();
  });

  it('shows a filtered empty state and lets the reader clear the filter', async () => {
    const user = userEvent.setup();
    mockNotifications({
      notifications: [notification({ id: 'r', title: 'Already read', read: true })],
      unreadCount: 0,
    });
    renderBell(true);

    await user.click(screen.getByRole('button', { name: 'Unread' }));
    expect(screen.getByText('No notifications match this filter.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByText('Already read')).toBeInTheDocument();
  });

  it('marks a notification read from the row action without navigating away', async () => {
    const markRead = jest.fn();
    const user = userEvent.setup();
    mockNotifications({
      notifications: [notification({ link: '/c/abc' })],
      unreadCount: 1,
      markRead,
    });
    renderBell(true);

    await user.click(screen.getByRole('button', { name: 'Mark as read' }));
    expect(markRead).toHaveBeenCalledWith('n-1');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('follows a deep link and closes the panel', async () => {
    const markRead = jest.fn();
    const user = userEvent.setup();
    mockNotifications({
      notifications: [notification({ link: '/c/abc' })],
      unreadCount: 1,
      markRead,
    });
    renderBell(true);

    await user.click(screen.getByRole('button', { name: /Run finished/ }));
    expect(markRead).toHaveBeenCalledWith('n-1');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('renders the digest preview with due status in the Activity Center', async () => {
    mockNotifications({ notifications: [], unreadCount: 0 });
    mockedGetDigest.mockResolvedValue({
      due: true,
      digest: {
        total: 2,
        countsByType: { system: 1, mention: 1 },
        items: [],
        title: 'You have 2 unread notifications',
        body: '1 mention, 1 system\n- [mention] You were mentioned',
      },
      preferences: { digest: 'daily' },
      settings: { enabled: true, realtime: true, pollingIntervalMs: 60000 },
    });
    renderBell(true);

    expect(await screen.findByTestId('activity-center-digest')).toHaveTextContent(
      'You have 2 unread notifications',
    );
    expect(screen.getByTestId('activity-center-digest')).toHaveTextContent(
      '1 mention, 1 system - [mention] You were mentioned',
    );
    expect(screen.getByText("Today's digest is ready to send.")).toBeInTheDocument();
  });

  it('shows the digest empty and error states without breaking the panel', async () => {
    mockNotifications({ notifications: [], unreadCount: 0 });
    const emptyView = renderBell(true);
    expect(await screen.findByText('No unread notifications right now.')).toBeInTheDocument();
    emptyView.unmount();

    mockedGetDigest.mockRejectedValue(new Error('digest down'));
    renderBell(true);
    expect(await screen.findByText("Couldn't load the digest preview.")).toBeInTheDocument();
    expect(screen.getByText("You're all caught up.")).toBeInTheDocument();
  });

  it('announces the unread count through a polite live region', () => {
    mockNotifications({ notifications: [notification()], unreadCount: 2 });
    renderBell(true);

    const status = screen.getByRole('status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveTextContent('Activity Center, 2 unread');
  });

  it('portals its trigger into the bottom-nav slot on the mobile shell', async () => {
    const originalMatchMedia = window.matchMedia;
    (window as unknown as { matchMedia: unknown }).matchMedia = jest
      .fn()
      .mockImplementation((query: string) => ({
        matches: query.includes('max-height: 500px'),
        media: query,
        onchange: null,
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        addListener: jest.fn(),
        removeListener: jest.fn(),
        dispatchEvent: jest.fn(),
      }));
    const slot = document.createElement('div');
    slot.id = 'mobile-nav-activity-slot';
    document.body.appendChild(slot);
    try {
      mockNotifications({ unreadCount: 2 });
      renderBell();

      const trigger = await screen.findByTestId('activity-center-trigger');
      expect(slot).toContainElement(trigger);
      expect(trigger).toHaveClass('h-14');
      expect(trigger).toHaveAttribute('aria-label', 'Activity Center, 2 unread');
    } finally {
      slot.remove();
      (window as unknown as { matchMedia: unknown }).matchMedia = originalMatchMedia;
    }
  });
});
