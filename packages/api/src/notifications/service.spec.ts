import type { NotificationDataSource, NotificationRecord } from './types';
import {
  createNotificationsService,
  NOTIFICATIONS_DEFAULT_PAGE_SIZE,
  NOTIFICATIONS_MAX_PAGE_SIZE,
  serializeNotification,
} from './service';

function record(overrides: Partial<NotificationRecord> = {}): NotificationRecord {
  return {
    _id: 'notif-1',
    userId: 'user-1',
    type: 'system',
    title: 'Hello',
    read: false,
    createdAt: new Date('2024-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

interface MockDataSource extends NotificationDataSource {
  createNotification: jest.Mock;
  listNotifications: jest.Mock;
  countUnreadNotifications: jest.Mock;
  markNotificationRead: jest.Mock;
  markAllNotificationsRead: jest.Mock;
  deleteNotification: jest.Mock;
}

function makeDataSource(overrides: Partial<MockDataSource> = {}): MockDataSource {
  return {
    createNotification: jest.fn(),
    listNotifications: jest.fn().mockResolvedValue([]),
    countUnreadNotifications: jest.fn().mockResolvedValue(0),
    markNotificationRead: jest.fn().mockResolvedValue(null),
    markAllNotificationsRead: jest.fn().mockResolvedValue(0),
    deleteNotification: jest.fn().mockResolvedValue(false),
    ...overrides,
  } as MockDataSource;
}

describe('serializeNotification', () => {
  it('maps a storage row to the Mongoose-free wire shape', () => {
    expect(serializeNotification(record({ body: 'b', link: '/c/x' }))).toEqual({
      id: 'notif-1',
      type: 'system',
      title: 'Hello',
      body: 'b',
      link: '/c/x',
      read: false,
      readAt: null,
      data: undefined,
      createdAt: '2024-01-01T00:00:00.000Z',
    });
  });

  it('stringifies ObjectId-like ids and normalizes invalid dates to null', () => {
    const serialized = serializeNotification(
      record({ _id: { toString: () => 'abc123' }, readAt: 'not-a-date' }),
    );
    expect(serialized.id).toBe('abc123');
    expect(serialized.readAt).toBeNull();
  });
});

describe('createNotificationsService', () => {
  it('over-fetches one row to compute hasMore and slices the page', async () => {
    const rows = Array.from({ length: 3 }, (_, i) =>
      record({ _id: `n-${i}`, createdAt: new Date(2024, 0, i + 1) }),
    );
    const dataSource = makeDataSource({
      listNotifications: jest.fn().mockResolvedValue(rows),
      countUnreadNotifications: jest.fn().mockResolvedValue(7),
    });
    const service = createNotificationsService({ notifications: dataSource });

    const page = await service.list('user-1', { limit: 2, page: 1 });

    expect(dataSource.listNotifications).toHaveBeenCalledWith('user-1', {
      unreadOnly: undefined,
      limit: 3,
      skip: 0,
    });
    expect(page.notifications.map((n) => n.id)).toEqual(['n-0', 'n-1']);
    expect(page.unreadCount).toBe(7);
    expect(page.hasMore).toBe(true);
  });

  it('reports no more rows on the final page', async () => {
    const rows = Array.from({ length: 4 }, (_, i) => record({ _id: `n-${i}` }));
    const dataSource = makeDataSource({
      listNotifications: jest.fn().mockResolvedValue(rows),
    });
    const service = createNotificationsService({ notifications: dataSource });

    const page = await service.list('user-1', { limit: 2, page: 2 });
    expect(page.notifications.map((n) => n.id)).toEqual(['n-2', 'n-3']);
    expect(page.hasMore).toBe(false);
    expect(dataSource.listNotifications).toHaveBeenCalledWith('user-1', {
      unreadOnly: undefined,
      limit: 3,
      skip: 2,
    });
  });

  it('pages past the old 200-row cap by passing skip through', async () => {
    const dataSource = makeDataSource();
    const service = createNotificationsService({ notifications: dataSource });

    await service.list('user-1', { limit: 50, page: 5 });
    expect(dataSource.listNotifications).toHaveBeenLastCalledWith('user-1', {
      unreadOnly: undefined,
      limit: 51,
      skip: 200,
    });
  });

  it('clamps page size to the data-schemas maximum and defaults invalid input', async () => {
    const dataSource = makeDataSource();
    const service = createNotificationsService({ notifications: dataSource });

    await service.list('user-1', { limit: 5000 });
    expect(dataSource.listNotifications).toHaveBeenLastCalledWith('user-1', {
      unreadOnly: undefined,
      limit: NOTIFICATIONS_MAX_PAGE_SIZE + 1,
      skip: 0,
    });

    await service.list('user-1', { limit: -1, page: 0 });
    expect(dataSource.listNotifications).toHaveBeenLastCalledWith('user-1', {
      unreadOnly: undefined,
      limit: NOTIFICATIONS_DEFAULT_PAGE_SIZE + 1,
      skip: 0,
    });
  });

  it('creates, marks, deletes and counts through the injected data source', async () => {
    const created = record({ _id: 'new', title: 'Created' });
    const dataSource = makeDataSource({
      createNotification: jest.fn().mockResolvedValue(created),
      markNotificationRead: jest
        .fn()
        .mockResolvedValueOnce(record({ _id: 'n-1', read: true }))
        .mockResolvedValueOnce(null),
      markAllNotificationsRead: jest.fn().mockResolvedValue(4),
      deleteNotification: jest.fn().mockResolvedValue(true),
      countUnreadNotifications: jest.fn().mockResolvedValue(9),
    });
    const service = createNotificationsService({ notifications: dataSource });

    expect((await service.create('user-1', { type: 'agent_run', title: 'Created' })).id).toBe(
      'new',
    );
    expect(dataSource.createNotification).toHaveBeenCalledWith({
      userId: 'user-1',
      type: 'agent_run',
      title: 'Created',
      body: undefined,
      link: undefined,
      data: undefined,
    });

    expect((await service.markRead('user-1', 'n-1'))?.read).toBe(true);
    expect(await service.markRead('user-1', 'missing')).toBeNull();
    expect(await service.markAllRead('user-1')).toBe(4);
    expect(await service.remove('user-1', 'n-1')).toBe(true);
    expect(await service.unreadCount('user-1')).toBe(9);
  });

  it('builds the unread digest preview and marks it due once per local day', async () => {
    const dataSource = makeDataSource({
      listNotifications: jest.fn().mockResolvedValue([
        record({
          _id: 'n-1',
          type: 'system',
          title: 'Reminder: pay GST',
          createdAt: new Date('2026-12-26T03:00:00.000Z'),
        }),
        record({
          _id: 'n-2',
          type: 'agent_run',
          title: 'Run finished',
          createdAt: new Date('2026-12-26T04:00:00.000Z'),
        }),
        record({ _id: 'n-3', type: 'system', title: 'Read', read: true }),
      ]),
    });
    const now = new Date('2026-12-26T12:00:00.000Z');
    const service = createNotificationsService({
      notifications: dataSource,
      getPreferences: jest.fn().mockResolvedValue({ digest: 'daily', locale: 'hi' }),
      now: () => now,
    });

    const result = await service.digest?.('user-1');

    expect(dataSource.listNotifications).toHaveBeenCalledWith('user-1', {
      unreadOnly: true,
      limit: 100,
    });
    expect(result?.due).toBe(true);
    expect(result?.preferences).toEqual({ digest: 'daily', locale: 'hi' });
    expect(result?.digest).toMatchObject({
      total: 2,
      countsByType: { agent_run: 1, system: 1 },
      title: 'आपके पास 2 अपठित सूचनाएँ हैं',
      locale: 'hi',
    });
    expect(result?.digest?.items.map((item) => item.id)).toEqual(['n-2', 'n-1']);

    const alreadySent = createNotificationsService({
      notifications: dataSource,
      getPreferences: jest.fn().mockResolvedValue({
        digest: 'daily',
        digestLastSentAt: new Date('2026-12-26T01:00:00.000Z'),
      }),
      now: () => now,
    });
    expect((await alreadySent.digest?.('user-1'))?.due).toBe(false);
  });

  it('degrades a failing digest preference read to off without throwing', async () => {
    const dataSource = makeDataSource({ listNotifications: jest.fn().mockResolvedValue([]) });
    const service = createNotificationsService({
      notifications: dataSource,
      getPreferences: jest.fn().mockRejectedValue(new Error('db down')),
    });

    const result = await service.digest?.('user-1');
    expect(result).toEqual({ due: false, digest: null, preferences: { digest: 'off' } });
  });

  it('fires the onCreated seam per creation and survives a rejecting hook', async () => {
    const created = record({ _id: 'new', title: 'Created' });
    const dataSource = makeDataSource({
      createNotification: jest.fn().mockResolvedValue(created),
    });
    const onCreated = jest.fn();
    const service = createNotificationsService({ notifications: dataSource, onCreated });

    const notification = await service.create('user-1', { type: 'agent_run', title: 'Created' });

    expect(onCreated).toHaveBeenCalledWith('user-1', notification);

    const rejecting = createNotificationsService({
      notifications: makeDataSource({
        createNotification: jest.fn().mockResolvedValue(created),
      }),
      onCreated: () => {
        throw new Error('hook exploded');
      },
    });
    await expect(
      rejecting.create('user-1', { type: 'agent_run', title: 'Created' }),
    ).resolves.toMatchObject({ id: 'new' });
  });
});

describe('createNotificationsService cursor pagination', () => {
  it('forwards cursor and returns items + nextCursor for a full page', async () => {
    const rows = Array.from({ length: 3 }, (_, i) =>
      record({
        _id: `507f1f77bcf86cd79943901${i}`,
        createdAt: new Date(2024, 0, i + 1),
      }),
    );
    const dataSource = makeDataSource({
      listNotifications: jest.fn().mockResolvedValue(rows),
    });
    const service = createNotificationsService({ notifications: dataSource });

    const page = await service.list('user-1', { limit: 2, cursor: 'opaque-cursor' });

    expect(dataSource.listNotifications).toHaveBeenCalledWith('user-1', {
      unreadOnly: undefined,
      limit: 3,
      cursor: 'opaque-cursor',
    });
    expect(page.notifications).toHaveLength(2);
    expect(page.items).toEqual(page.notifications);
    expect(page.hasMore).toBe(true);
    expect(typeof page.nextCursor).toBe('string');
  });

  it('returns null nextCursor on the final cursor page', async () => {
    const dataSource = makeDataSource({
      listNotifications: jest.fn().mockResolvedValue([record()]),
    });
    const service = createNotificationsService({ notifications: dataSource });
    const page = await service.list('user-1', { limit: 2, cursor: 'opaque-cursor' });
    expect(page.hasMore).toBe(false);
    expect(page.nextCursor).toBeNull();
  });

  it('returns the existing notification when a dedupe key is already stored (NOT-01)', async () => {
    const dataSource = makeDataSource();
    const findNotificationByDedupeKey = jest
      .fn()
      .mockResolvedValueOnce(record({ _id: 'existing', title: 'Already here' }));
    const service = createNotificationsService({
      notifications: dataSource,
      findNotificationByDedupeKey,
    });
    const result = await service.create('user-1', {
      type: 'agent_run',
      title: 'Workflow run completed',
      data: { dedupeKey: 'workflow_run:run-1:run.completed' },
    });
    expect(findNotificationByDedupeKey).toHaveBeenCalledWith(
      'user-1',
      'workflow_run:run-1:run.completed',
    );
    expect(dataSource.createNotification).not.toHaveBeenCalled();
    expect(result.id).toBe('existing');

    findNotificationByDedupeKey.mockResolvedValueOnce(null);
    dataSource.createNotification.mockResolvedValueOnce(record({ _id: 'new' }));
    const created = await service.create('user-1', {
      type: 'agent_run',
      title: 'Workflow run completed',
      data: { dedupeKey: 'workflow_run:run-2:run.completed' },
    });
    expect(dataSource.createNotification).toHaveBeenCalledTimes(1);
    expect(created.id).toBe('new');
  });
});
