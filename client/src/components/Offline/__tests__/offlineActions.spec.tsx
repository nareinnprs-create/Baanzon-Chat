import { Provider, createStore } from 'jotai';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { OfflineAction, OfflineActionStorage } from '~/hooks/useOfflineQueue';
import {
  MAX_OFFLINE_ACTIONS,
  createOfflineActionQueue,
  getOfflineActionQueue,
  useOfflineActions,
} from '~/hooks/useOfflineQueue';

const memoryStorage = (): OfflineActionStorage & { raw: () => string | null } => {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    raw: () => map.get('test-actions') ?? null,
  };
};

const makeQueue = (options?: { online?: () => boolean; maxSize?: number }) => {
  const storage = memoryStorage();
  let ids = 0;
  let clock = 0;
  const queue = createOfflineActionQueue({
    storage,
    key: 'test-actions',
    maxSize: options?.maxSize,
    isOnline: options?.online ?? (() => true),
    now: () => ++clock,
    createId: () => `action-${++ids}`,
  });
  return { queue, storage };
};

const setOnline = (online: boolean): void => {
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: online });
};

describe('offline action queue', () => {
  it('enqueues, persists and lists feature actions in order', () => {
    const { queue, storage } = makeQueue();

    const first = queue.enqueue({ type: 'task.complete', payload: { id: 't1' } });
    const second = queue.enqueue({ type: 'note.save', payload: { id: 'n1', text: 'hi' } });

    expect(first.id).toBe('action-1');
    expect(second.id).toBe('action-2');
    expect(queue.list().map((item) => item.type)).toEqual(['task.complete', 'note.save']);
    expect(JSON.parse(storage.raw() ?? '[]')).toHaveLength(2);
  });

  it('deduplicates by explicit dedupeKey and refreshes the payload', () => {
    const { queue } = makeQueue();
    queue.enqueue({ type: 'note.save', dedupeKey: 'note:n1', payload: { id: 'n1', text: 'a' } });
    queue.enqueue({ type: 'note.save', dedupeKey: 'note:n1', payload: { id: 'n1', text: 'ab' } });

    expect(queue.list()).toHaveLength(1);
    expect(queue.list()[0].payload).toEqual({ id: 'n1', text: 'ab' });
  });

  it('deduplicates identical type+payload when no dedupeKey is given', () => {
    const { queue } = makeQueue();
    queue.enqueue({ type: 'habit.checkin', payload: { habitId: 'h1', date: '2026-12-22' } });
    queue.enqueue({ type: 'habit.checkin', payload: { habitId: 'h1', date: '2026-12-22' } });
    queue.enqueue({ type: 'habit.checkin', payload: { habitId: 'h2', date: '2026-12-22' } });

    expect(queue.list()).toHaveLength(2);
  });

  it('resets a failed duplicate back to pending and clears its error', async () => {
    const { queue } = makeQueue();
    queue.enqueue({ type: 'task.complete', dedupeKey: 'task:t1', payload: { id: 't1' } });
    await queue.flush(() => {
      throw new Error('network down');
    });
    expect(queue.list()[0]).toMatchObject({ status: 'failed', error: 'network down' });

    queue.enqueue({ type: 'task.complete', dedupeKey: 'task:t1', payload: { id: 't1' } });

    expect(queue.list()).toHaveLength(1);
    expect(queue.list()[0].status).toBe('pending');
    expect(queue.list()[0].error).toBeUndefined();
  });

  it('rejects new actions once the max size is reached', () => {
    const { queue } = makeQueue({ maxSize: 2 });
    queue.enqueue({ type: 'a' });
    queue.enqueue({ type: 'b' });

    expect(() => queue.enqueue({ type: 'c' })).toThrow('Offline action queue is full');
    expect(queue.list()).toHaveLength(2);
  });

  it('defaults max size to MAX_OFFLINE_ACTIONS', () => {
    expect(MAX_OFFLINE_ACTIONS).toBe(50);
    const { queue } = makeQueue();
    for (let i = 0; i < MAX_OFFLINE_ACTIONS; i++) {
      queue.enqueue({ type: 'task.complete', payload: { id: i } });
    }
    expect(() => queue.enqueue({ type: 'task.complete', payload: { id: 'overflow' } })).toThrow(
      'Offline action queue is full',
    );
  });

  it('drains in order, removes accepted actions and records errors for failures', async () => {
    const { queue, storage } = makeQueue();
    queue.enqueue({ type: 'task.complete', payload: { id: 't1' } });
    queue.enqueue({ type: 'note.save', payload: { id: 'n1' } });
    queue.enqueue({ type: 'today.refresh' });
    const seen: string[] = [];
    const handler = jest.fn(async (action: { type: string }) => {
      seen.push(action.type);
      if (action.type === 'note.save') {
        throw new Error('500');
      }
      return true;
    });

    const result = await queue.flush(handler);

    expect(seen).toEqual(['task.complete', 'note.save', 'today.refresh']);
    expect(result.sent).toEqual(['action-1', 'action-3']);
    expect(result.failed).toEqual(['action-2']);
    expect(result.remaining).toHaveLength(1);
    expect(result.remaining[0]).toMatchObject({
      type: 'note.save',
      status: 'failed',
      error: '500',
      attempts: 1,
    });
    expect(JSON.parse(storage.raw() ?? '[]')).toHaveLength(1);
  });

  it('retries failed actions on the next flush and treats false as a failure', async () => {
    const { queue } = makeQueue();
    queue.enqueue({ type: 'note.save', payload: { id: 'n1' } });
    await queue.flush(async () => false);
    expect(queue.list()[0]).toMatchObject({ status: 'failed', error: 'Action was not accepted' });

    const result = await queue.flush(async () => true);
    expect(result.sent).toEqual(['action-1']);
    expect(queue.list()).toEqual([]);
  });

  it('does not drain while offline', async () => {
    const { queue } = makeQueue({ online: () => false });
    queue.enqueue({ type: 'task.complete', payload: { id: 't1' } });
    const handler = jest.fn(async () => true);

    const result = await queue.flush(handler);

    expect(handler).not.toHaveBeenCalled();
    expect(result.attempted).toBe(0);
    expect(result.remaining).toHaveLength(1);
  });

  it('does not drain without a handler', async () => {
    const { queue } = makeQueue();
    queue.enqueue({ type: 'task.complete', payload: { id: 't1' } });

    const result = await queue.flush();

    expect(result.attempted).toBe(0);
    expect(queue.list()).toHaveLength(1);
  });

  it('deduplicates concurrent flushes', async () => {
    const { queue } = makeQueue();
    queue.enqueue({ type: 'task.complete', payload: { id: 't1' } });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const handler = jest.fn(async () => {
      await gate;
      return true;
    });

    const first = queue.flush(handler);
    const second = queue.flush(handler);
    release();
    const [a, b] = await Promise.all([first, second]);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(a.sent).toEqual(['action-1']);
    expect(b.sent).toEqual(['action-1']);
  });

  it('clears failed errors back to pending and can remove or clear entries', async () => {
    const { queue } = makeQueue();
    queue.enqueue({ type: 'note.save', payload: { id: 'n1' } });
    queue.enqueue({ type: 'note.save', payload: { id: 'n2' } });
    await queue.flush(async () => {
      throw new Error('down');
    });
    expect(queue.list().every((item) => item.status === 'failed')).toBe(true);

    expect(queue.clearErrors()).toBe(2);
    expect(queue.list().map((item) => item.status)).toEqual(['pending', 'pending']);
    expect(queue.list().every((item) => item.error === undefined)).toBe(true);

    queue.remove('action-1');
    expect(queue.list().map((item) => item.id)).toEqual(['action-2']);
    queue.clear();
    expect(queue.list()).toEqual([]);
  });

  it('starts empty when stored JSON is corrupt or malformed', () => {
    const storage = memoryStorage();
    storage.setItem('test-actions', '{oops');
    expect(
      createOfflineActionQueue({ storage, key: 'test-actions', isOnline: () => false }).list(),
    ).toEqual([]);

    storage.setItem('test-actions', JSON.stringify([{ id: 1 }, { id: 'ok', type: 'x' }]));
    expect(
      createOfflineActionQueue({ storage, key: 'test-actions', isOnline: () => false }).list(),
    ).toEqual([]);
  });

  it('notifies subscribers on every change and stops after unsubscribe', () => {
    const { queue } = makeQueue();
    const seen: number[] = [];
    const unsubscribe = queue.subscribe((actions) => seen.push(actions.length));

    queue.enqueue({ type: 'a' });
    queue.enqueue({ type: 'b' });
    unsubscribe();
    queue.enqueue({ type: 'c' });

    expect(seen).toEqual([0, 1, 2]);
  });
});

