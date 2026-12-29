import { randomUUID } from 'crypto';
import { logger } from '@librechat/data-schemas';

export type WorkflowControlAction = 'pause' | 'resume' | 'cancel' | 'approve' | 'reject';

export type WorkflowDurableRunState =
  | 'queued'
  | 'running'
  | 'paused'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface WorkflowControlCheckpoint {
  steps?: Record<string, unknown>;
  variables?: Record<string, unknown>;
  nextStepId?: string;
  updatedAt?: string;
}

export interface WorkflowRequestedAction {
  action: WorkflowControlAction;
  reason?: string;
  at: string;
}

export interface WorkflowPendingApproval {
  stepId: string;
  prompt?: string;
  requestedAt: string;
  /** Workflow being executed, so detached recovery does not depend on a live run lookup. */
  workflowId?: string;
  /** Approval step input/action payload captured when the gate was requested. */
  stepInput?: Record<string, unknown>;
  /** Original run metadata (trigger source, variables, caller context) for recovery. */
  runMetadata?: Record<string, unknown>;
  /** Run variables at the approval gate, restored when a detached run resumes. */
  variables?: Record<string, unknown>;
}

/**
 * Durable per-run control record. It outlives the TTL registration key so a
 * replacement replica can tell an active run from a finished one, recover its
 * checkpoint and apply a control action requested while the owner was gone.
 */
export interface WorkflowControlRecord {
  userId: string;
  runId: string;
  state: WorkflowDurableRunState;
  ownerId?: string;
  updatedAt: string;
  requestedAction?: WorkflowRequestedAction;
  pendingApproval?: WorkflowPendingApproval;
  checkpoint?: WorkflowControlCheckpoint;
  tenantId?: string;
}

/** Injected persistence seam for control records/checkpoints. */
export interface WorkflowControlDurableStore {
  save(record: WorkflowControlRecord): Promise<void> | void;
  get(
    userId: string,
    runId: string,
  ): Promise<WorkflowControlRecord | null> | WorkflowControlRecord | null;
  delete?(userId: string, runId: string): Promise<void> | void;
  /**
   * Atomically clears `requestedAction` when its `at` still matches and returns
   * the pre-claim record. Backends without CAS may omit it.
   */
  claimAction?(
    userId: string,
    runId: string,
    requestedAt: string,
  ): Promise<WorkflowControlRecord | null> | WorkflowControlRecord | null;
}

export interface WorkflowControlStatePatch {
  state?: WorkflowDurableRunState;
  pendingApproval?: WorkflowPendingApproval | null;
  requestedAction?: WorkflowRequestedAction | null;
}

/** Minimal controller surface the shared store needs to drive a live run. */
export interface WorkflowControllableRun {
  pause(): void;
  resume(): void;
  cancel(reason?: string): void;
  approve?(): void;
  reject?(reason?: string): void;
  isCancelled(): boolean;
}

/**
 * Shared run-control seam. The in-process implementation keeps the original
 * single-replica behavior; the Redis implementation publishes control commands
 * so any replica can pause/resume/cancel/approve a run owned by another one.
 */
