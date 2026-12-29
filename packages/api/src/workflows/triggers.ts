import { Cron } from 'croner';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import type { WorkflowLogger, WorkflowTrigger } from './types';
import { computeNextWorkflowRun } from './scheduler';

export type WorkflowTriggerConfigType = 'once' | 'interval' | 'cron' | 'webhook';

export class WorkflowTriggerConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkflowTriggerConfigError';
  }
}

export interface WorkflowTriggerConfig {
  type: WorkflowTriggerConfigType;
  name?: string;
  /** `once`: ISO instant. */
  at?: string;
  /** `interval`: period in ms. */
  everyMs?: number;
  /** `interval`: ISO anchor. */
  anchor?: string;
  /** `cron`: 5-field expression. */
  expression?: string;
  /** `cron`: IANA timezone. */
  timezone?: string;
}

export interface WorkflowTriggerSchedule {
  anchor?: string;
  nextRunAt: Date | null;
}

function asRecord(raw: unknown): Record<string, unknown> {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new WorkflowTriggerConfigError('Trigger config must be an object');
  }
  return raw as Record<string, unknown>;
}

function parseIsoDate(value: unknown, field: string): string {
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new WorkflowTriggerConfigError(`A valid ${field} date is required`);
    }
    return value.toISOString();
  }
  if (typeof value !== 'string' || value.trim() === '') {
    throw new WorkflowTriggerConfigError(`A valid ${field} date is required`);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new WorkflowTriggerConfigError(`A valid ${field} date is required`);
  }
  return date.toISOString();
}

/**
 * Cron expressions without an explicit timezone are evaluated in UTC, never the
 * server's local timezone, so a trigger fires at the same instant regardless of
 * which pod/replica evaluates it.
 */
export const DEFAULT_WORKFLOW_CRON_TIMEZONE = 'UTC';

function resolveCronTimezone(timezone?: string): string {
  const trimmed = typeof timezone === 'string' ? timezone.trim() : '';
  return trimmed || DEFAULT_WORKFLOW_CRON_TIMEZONE;
}

/** Computes the next cron occurrence strictly after `after`; null on invalid input. */
export function nextCronOccurrence(
  expression: string,
  after: Date,
  timezone?: string,
): Date | null {
  try {
    const cron = new Cron(expression, {
      timezone: resolveCronTimezone(timezone),
      paused: true,
    });
    const next = cron.nextRun(after);
    return next ?? null;
  } catch {
    return null;
  }
}

/** Whether `expression` is a valid 5-field cron expression (and timezone, if given). */
export function isValidWorkflowCron(expression: string, timezone?: string): boolean {
  const trimmed = expression.trim();
  if (trimmed === '' || trimmed.split(/\s+/).length !== 5) {
    return false;
  }
  if (timezone != null && timezone.trim() !== '') {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: timezone.trim() });
    } catch {
      return false;
    }
  }
  try {
    const cron = new Cron(trimmed, {
      timezone: resolveCronTimezone(timezone),
      paused: true,
    });
    return cron.nextRun(new Date()) !== null;
  } catch {
    return false;
  }
}

/** Validates and normalizes untrusted trigger config from an API payload. */
export function normalizeWorkflowTriggerConfig(raw: unknown): WorkflowTriggerConfig {
  const record = asRecord(raw);
  const type = record.type;
  if (type !== 'once' && type !== 'interval' && type !== 'cron' && type !== 'webhook') {
    throw new WorkflowTriggerConfigError('Unsupported trigger type');
  }
  const config: WorkflowTriggerConfig = { type };
  if (record.name !== undefined) {
    if (typeof record.name !== 'string') {
      throw new WorkflowTriggerConfigError('Trigger name must be a string');
    }
    const name = record.name.trim();
    if (name.length > 200) {
      throw new WorkflowTriggerConfigError('Trigger name is too long');
    }
    if (name !== '') {
      config.name = name;
    }
  }
  if (type === 'once') {
    config.at = parseIsoDate(record.at, 'at');
  } else if (type === 'interval') {
    if (typeof record.everyMs !== 'number' || !Number.isFinite(record.everyMs)) {
      throw new WorkflowTriggerConfigError('An interval trigger requires a positive everyMs');
    }
    if (!(record.everyMs > 0)) {
      throw new WorkflowTriggerConfigError('An interval trigger requires a positive everyMs');
    }
    config.everyMs = Math.floor(record.everyMs);
    if (config.everyMs <= 0) {
      throw new WorkflowTriggerConfigError('An interval trigger requires a positive everyMs');
    }
    if (record.anchor !== undefined && record.anchor !== null) {
      config.anchor = parseIsoDate(record.anchor, 'anchor');
    }
  } else if (type === 'cron') {
    const expression = typeof record.expression === 'string' ? record.expression.trim() : '';
    if (!expression) {
      throw new WorkflowTriggerConfigError('A cron trigger requires an expression');
    }
    let timezone: string | undefined;
    if (record.timezone !== undefined && record.timezone !== null) {
      if (typeof record.timezone !== 'string') {
        throw new WorkflowTriggerConfigError('Cron timezone must be a string');
      }
      timezone = record.timezone.trim() || undefined;
    }
    if (!isValidWorkflowCron(expression, timezone)) {
      throw new WorkflowTriggerConfigError('Invalid cron expression or timezone');
    }
    config.expression = expression;
    config.timezone = timezone ?? DEFAULT_WORKFLOW_CRON_TIMEZONE;
  }
  return config;
}