describe('useOfflineActions', () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={createStore()}>{children}</Provider>
  );

  beforeEach(() => {
    localStorage.clear();
    getOfflineActionQueue().clear();
    getOfflineActionQueue().setHandler(null);
    setOnline(false);
  });

  afterEach(() => {
    getOfflineActionQueue().clear();
    getOfflineActionQueue().setHandler(null);
    setOnline(true);
  });

  it('queues while offline and auto-drains on reconnect', async () => {
    const handler = jest.fn(async (_action: OfflineAction) => true);
    const { result } = renderHook(() => useOfflineActions(handler), { wrapper });
    await waitFor(() => expect(result.current.isOnline).toBe(false));

    act(() => {
      result.current.enqueueAction({ type: 'task.complete', payload: { id: 't1' } });
    });
    expect(result.current.pendingCount).toBe(1);
    expect(handler).not.toHaveBeenCalled();

    await act(async () => {
      setOnline(true);
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => expect(handler).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.actions).toHaveLength(0));
    expect(handler.mock.calls[0][0]).toMatchObject({
      type: 'task.complete',
      payload: { id: 't1' },
    });
  });

  it('surfaces failures and recovers after clearErrors + flush', async () => {
    const handler = jest.fn(async (_action: OfflineAction): Promise<boolean> => {
      throw new Error('server 503');
    });
    const { result } = renderHook(() => useOfflineActions(handler), { wrapper });
    await waitFor(() => expect(result.current.isOnline).toBe(false));

    await act(async () => {
      result.current.enqueueAction({ type: 'note.save', payload: { id: 'n1' } });
      setOnline(true);
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => expect(result.current.failedCount).toBe(1));
    expect(result.current.actions[0].error).toBe('server 503');

    act(() => {
      expect(result.current.clearErrors()).toBe(1);
    });
    expect(result.current.failedCount).toBe(0);
    expect(result.current.pendingCount).toBe(1);

    handler.mockImplementation(async () => true);
    await act(async () => {
      await result.current.flush();
    });
    expect(result.current.actions).toHaveLength(0);
  });
});