export interface WorkflowControllerStore {
  register(
    userId: string,
    runId: string,
    controller: WorkflowControllableRun,
  ): Promise<void> | void;
  release(userId: string, runId: string): Promise<void> | void;
  pause(userId: string, runId: string): Promise<boolean> | boolean;
  resume(userId: string, runId: string): Promise<boolean> | boolean;
  cancel(userId: string, runId: string, reason?: string): Promise<boolean> | boolean;
  approve(userId: string, runId: string): Promise<boolean> | boolean;
  reject(userId: string, runId: string, reason?: string): Promise<boolean> | boolean;
  /** Whether this replica currently owns a live controller for the run. */
  hasLocal(userId: string, runId: string): boolean;
  /** Persists control-state fields onto the durable record. */
  saveState(userId: string, runId: string, patch: WorkflowControlStatePatch): Promise<void> | void;
  /** Merges checkpoint fields onto the durable record. */
  saveCheckpoint(
    userId: string,
    runId: string,
    checkpoint: WorkflowControlCheckpoint,
  ): Promise<void> | void;
  /** Reads the durable control record/checkpoint, if any. */
  getState(
    userId: string,
    runId: string,
  ): Promise<WorkflowControlRecord | null> | WorkflowControlRecord | null;
  /**
   * Atomically claims the current `requestedAction` for recovery, clearing it
   * so concurrent recovery workers apply it once. Returns the pre-claim record.
   */
  claimRequestedAction?(
    userId: string,
    runId: string,
    requestedAt: string,
  ): Promise<WorkflowControlRecord | null> | WorkflowControlRecord | null;
  /**
   * Re-attaches a controller for a run (e.g. on a replacement replica) and
   * applies any control action recorded while no live owner was reachable.
   */
  recover(
    userId: string,
    runId: string,
    controller: WorkflowControllableRun,
  ): Promise<WorkflowControlRecord | null> | WorkflowControlRecord | null;
  close?(): Promise<void> | void;
}

/** Minimal Redis command/pub-sub surface (ioredis-compatible). */
export interface WorkflowControlRedisClient {
  publish(channel: string, message: string): Promise<number> | number;
  subscribe(channel: string): Promise<unknown> | unknown;
  unsubscribe?(channel: string): Promise<unknown> | unknown;
  get?(key: string): Promise<string | null> | string | null;
  set?(key: string, value: string, ...args: unknown[]): Promise<unknown> | unknown;
  del?(key: string): Promise<unknown> | unknown;
  exists?(key: string): Promise<number> | number;
  on?(event: string, listener: (...args: string[]) => void): unknown;
  off?(event: string, listener: (...args: string[]) => void): unknown;
  removeListener?(event: string, listener: (...args: string[]) => void): unknown;
  disconnect?(): void;
}

export interface RedisWorkflowControllerStoreOptions {
  publisher: WorkflowControlRedisClient;
  subscriber: WorkflowControlRedisClient;
  /** Pub/sub channel for control commands; defaults to `workflow:control`. */
  channel?: string;
  /** Origin id used to skip this replica's own echoed commands. */
  instanceId?: string;
  /** How long a run registration key lives in Redis, ms (default 24h). */
  registrationTtlMs?: number;
  /** Disconnect both clients on `close()` when the store owns duplicates. */
  disconnectOnClose?: boolean;
  /** Retry a failed publish once after this delay; defaults to 100ms. */
  publishRetryDelayMs?: number;
  /** Durable control/checkpoint persistence; defaults to Redis keys without TTL. */
  durableStore?: WorkflowControlDurableStore;
}

export const WORKFLOW_CONTROL_CHANNEL = 'workflow:control';
export const WORKFLOW_CONTROL_REGISTRATION_TTL_MS = 24 * 60 * 60 * 1000;

