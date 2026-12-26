import type { NotificationDataSource, NotificationRecord } from './types';
import { createDigestDelivery } from './delivery';

function record(overrides: Partial<NotificationRecord> = {}): NotificationRecord {
  return {
    _id: 'notif-1',
    userId: 'user-1',
    type: 'system',
    title: 'Reminder',
    read: false,
    createdAt: new Date('2026-12-26T03:00:00.000Z'),
    ...overrides,
  };
}

function makeDataSource(rows: NotificationRecord[] = [record()]): NotificationDataSource & {
  listNotifications: jest.Mock;
} {
  return {
    createNotification: jest.fn(),
    listNotifications: jest.fn().mockResolvedValue(rows),
    countUnreadNotifications: jest.fn().mockResolvedValue(rows.filter((r) => !r.read).length),
    markNotificationRead: jest.fn(),
    markAllNotificationsRead: jest.fn(),
    deleteNotification: jest.fn(),
  } as unknown as NotificationDataSource & { listNotifications: jest.Mock };
}

const NOW = new Date('2026-12-26T12:00:00.000Z');
const logger = { error: jest.fn(), warn: jest.fn() };

function makeDelivery(overrides: Partial<Parameters<typeof createDigestDelivery>[0]> = {}) {
  const notifications = overrides.notifications ?? makeDataSource();
  const markDigestSent = overrides.markDigestSent ?? jest.fn().mockResolvedValue(true);
  const sender =
    overrides.sender === undefined
      ? { channel: 'email', send: jest.fn().mockResolvedValue(true) }
      : overrides.sender;
  const delivery = createDigestDelivery({
    notifications,
    getPreferences:
      overrides.getPreferences ?? jest.fn().mockResolvedValue({ digest: 'daily', locale: 'en' }),
    markDigestSent,
    sender,
    listCandidates: overrides.listCandidates,
    lock: overrides.lock,
    lockKey: overrides.lockKey,
    lockTtlMs: overrides.lockTtlMs,
    now: overrides.now ?? (() => NOW),
    logger,
  });
  return { delivery, notifications, markDigestSent, sender };
}

