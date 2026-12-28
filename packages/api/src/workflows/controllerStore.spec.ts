import type {
  WorkflowControllableRun,
  WorkflowControlDurableStore,
  WorkflowControlRecord,
  WorkflowControlRedisClient,
} from './controllerStore';
import {
  createInMemoryWorkflowControllerStore,
  createRedisWorkflowControllerStore,
  createWorkflowControllerStore,
  WORKFLOW_CONTROL_CHANNEL,
} from './controllerStore';

class FakeControlBus {
  readonly clients: FakeControlClient[] = [];
  readonly keys = new Map<string, string>();

  createClient(): FakeControlClient {
    const client = new FakeControlClient(this);
    this.clients.push(client);
    return client;
  }

  publish(channel: string, message: string): number {
    let delivered = 0;
    for (const client of this.clients) {
      if (!client.channels.has(channel)) {
        continue;
      }
      delivered += 1;
      for (const listener of [...(client.listeners.get('message') ?? [])]) {
        listener(channel, message);
      }
    }
    return delivered;
  }
}

class FakeControlClient implements WorkflowControlRedisClient {
  readonly channels = new Set<string>();
  readonly listeners = new Map<string, Set<(...args: string[]) => void>>();
  failPublish = false;
  failSubscribe = false;
  disconnect = jest.fn();

  constructor(private readonly bus: FakeControlBus) {}

  async publish(channel: string, message: string): Promise<number> {
    if (this.failPublish) {
      throw new Error('redis down');
    }
    return this.bus.publish(channel, message);
  }

  async subscribe(channel: string): Promise<number> {
    if (this.failSubscribe) {
      throw new Error('subscribe failed');
    }
    this.channels.add(channel);
    return 1;
  }

  async unsubscribe(channel: string): Promise<number> {
    this.channels.delete(channel);
    return 1;
  }

  async set(key: string, value: string): Promise<'OK'> {
    this.bus.keys.set(key, value);
    return 'OK';
  }

  async get(key: string): Promise<string | null> {
    return this.bus.keys.get(key) ?? null;
  }

  async del(key: string): Promise<number> {
    return this.bus.keys.delete(key) ? 1 : 0;
  }

  async exists(key: string): Promise<number> {
    return this.bus.keys.has(key) ? 1 : 0;
  }

  on(event: string, listener: (...args: string[]) => void): this {
    const set = this.listeners.get(event) ?? new Set();
    set.add(listener);
    this.listeners.set(event, set);
    return this;
  }

  off(event: string, listener: (...args: string[]) => void): this {
    this.listeners.get(event)?.delete(listener);
    return this;
  }

  emit(event: string, ...args: string[]): void {
    for (const listener of [...(this.listeners.get(event) ?? [])]) {
      listener(...args);
    }
  }

  simulateDisconnect(): void {
    this.channels.clear();
    this.emit('reconnect');
  }
}

function makeController() {
  const calls: string[] = [];
  const controller: WorkflowControllableRun & {
    calls: string[];
    cancelled: boolean;
    approved: number;
    rejected: string[];
  } = {
    calls,
    cancelled: false,
    approved: 0,
    rejected: [],
    pause() {
      calls.push('pause');
    },
    resume() {
      calls.push('resume');
    },
    cancel(reason?: string) {
      calls.push(`cancel:${reason ?? ''}`);
      this.cancelled = true;
    },
    approve() {
      calls.push('approve');
      this.approved += 1;
    },
    reject(reason?: string) {
      calls.push(`reject:${reason ?? ''}`);
      this.rejected.push(reason ?? '');
    },
    isCancelled() {
      return this.cancelled;
    },
  };
  return controller;
}