function controlKey(userId: string, runId: string): string {
  return `${userId}:${runId}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function isTerminalState(state: WorkflowDurableRunState): boolean {
  return state === 'completed' || state === 'failed' || state === 'cancelled';
}

function applyAction(
  controller: WorkflowControllableRun,
  action: WorkflowControlAction,
  reason?: string,
): boolean {
  if (action === 'cancel') {
    controller.cancel(reason);
    return true;
  }
  if (action === 'approve') {
    if (typeof controller.approve !== 'function') {
      return false;
    }
    controller.approve();
    return true;
  }
  if (action === 'reject') {
    if (typeof controller.reject !== 'function') {
      return false;
    }
    controller.reject(reason);
    return true;
  }
  if (controller.isCancelled()) {
    return false;
  }
  if (action === 'pause') {
    controller.pause();
  } else {
    controller.resume();
  }
  return true;
}

function patchForAppliedAction(
  record: WorkflowControlRecord,
  action: WorkflowControlAction,
): WorkflowControlRecord {
  const next: WorkflowControlRecord = { ...record, updatedAt: nowIso() };
  delete next.requestedAction;
  if (action === 'cancel') {
    next.state = 'cancelled';
    delete next.pendingApproval;
  } else if (action === 'pause') {
    next.state = 'paused';
  } else if (action === 'resume') {
    next.state = 'running';
  } else if (action === 'approve' || action === 'reject') {
    delete next.pendingApproval;
  }
  return next;
}

function applyRecordedAction(
  controller: WorkflowControllableRun,
  record: WorkflowControlRecord,
): WorkflowControlRecord {
  const requested = record.requestedAction;
  if (requested == null) {
    return record;
  }
  applyAction(controller, requested.action, requested.reason);
  return patchForAppliedAction(record, requested.action);
}

function mergeCheckpoint(
  existing: WorkflowControlCheckpoint | undefined,
  incoming: WorkflowControlCheckpoint,
): WorkflowControlCheckpoint {
  const next: WorkflowControlCheckpoint = { ...(existing ?? {}) };
  if (incoming.steps !== undefined) {
    next.steps = { ...(existing?.steps ?? {}), ...incoming.steps };
  }
  if (incoming.variables !== undefined) {
    next.variables = incoming.variables;
  }
  if (incoming.nextStepId !== undefined) {
    next.nextStepId = incoming.nextStepId;
  }
  next.updatedAt = incoming.updatedAt ?? nowIso();
  return next;
}

function applyStatePatch(
  record: WorkflowControlRecord,
  patch: WorkflowControlStatePatch,
): WorkflowControlRecord {
  const next: WorkflowControlRecord = { ...record, updatedAt: nowIso() };
  if (patch.state !== undefined) {
    next.state = patch.state;
  }
  if (patch.pendingApproval === null) {
    delete next.pendingApproval;
  } else if (patch.pendingApproval !== undefined) {
    next.pendingApproval = patch.pendingApproval;
  }
  if (patch.requestedAction === null) {
    delete next.requestedAction;
  } else if (patch.requestedAction !== undefined) {
    next.requestedAction = patch.requestedAction;
  }
  return next;
}

export interface InMemoryWorkflowControllerStoreOptions {
  /**
   * Optional durable record/checkpoint persistence (e.g. MongoDB). When set,
   * records survive process restarts and control requests for runs with no
   * local owner are persisted as `requestedAction` for the recovery runner.
   */
  durableStore?: WorkflowControlDurableStore;
}

/**
 * Single-process controller store. With no durable store it preserves the
 * original in-process Map behavior; with one it mirrors records to durable
 * storage and records orphan control requests instead of dropping them.
 */
export function createInMemoryWorkflowControllerStore(
  options: InMemoryWorkflowControllerStoreOptions = {},
): WorkflowControllerStore {
  const durable = options.durableStore;
  const controllers = new Map<string, WorkflowControllableRun>();
  const records = new Map<string, WorkflowControlRecord>();

  async function readRecord(userId: string, runId: string): Promise<WorkflowControlRecord | null> {
    const key = controlKey(userId, runId);
    const cached = records.get(key);
    if (cached != null) {
      return cached;
    }
    if (durable == null) {
      return null;
    }
    try {
      const stored = await durable.get(userId, runId);
      if (stored != null) {
        records.set(key, stored);
        return stored;
      }
    } catch (error) {
      logger.warn('[workflows] Failed to read durable workflow control record', error);
    }
    return null;
  }

  async function recordFor(userId: string, runId: string): Promise<WorkflowControlRecord> {
    const existing = await readRecord(userId, runId);
    if (existing != null) {
      return existing;
    }
    const key = controlKey(userId, runId);
    const created: WorkflowControlRecord = {
      userId,
      runId,
      state: 'running',
      updatedAt: nowIso(),
    };
    records.set(key, created);
    return created;
  }

  async function save(record: WorkflowControlRecord): Promise<void> {
    records.set(controlKey(record.userId, record.runId), record);
    if (durable == null) {
      return;
    }
    try {
      await durable.save(record);
    } catch (error) {
      logger.warn('[workflows] Failed to persist durable workflow control record', error);
    }
  }

  async function control(
    userId: string,
    runId: string,
    action: WorkflowControlAction,
    reason?: string,
  ): Promise<boolean> {
    const key = controlKey(userId, runId);
    const controller = controllers.get(key);
    if (controller != null) {
      if (action === 'cancel') {
        controllers.delete(key);
      }
      const applied = applyAction(controller, action, reason);
      if (applied) {
        const record = await recordFor(userId, runId);
        await save(patchForAppliedAction(record, action));
      }
      return applied;
    }
    if (durable == null) {
      return false;
    }
    // No live owner on this replica: persist the request so the recovery
    // runner (or the owning replica) can apply it.
    const existing = await readRecord(userId, runId);
    if (existing == null || isTerminalState(existing.state)) {
      return false;
    }
    const next: WorkflowControlRecord = {
      ...existing,
      updatedAt: nowIso(),
      requestedAction: {
        action,
        ...(reason !== undefined ? { reason } : {}),
        at: nowIso(),
      },
    };
    if (action === 'cancel') {
      next.state = 'cancelled';
      delete next.pendingApproval;
    }
    await save(next);
    return true;
  }

  return {
    async register(userId, runId, controller) {
      const key = controlKey(userId, runId);
      controllers.set(key, controller);
      let record = await recordFor(userId, runId);
      record = applyRecordedAction(controller, record);
      await save({ ...record, ownerId: 'in-memory', updatedAt: nowIso() });
    },
    async release(userId, runId) {
      controllers.delete(controlKey(userId, runId));
      const existing = await readRecord(userId, runId);
      if (existing != null) {
        const next = { ...existing, updatedAt: nowIso() };
        delete next.ownerId;
        await save(next);
      }
    },
    pause: (userId, runId) => control(userId, runId, 'pause'),
    resume: (userId, runId) => control(userId, runId, 'resume'),
    cancel: (userId, runId, reason) => control(userId, runId, 'cancel', reason),
    approve: (userId, runId) => control(userId, runId, 'approve'),
    reject: (userId, runId, reason) => control(userId, runId, 'reject', reason),
    hasLocal(userId, runId) {
      return controllers.has(controlKey(userId, runId));
    },
    async saveState(userId, runId, patch) {
      const record = await recordFor(userId, runId);
      await save(applyStatePatch(record, patch));
    },
    async saveCheckpoint(userId, runId, checkpoint) {
      const record = await recordFor(userId, runId);
      await save({
        ...record,
        checkpoint: mergeCheckpoint(record.checkpoint, checkpoint),
        updatedAt: nowIso(),
      });
    },
    getState(userId, runId) {
      return readRecord(userId, runId);
    },
    async claimRequestedAction(userId, runId, requestedAt) {
      if (durable?.claimAction != null) {
        const claimed = await durable.claimAction(userId, runId, requestedAt);
        if (claimed == null) {
          return null;
        }
        const key = controlKey(userId, runId);
        const cached = records.get(key);
        if (cached != null) {
          const next = { ...cached, updatedAt: nowIso() };
          delete next.requestedAction;
          records.set(key, next);
        }
        return claimed;
      }
      const loaded = await readRecord(userId, runId);
      if (loaded == null) {
        return null;
      }
      const key = controlKey(userId, runId);
      const current = records.get(key) ?? loaded;
      if (current.requestedAction?.at !== requestedAt) {
        return null;
      }
      const next = { ...current, updatedAt: nowIso() };
      delete next.requestedAction;
      records.set(key, next);
      if (durable != null) {
        try {
          await durable.save(next);
        } catch (error) {
          logger.warn('[workflows] Failed to persist claimed workflow control record', error);
        }
      }
      return current;
    },
    async recover(userId, runId, controller) {
      const key = controlKey(userId, runId);
      controllers.set(key, controller);
      const existing = await recordFor(userId, runId);
      const record = applyRecordedAction(controller, existing);
      await save({ ...record, ownerId: 'in-memory', updatedAt: nowIso() });
      return await readRecord(userId, runId);
    },
    async close() {
      controllers.clear();
      records.clear();
    },
  };
}

/** Redis-backed durable record store using plain JSON keys without a TTL. */
export function createRedisWorkflowDurableStore(
  client: WorkflowControlRedisClient,
  options: { keyPrefix?: string } = {},
): WorkflowControlDurableStore {
  const prefix = options.keyPrefix?.trim() || 'workflow:control:state';
  const keyFor = (userId: string, runId: string): string =>
    `${prefix}:${controlKey(userId, runId)}`;

  return {
    async save(record) {
      try {
        await client.set?.(keyFor(record.userId, record.runId), JSON.stringify(record));
      } catch (error) {
        logger.warn('[workflows] Failed to persist workflow control record', error);
      }
    },
    async get(userId, runId) {
      if (typeof client.get !== 'function') {
        return null;
      }
      try {
        const raw = await client.get(keyFor(userId, runId));
        if (raw == null) {
          return null;
        }
        const parsed: unknown = JSON.parse(String(raw));
        if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return null;
        }
        const record = parsed as Partial<WorkflowControlRecord>;
        if (
          typeof record.userId !== 'string' ||
          typeof record.runId !== 'string' ||
          typeof record.state !== 'string' ||
          typeof record.updatedAt !== 'string'
        ) {
          return null;
        }
        return record as WorkflowControlRecord;
      } catch (error) {
        logger.warn('[workflows] Failed to read workflow control record', error);
        return null;
      }
    },
    async delete(userId, runId) {
      try {
        await client.del?.(keyFor(userId, runId));
      } catch (error) {
        logger.warn('[workflows] Failed to delete workflow control record', error);
      }
    },
  };
}

interface ControlEnvelope {
  origin: string;
  key: string;
  action: WorkflowControlAction;
  reason?: string;
  userId?: string;
  runId?: string;
}

function parseEnvelope(message: string): ControlEnvelope | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(message);
  } catch {
    return null;
  }
  if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const record = parsed as Partial<ControlEnvelope>;
  if (
    typeof record.origin !== 'string' ||
    typeof record.key !== 'string' ||
    typeof record.action !== 'string' ||
    !['pause', 'resume', 'cancel', 'approve', 'reject'].includes(record.action)
  ) {
    return null;
  }
  return {
    origin: record.origin,
    key: record.key,
    action: record.action,
    ...(typeof record.reason === 'string' ? { reason: record.reason } : {}),
    ...(typeof record.userId === 'string' ? { userId: record.userId } : {}),
    ...(typeof record.runId === 'string' ? { runId: record.runId } : {}),
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

/**
 * Redis-backed controller store for multi-replica workflow run control. Each
 * replica keeps its live controllers locally, registers a short-lived liveness
 * key in Redis, persists the durable control record/checkpoint (Redis keys or
 * an injected durable store), and publishes control commands on a shared
 * channel. The replica that owns the run receives the command and applies it
 * to its local controller. Redis errors fail soft (logged, local behavior still
 * works) so a Redis outage cannot strand a run that is executing on this
 * replica.
 */
export function createRedisWorkflowControllerStore(
  options: RedisWorkflowControllerStoreOptions,
): WorkflowControllerStore {
  const { publisher, subscriber } = options;
  const channel = options.channel?.trim() || WORKFLOW_CONTROL_CHANNEL;
  const instanceId = options.instanceId?.trim() || randomUUID();
  const ttlMs =
    options.registrationTtlMs != null && options.registrationTtlMs > 0
      ? Math.floor(options.registrationTtlMs)
      : WORKFLOW_CONTROL_REGISTRATION_TTL_MS;
  const retryDelayMs = options.publishRetryDelayMs ?? 100;
  const disconnectOnClose = options.disconnectOnClose === true;
  const durable =
    options.durableStore ??
    createRedisWorkflowDurableStore(publisher, { keyPrefix: `${channel}:state` });
  const local = new Map<string, WorkflowControllableRun>();
  let subscribed = false;
  let closed = false;
  let listenerAttached = false;

  const keyFor = (userId: string, runId: string): string =>
    `${channel}:run:${controlKey(userId, runId)}`;

  async function readRecord(userId: string, runId: string): Promise<WorkflowControlRecord | null> {
    try {
      return (await durable.get(userId, runId)) ?? null;
    } catch (error) {
      logger.warn('[workflows] Failed to read workflow control record', error);
      return null;
    }
  }

  async function writeRecord(record: WorkflowControlRecord): Promise<void> {
    try {
      await durable.save(record);
    } catch (error) {
      logger.warn('[workflows] Failed to save workflow control record', error);
    }
  }

  function baseRecord(userId: string, runId: string): WorkflowControlRecord {
    return { userId, runId, state: 'running', updatedAt: nowIso() };
  }

  async function patchRecord(
    userId: string,
    runId: string,
    update: (record: WorkflowControlRecord) => WorkflowControlRecord,
  ): Promise<WorkflowControlRecord> {
    const existing = await readRecord(userId, runId);
    const next = update(existing ?? baseRecord(userId, runId));
    const stamped: WorkflowControlRecord = { ...next, userId, runId, updatedAt: nowIso() };
    await writeRecord(stamped);
    return stamped;
  }

  async function writeRegistration(key: string): Promise<void> {
    try {
      await publisher.set?.(key, instanceId, 'PX', ttlMs);
    } catch (error) {
      logger.warn('[workflows] Failed to register run in Redis controller store', error);
    }
  }

  async function removeRegistration(key: string): Promise<void> {
    try {
      await publisher.del?.(key);
    } catch (error) {
      logger.warn('[workflows] Failed to release run in Redis controller store', error);
    }
  }

  async function hasRegistration(key: string): Promise<boolean> {
    if (typeof publisher.exists !== 'function') {
      return true;
    }
    try {
      return (await publisher.exists(key)) > 0;
    } catch (error) {
      logger.warn('[workflows] Failed to read run registration from Redis', error);
      return false;
    }
  }

  async function subscribeChannel(): Promise<void> {
    try {
      await subscriber.subscribe(channel);
      subscribed = true;
    } catch (error) {
      subscribed = false;
      logger.warn('[workflows] Failed to subscribe workflow control channel', error);
    }
  }

  function splitKey(envelope: ControlEnvelope): { userId: string; runId: string } {
    if (envelope.userId != null && envelope.runId != null) {
      return { userId: envelope.userId, runId: envelope.runId };
    }
    const separator = envelope.key.indexOf(':');
    if (separator <= 0) {
      return { userId: '', runId: envelope.key };
    }
    return {
      userId: envelope.key.slice(0, separator),
      runId: envelope.key.slice(separator + 1),
    };
  }

  function onMessage(receivedChannel: string, message: string): void {
    if (closed || receivedChannel !== channel) {
      return;
    }
    const envelope = parseEnvelope(message);
    if (envelope == null || envelope.origin === instanceId) {
      return;
    }
    const controller = local.get(envelope.key);
    if (controller == null) {
      return;
    }
    if (envelope.action === 'cancel') {
      local.delete(envelope.key);
    }
    const applied = applyAction(controller, envelope.action, envelope.reason);
    if (!applied) {
      return;
    }
    const { userId, runId } = splitKey(envelope);
    if (userId === '' || runId === '') {
      return;
    }
    void patchRecord(userId, runId, (record) => patchForAppliedAction(record, envelope.action));
  }

  function onReconnect(): void {
    subscribed = false;
  }

  function onReady(): void {
    if (closed || subscribed) {
      return;
    }
    void subscribeChannel();
  }

  function onError(error: unknown): void {
    logger.warn('[workflows] Workflow control Redis subscriber error', error);
  }

  function attachListener(): void {
    if (listenerAttached) {
      return;
    }
    listenerAttached = true;
    subscriber.on?.('message', onMessage);
    subscriber.on?.('ready', onReady);
    subscriber.on?.('reconnect', onReconnect);
    subscriber.on?.('close', onReconnect);
    subscriber.on?.('end', onReconnect);
    subscriber.on?.('error', onError);
  }

  function detachListener(): void {
    if (!listenerAttached) {
      return;
    }
    listenerAttached = false;
    if (typeof subscriber.off === 'function') {
      subscriber.off('message', onMessage);
      subscriber.off('ready', onReady);
      subscriber.off('reconnect', onReconnect);
      subscriber.off('close', onReconnect);
      subscriber.off('end', onReconnect);
      subscriber.off('error', onError);
    } else {
      subscriber.removeListener?.('message', onMessage);
      subscriber.removeListener?.('ready', onReady);
      subscriber.removeListener?.('reconnect', onReconnect);
      subscriber.removeListener?.('close', onReconnect);
      subscriber.removeListener?.('end', onReconnect);
      subscriber.removeListener?.('error', onError);
    }
  }

  async function publishCommand(
    userId: string,
    runId: string,
    key: string,
    action: WorkflowControlAction,
    reason?: string,
  ): Promise<boolean> {
    const envelope: ControlEnvelope = {
      origin: instanceId,
      key,
      action,
      userId,
      runId,
      ...(reason !== undefined ? { reason } : {}),
    };
    const payload = JSON.stringify(envelope);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await publisher.publish(channel, payload);
        return true;
      } catch (error) {
        if (attempt === 0) {
          await delay(retryDelayMs);
          continue;
        }
        logger.warn('[workflows] Failed to publish workflow control command', error);
      }
    }
    return false;
  }

  async function control(
    userId: string,
    runId: string,
    action: WorkflowControlAction,
    reason?: string,
  ): Promise<boolean> {
    if (closed) {
      return false;
    }
    const key = controlKey(userId, runId);
    const controller = local.get(key);
    if (controller != null) {
      if (action === 'cancel') {
        local.delete(key);
        void removeRegistration(keyFor(userId, runId));
      }
      const applied = applyAction(controller, action, reason);
      if (applied) {
        await patchRecord(userId, runId, (record) => patchForAppliedAction(record, action));
      }
      return applied;
    }
    const existing = await readRecord(userId, runId);
    if (existing != null && isTerminalState(existing.state)) {
      return false;
    }
    const registrationKey = keyFor(userId, runId);
    const registered = await hasRegistration(registrationKey);
    if (registered) {
      const published = await publishCommand(userId, runId, key, action, reason);
      if (!published) {
        return false;
      }
      await patchRecord(userId, runId, (record) => {
        const next: WorkflowControlRecord = {
          ...record,
          requestedAction: {
            action,
            ...(reason !== undefined ? { reason } : {}),
            at: nowIso(),
          },
        };
        if (action === 'cancel') {
          next.state = 'cancelled';
          delete next.pendingApproval;
        }
        return next;
      });
      if (action === 'cancel') {
        await removeRegistration(registrationKey);
      }
      return true;
    }
    // No live owner: persist the requested action durably so a replacement
    // replica (or the run handler) can stop/recover the run.
    if (existing == null) {
      return false;
    }
    await patchRecord(userId, runId, (record) => ({
      ...record,
      requestedAction: {
        action,
        ...(reason !== undefined ? { reason } : {}),
        at: nowIso(),
      },
    }));
    return true;
  }

  async function registerController(
    userId: string,
    runId: string,
    controller: WorkflowControllableRun,
  ): Promise<void> {
    const key = controlKey(userId, runId);
    local.set(key, controller);
    attachListener();
    if (!subscribed && !closed) {
      await subscribeChannel();
    }
    await patchRecord(userId, runId, (record) => {
      const applied = applyRecordedAction(controller, record);
      return { ...applied, ownerId: instanceId };
    });
    await writeRegistration(keyFor(userId, runId));
  }

  return {
    register: registerController,
    async release(userId, runId) {
      const key = controlKey(userId, runId);
      local.delete(key);
      await removeRegistration(keyFor(userId, runId));
      const existing = await readRecord(userId, runId);
      if (existing != null) {
        const next = { ...existing, updatedAt: nowIso() };
        delete next.ownerId;
        await writeRecord(next);
      }
    },
    pause: (userId, runId) => control(userId, runId, 'pause'),
    resume: (userId, runId) => control(userId, runId, 'resume'),
    cancel: (userId, runId, reason) => control(userId, runId, 'cancel', reason),
    approve: (userId, runId) => control(userId, runId, 'approve'),
    reject: (userId, runId, reason) => control(userId, runId, 'reject', reason),
    hasLocal(userId, runId) {
      return local.has(controlKey(userId, runId));
    },
    async saveState(userId, runId, patch) {
      await patchRecord(userId, runId, (record) => applyStatePatch(record, patch));
    },
    async saveCheckpoint(userId, runId, checkpoint) {
      await patchRecord(userId, runId, (record) => ({
        ...record,
        checkpoint: mergeCheckpoint(record.checkpoint, checkpoint),
      }));
    },
    getState(userId, runId) {
      return readRecord(userId, runId);
    },
    async claimRequestedAction(userId, runId, requestedAt) {
      if (durable.claimAction != null) {
        return await durable.claimAction(userId, runId, requestedAt);
      }
      const existing = await readRecord(userId, runId);
      if (existing == null || existing.requestedAction?.at !== requestedAt) {
        return null;
      }
      const next = { ...existing, updatedAt: nowIso() };
      delete next.requestedAction;
      await writeRecord(next);
      return existing;
    },
    async recover(userId, runId, controller) {
      await registerController(userId, runId, controller);
      return readRecord(userId, runId);
    },
    async close() {
      if (closed) {
        return;
      }
      closed = true;
      local.clear();
      detachListener();
      try {
        await subscriber.unsubscribe?.(channel);
      } catch (error) {
        logger.warn('[workflows] Failed to unsubscribe workflow control channel', error);
      }
      if (disconnectOnClose) {
        subscriber.disconnect?.();
        publisher.disconnect?.();
      }
    },
  };
}

/** Creates the default in-memory store, or a Redis store when clients are supplied. */
export function createWorkflowControllerStore(options?: {
  publisher?: WorkflowControlRedisClient | null;
  subscriber?: WorkflowControlRedisClient | null;
  channel?: string;
  instanceId?: string;
  registrationTtlMs?: number;
  disconnectOnClose?: boolean;
  durableStore?: WorkflowControlDurableStore;
}): WorkflowControllerStore {
  if (options?.publisher != null && options.subscriber != null) {
    return createRedisWorkflowControllerStore({
      publisher: options.publisher,
      subscriber: options.subscriber,
      channel: options.channel,
      instanceId: options.instanceId,
      registrationTtlMs: options.registrationTtlMs,
      disconnectOnClose: options.disconnectOnClose,
      durableStore: options.durableStore,
    });
  }
  return createInMemoryWorkflowControllerStore({ durableStore: options?.durableStore });
}