describe('createDigestDelivery', () => {
  beforeEach(() => {
    logger.error.mockClear();
  });

  it('dry-run builds the digest but never sends or marks it sent', async () => {
    const { delivery, markDigestSent, sender } = makeDelivery();

    const result = await delivery.deliverDueDigest('user-1', { dryRun: true });

    expect(result.delivery).toBe('dry_run');
    expect(result.due).toBe(true);
    expect(result.markedSent).toBe(false);
    expect(result.digest?.total).toBe(1);
    expect(result.digest?.title).toBe('You have 1 unread notification');
    expect(sender?.send).not.toHaveBeenCalled();
    expect(markDigestSent).not.toHaveBeenCalled();
  });

  it('reports not_configured without faking success when no sender is wired', async () => {
    const { delivery, markDigestSent } = makeDelivery({ sender: null });

    const result = await delivery.deliverDueDigest('user-1');

    expect(result.delivery).toBe('not_configured');
    expect(result.due).toBe(true);
    expect(result.digest).not.toBeNull();
    expect(result.markedSent).toBe(false);
    expect(markDigestSent).not.toHaveBeenCalled();
    expect(delivery.isConfigured()).toBe(false);
  });

  it('sends the digest and marks digestLastSentAt only after delivery succeeds', async () => {
    const { delivery, markDigestSent, sender } = makeDelivery();

    const result = await delivery.deliverDueDigest('user-1', {
      recipient: { id: 'user-1', email: 'a@example.com', name: 'Asha' },
    });

    expect(result.delivery).toBe('sent');
    expect(result.markedSent).toBe(true);
    expect(sender?.send).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        recipient: { id: 'user-1', email: 'a@example.com', name: 'Asha' },
        subject: 'You have 1 unread notification',
        digest: expect.objectContaining({ total: 1 }),
      }),
    );
    expect(markDigestSent).toHaveBeenCalledWith('user-1', NOW);
  });

  it('does not mark sent when the sender throws or returns false', async () => {
    const throwing = makeDelivery({
      sender: { channel: 'email', send: jest.fn().mockRejectedValue(new Error('smtp down')) },
    });
    const failed = await throwing.delivery.deliverDueDigest('user-1');
    expect(failed.delivery).toBe('failed');
    expect(failed.error).toBe('smtp down');
    expect(failed.markedSent).toBe(false);
    expect(throwing.markDigestSent).not.toHaveBeenCalled();

    const refusing = makeDelivery({
      sender: { channel: 'email', send: jest.fn().mockResolvedValue(false) },
    });
    const refused = await refusing.delivery.deliverDueDigest('user-1');
    expect(refused.delivery).toBe('failed');
    expect(refused.markedSent).toBe(false);
    expect(refusing.markDigestSent).not.toHaveBeenCalled();
  });

  it('keeps delivery sent when marking fails but reports markedSent false', async () => {
    const { delivery } = makeDelivery({
      markDigestSent: jest.fn().mockRejectedValue(new Error('write failed')),
    });

    const result = await delivery.deliverDueDigest('user-1');

    expect(result.delivery).toBe('sent');
    expect(result.markedSent).toBe(false);
    expect(result.error).toBe('write failed');
  });

  it('skips users who are off, already sent today, or have nothing unread', async () => {
    const off = makeDelivery({
      getPreferences: jest.fn().mockResolvedValue({ digest: 'off' }),
    });
    expect((await off.delivery.deliverDueDigest('user-1')).delivery).toBe('not_due');
    expect(off.markDigestSent).not.toHaveBeenCalled();

    const sentToday = makeDelivery({
      getPreferences: jest.fn().mockResolvedValue({
        digest: 'daily',
        digestLastSentAt: new Date('2026-12-26T01:00:00.000Z'),
      }),
    });
    expect((await sentToday.delivery.deliverDueDigest('user-1')).delivery).toBe('not_due');
    expect(sentToday.markDigestSent).not.toHaveBeenCalled();

    const empty = makeDelivery({
      notifications: makeDataSource([record({ read: true })]),
    });
    const emptyResult = await empty.delivery.deliverDueDigest('user-1');
    expect(emptyResult.delivery).toBe('empty');
    expect(emptyResult.markedSent).toBe(false);
    expect(empty.markDigestSent).not.toHaveBeenCalled();
  });

  it('fails closed when preferences cannot be read', async () => {
    const { delivery, markDigestSent, sender } = makeDelivery({
      getPreferences: jest.fn().mockRejectedValue(new Error('db down')),
    });

    const result = await delivery.deliverDueDigest('user-1');

    expect(result.delivery).toBe('failed');
    expect(result.due).toBe(false);
    expect(sender?.send).not.toHaveBeenCalled();
    expect(markDigestSent).not.toHaveBeenCalled();
  });

  it('runs a candidate pass with dry-run and mixed outcomes', async () => {
    const candidates = [
      { id: 'u-1', email: 'a@example.com' },
      { id: 'u-2', email: 'b@example.com' },
      { id: 'u-3', email: 'c@example.com' },
    ];
    const getPreferences = jest.fn(async (userId: string) =>
      userId === 'u-2'
        ? { digest: 'daily' as const, digestLastSentAt: new Date('2026-12-26T01:00:00.000Z') }
        : { digest: 'daily' as const },
    );
    const { delivery, markDigestSent } = makeDelivery({
      getPreferences,
      listCandidates: jest.fn().mockResolvedValue(candidates),
    });

    const dry = await delivery.runDueDigests({ dryRun: true });
    expect(dry).toMatchObject({
      dryRun: true,
      candidates: 3,
      wouldSend: 2,
      notDue: 1,
      sent: 0,
      failed: 0,
    });
    expect(markDigestSent).not.toHaveBeenCalled();

    const live = await delivery.runDueDigests();
    expect(live).toMatchObject({ dryRun: false, candidates: 3, sent: 2, notDue: 1 });
    expect(markDigestSent).toHaveBeenCalledTimes(2);
    expect(markDigestSent).toHaveBeenCalledWith('u-1', NOW);
    expect(markDigestSent).toHaveBeenCalledWith('u-3', NOW);
  });

  it('counts not_configured in a live candidate pass', async () => {
    const { delivery } = makeDelivery({
      sender: null,
      listCandidates: jest.fn().mockResolvedValue([{ id: 'u-1' }]),
    });

    const result = await delivery.runDueDigests();

    expect(result).toMatchObject({ candidates: 1, notConfigured: 1, sent: 0, locked: false });
  });

  it('localizes the delivered digest body and subject from user preferences', async () => {
    const { delivery, sender } = makeDelivery({
      getPreferences: jest.fn().mockResolvedValue({ digest: 'daily', locale: 'hi' }),
    });

    const result = await delivery.deliverDueDigest('user-1');

    expect(result.digest?.locale).toBe('hi');
    expect(result.digest?.title).toBe('आपकी 1 अपठित सूचना है');
    expect(sender?.send).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: 'आपकी 1 अपठित सूचना है',
        digest: expect.objectContaining({ locale: 'hi' }),
      }),
    );
  });

  it('skips the pass when another replica holds the shared lock', async () => {
    const lock = {
      acquire: jest.fn().mockResolvedValue(null),
      release: jest.fn(),
    };
    const listCandidates = jest.fn().mockResolvedValue([{ id: 'u-1' }]);
    const { delivery, sender, markDigestSent } = makeDelivery({
      lock,
      lockKey: 'digest:test',
      lockTtlMs: 120000,
      listCandidates,
    });

    const result = await delivery.runDueDigests();

    expect(lock.acquire).toHaveBeenCalledWith('digest:test', 120000);
    expect(lock.release).not.toHaveBeenCalled();
    expect(listCandidates).not.toHaveBeenCalled();
    expect(sender?.send).not.toHaveBeenCalled();
    expect(markDigestSent).not.toHaveBeenCalled();
    expect(result).toMatchObject({ locked: true, candidates: 0, sent: 0 });
  });

  it('acquires and releases the shared lock around a pass', async () => {
    const lock = {
      acquire: jest.fn().mockResolvedValue('token-1'),
      release: jest.fn().mockResolvedValue(undefined),
    };
    const { delivery } = makeDelivery({
      lock,
      lockKey: 'digest:test',
      listCandidates: jest.fn().mockResolvedValue([{ id: 'u-1' }]),
    });

    const result = await delivery.runDueDigests();

    expect(lock.acquire).toHaveBeenCalledWith('digest:test', 300000);
    expect(lock.release).toHaveBeenCalledWith('digest:test', 'token-1');
    expect(result).toMatchObject({ locked: false, sent: 1 });
  });

  it('releases the shared lock when the candidate pass throws', async () => {
    const lock = {
      acquire: jest.fn().mockResolvedValue('token-2'),
      release: jest.fn().mockResolvedValue(undefined),
    };
    const { delivery } = makeDelivery({
      lock,
      listCandidates: jest.fn().mockRejectedValue(new Error('db down')),
    });

    await expect(delivery.runDueDigests()).rejects.toThrow('db down');
    expect(lock.release).toHaveBeenCalledWith('notifications:digest:lock', 'token-2');
  });

  it('falls back to the in-process guard when the shared lock throws or is absent', async () => {
    const failingLock = {
      acquire: jest.fn().mockRejectedValue(new Error('redis down')),
      release: jest.fn(),
    };
    const { delivery } = makeDelivery({
      lock: failingLock,
      listCandidates: jest.fn().mockResolvedValue([{ id: 'u-1' }]),
    });

    const result = await delivery.runDueDigests();
    expect(result).toMatchObject({ locked: false, sent: 1 });
    expect(failingLock.release).not.toHaveBeenCalled();

    let releaseCandidate: (() => void) | undefined;
    const waiting = new Promise<void>((resolve) => {
      releaseCandidate = resolve;
    });
    const listCandidates = jest.fn(async () => {
      await waiting;
      return [];
    });
    const inProcess = makeDelivery({ lock: null, listCandidates });
    const first = inProcess.delivery.runDueDigests();
    const second = await inProcess.delivery.runDueDigests();
    expect(second).toMatchObject({ locked: true, candidates: 0 });
    releaseCandidate?.();
    await expect(first).resolves.toMatchObject({ locked: false });
  });
});