describe('createInMemoryWorkflowControllerStore', () => {
  it('controls registered runs and releases them on cancel/release', async () => {
    const store = createInMemoryWorkflowControllerStore();
    const controller = makeController();
    await store.register('u1', 'r1', controller);

    expect(await store.pause('u1', 'r1')).toBe(true);
    expect(await store.resume('u1', 'r1')).toBe(true);
    expect(await store.approve('u1', 'r1')).toBe(true);
    expect(await store.reject('u1', 'r1', 'no')).toBe(true);
    expect(await store.pause('u1', 'missing')).toBe(false);
    expect(await store.cancel('u1', 'r1', 'stop')).toBe(true);
    expect(controller.calls).toEqual(['pause', 'resume', 'approve', 'reject:no', 'cancel:stop']);
    expect(await store.pause('u1', 'r1')).toBe(false);

    const other = makeController();
    await store.register('u1', 'r2', other);
    await store.release('u1', 'r2');
    expect(await store.pause('u1', 'r2')).toBe(false);
  });

  it('defaults to the in-memory store when Redis clients are absent', async () => {
    const store = createWorkflowControllerStore();
    const controller = makeController();
    await store.register('u1', 'r1', controller);
    expect(await store.pause('u1', 'r1')).toBe(true);
    expect(controller.calls).toEqual(['pause']);
  });
});