/** Converts a stored trigger config into the pure scheduler's trigger shape. */
export function toSchedulerTrigger(
  config: Pick<
    WorkflowTriggerConfig,
    'type' | 'at' | 'everyMs' | 'anchor' | 'expression' | 'timezone'
  >,
): WorkflowTrigger | null {
  switch (config.type) {
    case 'once':
      return config.at ? { type: 'once', at: config.at } : null;
    case 'interval':
      if (config.everyMs == null || !(config.everyMs > 0)) {
        return null;
      }
      return {
        type: 'interval',
        everyMs: config.everyMs,
        ...(config.anchor ? { anchor: config.anchor } : {}),
      };
    case 'cron':
      if (!config.expression) {
        return null;
      }
      return {
        type: 'cron',
        expression: config.expression,
        ...(config.timezone ? { timezone: config.timezone } : {}),
      };
    default:
      return null;
  }
}

/**
 * Computes the stored schedule fields for a trigger: interval triggers always
 * get an anchor (defaults to creation time) so due detection has a fixed grid.
 */
export function scheduleWorkflowTrigger(
  config: WorkflowTriggerConfig,
  now: Date,
  deps: { nextCronRun?: (expression: string, after: Date, timezone?: string) => Date | null } = {},
): WorkflowTriggerSchedule {
  if (config.type === 'webhook') {
    return { nextRunAt: null };
  }
  if (config.type === 'interval') {
    const anchor = config.anchor ?? now.toISOString();
    const trigger = toSchedulerTrigger({
      type: 'interval',
      everyMs: config.everyMs,
      anchor,
    });
    const nextRunAt =
      trigger != null
        ? computeNextWorkflowRun(trigger, now, {
            nextCronRun: deps.nextCronRun ?? nextCronOccurrence,
          })
        : null;
    return { anchor, nextRunAt };
  }
  const trigger = toSchedulerTrigger(config);
  if (trigger == null) {
    return { nextRunAt: null };
  }
  if (config.type === 'once') {
    return { nextRunAt: new Date(config.at as string) };
  }
  return {
    nextRunAt: computeNextWorkflowRun(trigger, now, {
      nextCronRun: deps.nextCronRun ?? nextCronOccurrence,
    }),
  };
}

/** Generates a high-entropy bearer token for a webhook trigger. */
export function generateWorkflowWebhookToken(): string {
  return randomBytes(32).toString('hex');
}

/** SHA-256 hex digest stored in place of the raw webhook token. */
export function hashWorkflowWebhookToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Constant-time verification of a presented webhook token against a stored hash. */
export function verifyWorkflowWebhookToken(token: unknown, expectedHash: unknown): boolean {
  if (typeof token !== 'string' || token.length === 0) {
    return false;
  }
  if (typeof expectedHash !== 'string' || expectedHash.length === 0) {
    return false;
  }
  const actual = Buffer.from(hashWorkflowWebhookToken(token), 'hex');
  let expected: Buffer;
  try {
    expected = Buffer.from(expectedHash, 'hex');
  } catch {
    return false;
  }
  if (actual.length !== expected.length || expected.length === 0) {
    return false;
  }
  return timingSafeEqual(actual, expected);
}

/** Strips the stored webhook token hash before returning a trigger to clients. */
export function sanitizeWorkflowTrigger<T extends Record<string, unknown>>(
  trigger: T,
): Omit<T, 'webhookTokenHash'> {
  const { webhookTokenHash: _hidden, ...rest } = trigger;
  return rest;
}

export interface WorkflowTriggerRunnerRecord {
  id: string;
  workflowId: string;
  type: WorkflowTriggerConfigType;
  enabled?: boolean;
  at?: string | Date;
  everyMs?: number;
  anchor?: string | Date;
  expression?: string;
  timezone?: string;
}

export interface WorkflowTriggerRunnerDeps {
  clock?: () => Date;
  nextCronRun?: (expression: string, after: Date, timezone?: string) => Date | null;
  listDueTriggers: (
    now: Date,
  ) => Promise<WorkflowTriggerRunnerRecord[]> | WorkflowTriggerRunnerRecord[];
  /**
   * Atomic claim: must only return true when the trigger is still due at `now`
   * and advance its next fire instant to `nextRunAt` (null disables a spent
   * one-shot trigger). This is the cross-replica idempotency guard.
   */
  claimTrigger: (input: {
    triggerId: string;
    runId: string;
    now: Date;
    nextRunAt: Date | null;
  }) => Promise<boolean> | boolean;
  startRun: (input: {
    runId: string;
    triggerId: string;
    workflowId: string;
  }) => Promise<void> | void;
  markTriggerError?: (triggerId: string, error: string) => Promise<void> | void;
  createRunId: (workflowId: string, triggerId: string) => string;
  logger?: WorkflowLogger;
  maxPerTick?: number;
}