describe('createRedisWorkflowControllerStore', () => {
  it('controls a run owned by another replica through Redis pub/sub', async () => {
    const bus = new FakeControlBus();
    const owner = createRedisWorkflowControllerStore({
      publisher: bus.createClient(),
      subscriber: bus.createClient(),
      instanceId: 'replica-a',
    });
    const caller = createRedisWorkflowControllerStore({
      publisher: bus.createClient(),
      subscriber: bus.createClient(),
      instanceId: 'replica-b',
    });
    const controller = makeController();
    await owner.register('u1', 'r1', controller);

    expect(await caller.pause('u1', 'r1')).toBe(true);
    expect(await caller.resume('u1', 'r1')).toBe(true);
    expect(await caller.approve('u1', 'r1')).toBe(true);
    expect(await caller.reject('u1', 'r1', 'nope')).toBe(true);
    expect(controller.calls).toEqual(['pause', 'resume', 'approve', 'reject:nope']);
    expect(bus.keys.has(`${WORKFLOW_CONTROL_CHANNEL}:run:u1:r1`)).toBe(true);

    expect(await caller.cancel('u1', 'r1', 'stop')).toBe(true);
    expect(controller.calls).toContain('cancel:stop');
    expect(bus.keys.has(`${WORKFLOW_CONTROL_CHANNEL}:run:u1:r1`)).toBe(false);
    expect(await caller.pause('u1', 'r1')).toBe(false);
  });

  it('does not echo its own commands back to its local controller twice', async () => {
    const bus = new FakeControlBus();
    const owner = createRedisWorkflowControllerStore({
      publisher: bus.createClient(),
      subscriber: bus.createClient(),
      instanceId: 'replica-a',
    });
    const controller = makeController();
    await owner.register('u1', 'r1', controller);

    expect(await owner.pause('u1', 'r1')).toBe(true);
    expect(controller.calls).toEqual(['pause']);
  });

  it('returns false for unknown runs without publishing', async () => {
    const bus = new FakeControlBus();
    const publisher = bus.createClient();
    const publishSpy = jest.spyOn(publisher, 'publish');
    const store = createRedisWorkflowControllerStore({
      publisher,
      subscriber: bus.createClient(),
      instanceId: 'replica-a',
    });

    expect(await store.pause('u1', 'missing')).toBe(false);
    expect(publishSpy).not.toHaveBeenCalled();
  });

  it('re-subscribes after a reconnect and keeps delivering commands', async () => {
    const bus = new FakeControlBus();
    const ownerSubscriber = bus.createClient();
    const owner = createRedisWorkflowControllerStore({
      publisher: bus.createClient(),
      subscriber: ownerSubscriber,
      instanceId: 'replica-a',
    });
    const caller = createRedisWorkflowControllerStore({
      publisher: bus.createClient(),
      subscriber: bus.createClient(),
      instanceId: 'replica-b',
    });
    const controller = makeController();
    await owner.register('u1', 'r1', controller);

    ownerSubscriber.simulateDisconnect();
    expect(ownerSubscriber.channels.size).toBe(0);
    ownerSubscriber.emit('ready');
    await Promise.resolve();
    expect(ownerSubscriber.channels.has(WORKFLOW_CONTROL_CHANNEL)).toBe(true);

    expect(await caller.pause('u1', 'r1')).toBe(true);
    expect(controller.calls).toEqual(['pause']);
  });

  it('fails soft on subscribe/publish errors and retries publish once', async () => {
    const bus = new FakeControlBus();
    const publisher = bus.createClient();
    const subscriber = bus.createClient();
    subscriber.failSubscribe = true;
    const store = createRedisWorkflowControllerStore({
      publisher,
      subscriber,
      instanceId: 'replica-a',
      publishRetryDelayMs: 1,
    });
    const controller = makeController();
    await expect(store.register('u1', 'r1', controller)).resolves.toBeUndefined();
    expect(await store.pause('u1', 'r1')).toBe(true);

    // Caller path exercises publish failure + retry.
    const callerPublisher = bus.createClient();
    callerPublisher.failPublish = true;
    const publishSpy = jest.spyOn(callerPublisher, 'publish');
    const caller = createRedisWorkflowControllerStore({
      publisher: callerPublisher,
      subscriber: bus.createClient(),
      instanceId: 'replica-b',
      publishRetryDelayMs: 1,
    });
    expect(await caller.pause('u1', 'r1')).toBe(false);
    expect(publishSpy).toHaveBeenCalledTimes(2);
  });

  it('detaches listeners, unsubscribes and optionally disconnects on close', async () => {
    const bus = new FakeControlBus();
    const publisher = bus.createClient();
    const subscriber = bus.createClient();
    const store = createRedisWorkflowControllerStore({
      publisher,
      subscriber,
      instanceId: 'replica-a',
      disconnectOnClose: true,
    });
    await store.register('u1', 'r1', makeController());
    await store.close?.();
    expect(subscriber.channels.size).toBe(0);
    expect(publisher.disconnect).toHaveBeenCalledTimes(1);
    expect(subscriber.disconnect).toHaveBeenCalledTimes(1);
    expect(await store.pause('u1', 'r1')).toBe(false);
  });

  it('persists durable control state and checkpoints in Redis across store instances', async () => {
    const bus = new FakeControlBus();
    const owner = createRedisWorkflowControllerStore({
      publisher: bus.createClient(),
      subscriber: bus.createClient(),
      instanceId: 'replica-a',
    });
    const controller = makeController();
    await owner.register('u1', 'r1', controller);
    await owner.saveState('u1', 'r1', {
      state: 'awaiting_approval',
      pendingApproval: { stepId: 'gate', prompt: 'Ship it?', requestedAt: '2026-01-01T00:00:00Z' },
    });
    await owner.saveCheckpoint('u1', 'r1', {
      steps: { a: { status: 'succeeded' } },
      nextStepId: 'gate',
      variables: { count: 1 },
    });
    await owner.saveCheckpoint('u1', 'r1', {
      steps: { gate: { status: 'pending' } },
    });

    const reader = createRedisWorkflowControllerStore({
      publisher: bus.createClient(),
      subscriber: bus.createClient(),
      instanceId: 'replica-b',
    });
    const record = await reader.getState('u1', 'r1');
    expect(record).toMatchObject({
      userId: 'u1',
      runId: 'r1',
      state: 'awaiting_approval',
      ownerId: 'replica-a',
      pendingApproval: { stepId: 'gate', prompt: 'Ship it?' },
      checkpoint: {
        steps: { a: { status: 'succeeded' }, gate: { status: 'pending' } },
        nextStepId: 'gate',
        variables: { count: 1 },
      },
    });
    // The durable record is not stored under the TTL registration key.
    const stateKey = `${WORKFLOW_CONTROL_CHANNEL}:state:u1:r1`;
    expect(bus.keys.has(stateKey)).toBe(true);
  });

  it('records a control request for a crashed owner and applies it on recovery', async () => {
    const bus = new FakeControlBus();
    const owner = createRedisWorkflowControllerStore({
      publisher: bus.createClient(),
      subscriber: bus.createClient(),
      instanceId: 'replica-a',
    });
    await owner.register('u1', 'r1', makeController());
    await owner.saveCheckpoint('u1', 'r1', {
      steps: { a: { status: 'succeeded' } },
      nextStepId: 'b',
    });
    // Simulate the owner replica crashing: its TTL liveness key expires.
    bus.keys.delete(`${WORKFLOW_CONTROL_CHANNEL}:run:u1:r1`);

    const caller = createRedisWorkflowControllerStore({
      publisher: bus.createClient(),
      subscriber: bus.createClient(),
      instanceId: 'replica-b',
    });
    expect(await caller.cancel('u1', 'r1', 'owner gone')).toBe(true);
    const pending = await caller.getState('u1', 'r1');
    expect(pending?.requestedAction).toMatchObject({ action: 'cancel', reason: 'owner gone' });

    const replacement = createRedisWorkflowControllerStore({
      publisher: bus.createClient(),
      subscriber: bus.createClient(),
      instanceId: 'replica-c',
    });
    const recovered = makeController();
    const record = await replacement.recover('u1', 'r1', recovered);
    expect(recovered.calls).toEqual(['cancel:owner gone']);
    expect(record).toMatchObject({
      state: 'cancelled',
      ownerId: 'replica-c',
      checkpoint: { steps: { a: { status: 'succeeded' } }, nextStepId: 'b' },
    });
    expect(record?.requestedAction).toBeUndefined();
    expect(await caller.cancel('u1', 'r1')).toBe(false);
  });

  it('uses an injected durable store for control records and checkpoints', async () => {
    const bus = new FakeControlBus();
    const records = new Map<string, WorkflowControlRecord>();
    const save = jest.fn(async (record: WorkflowControlRecord) => {
      records.set(`${record.userId}:${record.runId}`, record);
    });
    const durableStore: WorkflowControlDurableStore = {
      save,
      get: jest.fn(
        async (userId: string, runId: string) => records.get(`${userId}:${runId}`) ?? null,
      ),
    };
    const store = createRedisWorkflowControllerStore({
      publisher: bus.createClient(),
      subscriber: bus.createClient(),
      instanceId: 'replica-a',
      durableStore,
    });
    const controller = makeController();
    await store.register('u1', 'r1', controller);
    await store.saveState('u1', 'r1', { state: 'paused' });
    await store.saveCheckpoint('u1', 'r1', { variables: { x: 2 }, nextStepId: 'step-2' });
    await store.pause('u1', 'r1');

    expect(save).toHaveBeenCalled();
    expect(await store.getState('u1', 'r1')).toMatchObject({
      state: 'paused',
      checkpoint: { variables: { x: 2 }, nextStepId: 'step-2' },
    });

    // A requested action recorded while the owner was gone is applied on recover.
    await durableStore.save({
      userId: 'u1',
      runId: 'r2',
      state: 'running',
      updatedAt: '2026-01-01T00:00:00Z',
      requestedAction: { action: 'pause', at: '2026-01-01T00:00:01Z' },
    });
    const recovered = makeController();
    const record = await store.recover('u1', 'r2', recovered);
    expect(recovered.calls).toEqual(['pause']);
    expect(record?.requestedAction).toBeUndefined();
    expect(record?.state).toBe('paused');
  });
});

describe('createInMemoryWorkflowControllerStore with durable store', () => {
  function makeDurable() {
    const rows = new Map<string, WorkflowControlRecord>();
    const key = (userId: string, runId: string) => `${userId}:${runId}`;
    const durableStore: WorkflowControlDurableStore = {
      save(record) {
        rows.set(key(record.userId, record.runId), { ...record });
      },
      get(userId, runId) {
        return rows.get(key(userId, runId)) ?? null;
      },
      delete(userId, runId) {
        rows.delete(key(userId, runId));
      },
    };
    return { rows, durableStore };
  }

  it('persists state/checkpoints and records orphan control requests durably', async () => {
    const { durableStore } = makeDurable();
    const owner = createInMemoryWorkflowControllerStore({ durableStore });
    const controller = makeController();
    await owner.register('u1', 'r1', controller);
    await owner.saveState('u1', 'r1', {
      state: 'awaiting_approval',
      pendingApproval: { stepId: 'gate', prompt: 'Ship?', requestedAt: '2026-01-01T00:00:00Z' },
    });
    await owner.saveCheckpoint('u1', 'r1', {
      steps: { a: { status: 'succeeded' } },
      nextStepId: 'gate',
      variables: { count: 1 },
    });

    // A fresh store (simulating a restarted process) reads the durable record.
    const restarted = createInMemoryWorkflowControllerStore({ durableStore });
    const loaded = await restarted.getState('u1', 'r1');
    expect(loaded).toMatchObject({
      state: 'awaiting_approval',
      pendingApproval: { stepId: 'gate' },
      checkpoint: { nextStepId: 'gate', variables: { count: 1 } },
    });

    // No local controller: approve is recorded as a durable request, not dropped.
    expect(await restarted.approve('u1', 'r1')).toBe(true);
    const pending = await restarted.getState('u1', 'r1');
    expect(pending?.requestedAction).toMatchObject({ action: 'approve' });

    // Atomic claim returns the request once; a second worker gets null.
    const claimed = await restarted.claimRequestedAction?.(
      'u1',
      'r1',
      pending!.requestedAction!.at,
    );
    expect(claimed?.requestedAction?.action).toBe('approve');
    expect(
      await restarted.claimRequestedAction?.('u1', 'r1', pending!.requestedAction!.at),
    ).toBeNull();

    // Recovery applies a recorded action and clears it.
    await restarted.saveState('u1', 'r1', {
      requestedAction: { action: 'approve', at: '2026-01-01T00:00:05Z' },
    });
    const replacement = makeController();
    const recovered = await restarted.recover('u1', 'r1', replacement);
    expect(replacement.calls).toEqual(['approve']);
    expect(recovered?.requestedAction).toBeUndefined();
    expect(await restarted.pause('u1', 'missing')).toBe(false);

    await restarted.release('u1', 'r1');
    await restarted.saveState('u1', 'r1', { state: 'completed', pendingApproval: null });
    expect(await restarted.pause('u1', 'r1')).toBe(false);
  });

  it('records cancel/pause/resume requests for crashed owners and applies them on recover', async () => {
    const { durableStore } = makeDurable();
    const owner = createInMemoryWorkflowControllerStore({ durableStore });
    await owner.register('u1', 'r2', makeController());
    await owner.saveCheckpoint('u1', 'r2', { steps: {}, nextStepId: 'b' });

    const caller = createInMemoryWorkflowControllerStore({ durableStore });
    expect(await caller.cancel('u1', 'r2', 'owner gone')).toBe(true);
    const state = await caller.getState('u1', 'r2');
    expect(state?.requestedAction).toMatchObject({ action: 'cancel', reason: 'owner gone' });
    expect(state?.state).toBe('cancelled');

    const replacement = makeController();
    const recovered = await caller.recover('u1', 'r2', replacement);
    expect(replacement.calls).toContain('cancel:owner gone');
    expect(recovered?.requestedAction).toBeUndefined();
  });

  it('passes durableStore through createWorkflowControllerStore without Redis', async () => {
    const { durableStore } = makeDurable();
    const store = createWorkflowControllerStore({ durableStore });
    await store.saveState('u1', 'r3', { state: 'paused' });
    expect((await durableStore.get('u1', 'r3'))?.state).toBe('paused');
  });
});