export interface WorkflowTriggerTickResult {
  scanned: number;
  claimed: number;
  started: number;
  skipped: number;
  failed: number;
}

function toIso(value: string | Date | undefined): string | undefined {
  if (value == null) {
    return undefined;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Scans due triggers once, atomically claims each and starts a detached run.
 * A trigger that fails to start stays advanced (claim already happened) and
 * records `lastError` so a failing workflow cannot hot-loop every tick.
 */
export async function runDueWorkflowTriggers(
  deps: WorkflowTriggerRunnerDeps,
): Promise<WorkflowTriggerTickResult> {
  const now = (deps.clock ?? (() => new Date()))();
  const result: WorkflowTriggerTickResult = {
    scanned: 0,
    claimed: 0,
    started: 0,
    skipped: 0,
    failed: 0,
  };
  const due = await deps.listDueTriggers(now);
  const max = deps.maxPerTick != null && deps.maxPerTick > 0 ? deps.maxPerTick : due.length;
  const batch = due.slice(0, max);
  result.scanned = batch.length;
  const nextCronRun = deps.nextCronRun ?? nextCronOccurrence;

  for (const record of batch) {
    if (record.enabled === false) {
      result.skipped += 1;
      continue;
    }
    const schedulerTrigger = toSchedulerTrigger({
      type: record.type,
      at: toIso(record.at),
      everyMs: record.everyMs,
      anchor: toIso(record.anchor),
      expression: record.expression,
      timezone: record.timezone,
    });
    if (schedulerTrigger == null) {
      result.skipped += 1;
      continue;
    }
    const nextRunAt = computeNextWorkflowRun(schedulerTrigger, now, { nextCronRun });
    const runId = deps.createRunId(record.workflowId, record.id);
    let claimed = false;
    try {
      claimed = await deps.claimTrigger({ triggerId: record.id, runId, now, nextRunAt });
    } catch (error) {
      result.failed += 1;
      deps.logger?.warn('workflow trigger claim failed', {
        triggerId: record.id,
        error: errorMessage(error),
      });
      continue;
    }
    if (!claimed) {
      result.skipped += 1;
      continue;
    }
    result.claimed += 1;
    try {
      await deps.startRun({
        runId,
        triggerId: record.id,
        workflowId: record.workflowId,
      });
      result.started += 1;
    } catch (error) {
      result.failed += 1;
      const message = errorMessage(error);
      deps.logger?.warn('workflow trigger run failed to start', {
        triggerId: record.id,
        workflowId: record.workflowId,
        error: message,
      });
      try {
        await deps.markTriggerError?.(record.id, message);
      } catch (markError) {
        deps.logger?.warn('workflow trigger error could not be recorded', {
          triggerId: record.id,
          error: errorMessage(markError),
        });
      }
    }
  }
  return result;
}

export interface WorkflowTriggerLoopOptions {
  intervalMs?: number;
  runOnStart?: boolean;
}

export interface WorkflowTriggerLoopHandle {
  stop(): void;
  runNow(): Promise<WorkflowTriggerTickResult>;
  isRunning(): boolean;
}

/**
 * Single-process scheduler loop. Overlapping ticks are skipped so a slow tick
 * can never double-fire; cross-process safety comes from `claimTrigger`.
 */
export function createWorkflowTriggerLoop(
  deps: WorkflowTriggerRunnerDeps,
  options: WorkflowTriggerLoopOptions = {},
): WorkflowTriggerLoopHandle {
  const intervalMs =
    options.intervalMs != null && options.intervalMs > 0 ? options.intervalMs : 15_000;
  let stopped = false;
  let inFlight: Promise<WorkflowTriggerTickResult> | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const emptyResult = (): WorkflowTriggerTickResult => ({
    scanned: 0,
    claimed: 0,
    started: 0,
    skipped: 0,
    failed: 0,
  });

  const runNow = (): Promise<WorkflowTriggerTickResult> => {
    if (stopped) {
      return Promise.resolve(emptyResult());
    }
    if (inFlight != null) {
      return inFlight;
    }
    const tick = (async () => {
      try {
        return await runDueWorkflowTriggers(deps);
      } catch (error) {
        deps.logger?.warn('workflow trigger tick failed', { error: errorMessage(error) });
        return emptyResult();
      } finally {
        inFlight = null;
      }
    })();
    inFlight = tick;
    return tick;
  };

  const start = (): void => {
    if (stopped || timer != null) {
      return;
    }
    timer = setInterval(() => {
      void runNow();
    }, intervalMs);
    timer.unref?.();
    if (options.runOnStart !== false) {
      void runNow();
    }
  };

  start();

  return {
    stop() {
      stopped = true;
      if (timer != null) {
        clearInterval(timer);
        timer = null;
      }
    },
    runNow,
    isRunning() {
      return !stopped;
    },
  };
}
