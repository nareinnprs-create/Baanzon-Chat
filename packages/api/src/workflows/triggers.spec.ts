import type { WorkflowTriggerRunnerDeps, WorkflowTriggerRunnerRecord } from './triggers';
import {
  createWorkflowTriggerLoop,
  generateWorkflowWebhookToken,
  hashWorkflowWebhookToken,
  isValidWorkflowCron,
  nextCronOccurrence,
  normalizeWorkflowTriggerConfig,
  runDueWorkflowTriggers,
  sanitizeWorkflowTrigger,
  scheduleWorkflowTrigger,
  verifyWorkflowWebhookToken,
  WorkflowTriggerConfigError,
} from './triggers';

describe('workflow trigger config normalization', () => {
  it('normalizes once, interval, cron and webhook configs', () => {
    expect(
      normalizeWorkflowTriggerConfig({
        type: 'once',
        name: '  one shot ',
        at: '2026-01-02T03:04:05Z',
      }),
    ).toEqual({ type: 'once', name: 'one shot', at: '2026-01-02T03:04:05.000Z' });
    expect(
      normalizeWorkflowTriggerConfig({
        type: 'interval',
        everyMs: 60_000.9,
        anchor: '2026-01-01T00:00:00Z',
      }),
    ).toEqual({ type: 'interval', everyMs: 60_000, anchor: '2026-01-01T00:00:00.000Z' });
    expect(
      normalizeWorkflowTriggerConfig({
        type: 'cron',
        expression: ' 0 9 * * * ',
        timezone: ' UTC ',
      }),
    ).toEqual({ type: 'cron', expression: '0 9 * * *', timezone: 'UTC' });
    expect(normalizeWorkflowTriggerConfig({ type: 'cron', expression: '0 9 * * *' })).toEqual({
      type: 'cron',
      expression: '0 9 * * *',
      timezone: 'UTC',
    });
    expect(normalizeWorkflowTriggerConfig({ type: 'webhook', name: '' })).toEqual({
      type: 'webhook',
    });
  });

  it('rejects invalid trigger configs', () => {
    const bad: unknown[] = [
      null,
      [],
      { type: 'manual' },
      { type: 'once' },
      { type: 'once', at: 'not-a-date' },
      { type: 'interval', everyMs: 0 },
      { type: 'interval', everyMs: 'soon' },
      { type: 'interval', everyMs: 1000, anchor: 'bad' },
      { type: 'cron', expression: '' },
      { type: 'cron', expression: '99 * * * *' },
      { type: 'cron', expression: '0 0 9 * * 1-5' },
      { type: 'cron', expression: '0 9 * * *', timezone: 'Not/AZone' },
      { type: 'webhook', name: 5 },
      { type: 'webhook', name: 'x'.repeat(201) },
    ];
    for (const raw of bad) {
      expect(() => normalizeWorkflowTriggerConfig(raw)).toThrow(WorkflowTriggerConfigError);
    }
  });
});

describe('cron helpers', () => {
  it('computes the next cron occurrence and validates expressions', () => {
    const next = nextCronOccurrence('0 9 * * *', new Date('2026-01-01T00:00:00.000Z'), 'UTC');
    expect(next?.toISOString()).toBe('2026-01-01T09:00:00.000Z');
    // Uses the trigger timezone, not the server's local timezone.
    expect(
      nextCronOccurrence(
        '0 9 * * *',
        new Date('2026-01-01T00:00:00.000Z'),
        'Asia/Kolkata',
      )?.toISOString(),
    ).toBe('2026-01-01T03:30:00.000Z');
    // Missing timezone defaults to UTC rather than server local time.
    expect(
      nextCronOccurrence('0 9 * * *', new Date('2026-01-01T00:00:00.000Z'))?.toISOString(),
    ).toBe('2026-01-01T09:00:00.000Z');
    expect(nextCronOccurrence('not a cron', new Date())).toBeNull();
    expect(isValidWorkflowCron('0 9 * * *', 'UTC')).toBe(true);
    expect(isValidWorkflowCron('0 9 * * *', 'Bad/Zone')).toBe(false);
    expect(isValidWorkflowCron('99 * * * *')).toBe(false);
    expect(isValidWorkflowCron('0 0 9 * * *')).toBe(false);
  });
});

describe('scheduleWorkflowTrigger', () => {
  const now = new Date('2026-01-01T00:00:00.000Z');

  it('anchors interval triggers at creation time and computes the next run', () => {
    const schedule = scheduleWorkflowTrigger({ type: 'interval', everyMs: 60_000 }, now);
    expect(schedule.anchor).toBe(now.toISOString());
    expect(schedule.nextRunAt?.toISOString()).toBe('2026-01-01T00:01:00.000Z');

    const futureAnchor = scheduleWorkflowTrigger(
      { type: 'interval', everyMs: 60_000, anchor: '2026-01-01T00:05:00.000Z' },
      now,
    );
    expect(futureAnchor.anchor).toBe('2026-01-01T00:05:00.000Z');
    expect(futureAnchor.nextRunAt?.toISOString()).toBe('2026-01-01T00:05:00.000Z');
  });

  it('returns at for once, next cron for cron and no schedule for webhook', () => {
    expect(
      scheduleWorkflowTrigger(
        { type: 'once', at: '2026-01-01T00:05:00.000Z' },
        now,
      ).nextRunAt?.toISOString(),
    ).toBe('2026-01-01T00:05:00.000Z');
    expect(
      scheduleWorkflowTrigger(
        { type: 'cron', expression: '0 9 * * *', timezone: 'UTC' },
        now,
      ).nextRunAt?.toISOString(),
    ).toBe('2026-01-01T09:00:00.000Z');
    expect(scheduleWorkflowTrigger({ type: 'webhook' }, now)).toEqual({ nextRunAt: null });
  });
});

describe('webhook tokens', () => {
  it('generates random tokens, hashes them and verifies in constant time', () => {
    const token = generateWorkflowWebhookToken();
    expect(token).toMatch(/^[a-f0-9]{64}$/);
    expect(generateWorkflowWebhookToken()).not.toBe(token);
    const hash = hashWorkflowWebhookToken(token);
    expect(hash).not.toBe(token);
    expect(verifyWorkflowWebhookToken(token, hash)).toBe(true);
    expect(verifyWorkflowWebhookToken('wrong', hash)).toBe(false);
    expect(verifyWorkflowWebhookToken(token, 'not-a-hash')).toBe(false);
    expect(verifyWorkflowWebhookToken('', hash)).toBe(false);
    expect(verifyWorkflowWebhookToken(token, '')).toBe(false);
    expect(verifyWorkflowWebhookToken(token, hash.slice(0, 10))).toBe(false);
  });

  it('sanitizes trigger records by removing the stored hash', () => {
    const sanitized = sanitizeWorkflowTrigger({
      _id: 't1',
      type: 'webhook',
      webhookTokenHash: 'h',
    });
    expect(sanitized).toEqual({ _id: 't1', type: 'webhook' });
  });
});

describe('runDueWorkflowTriggers', () => {
  const now = new Date('2026-01-01T01:00:00.000Z');

  function dueRecord(
    overrides: Partial<WorkflowTriggerRunnerRecord> = {},
  ): WorkflowTriggerRunnerRecord {
    return {
      id: 't1',
      workflowId: 'wf-1',
      type: 'interval',
      enabled: true,
      everyMs: 60_000,
      anchor: '2026-01-01T00:00:00.000Z',
      ...overrides,
    };
  }

  it('claims due triggers, starts runs and advances nextRunAt', async () => {
    const claims: Array<{ triggerId: string; runId: string; nextRunAt: Date | null }> = [];
    const started: Array<{ runId: string; triggerId: string; workflowId: string }> = [];
    const deps: WorkflowTriggerRunnerDeps = {
      clock: () => now,
      listDueTriggers: async () => [
        dueRecord(),
        dueRecord({ id: 't2', type: 'once', at: '2026-01-01T00:30:00.000Z' }),
      ],
      claimTrigger: async (input) => {
        claims.push({ triggerId: input.triggerId, runId: input.runId, nextRunAt: input.nextRunAt });
        return true;
      },
      startRun: async (input) => {
        started.push(input);
      },
      createRunId: (workflowId, triggerId) => `${workflowId}-${triggerId}-run`,
    };
    const result = await runDueWorkflowTriggers(deps);
    expect(result).toEqual({ scanned: 2, claimed: 2, started: 2, skipped: 0, failed: 0 });
    expect(started).toEqual([
      { runId: 'wf-1-t1-run', triggerId: 't1', workflowId: 'wf-1' },
      { runId: 'wf-1-t2-run', triggerId: 't2', workflowId: 'wf-1' },
    ]);
    expect(claims[0].nextRunAt?.toISOString()).toBe('2026-01-01T01:01:00.000Z');
    expect(claims[1].nextRunAt).toBeNull();
  });

  it('is idempotent under concurrent ticks because only one claim wins', async () => {
    const claimedIds = new Set<string>();
    const started: string[] = [];
    const makeDeps = (): WorkflowTriggerRunnerDeps => ({
      clock: () => now,
      listDueTriggers: async () => [dueRecord()],
      claimTrigger: async ({ triggerId }) => {
        if (claimedIds.has(triggerId)) {
          return false;
        }
        claimedIds.add(triggerId);
        return true;
      },
      startRun: async ({ runId }) => {
        started.push(runId);
      },
      createRunId: (workflowId, triggerId) => `${workflowId}-${triggerId}`,
    });
    const [a, b] = await Promise.all([
      runDueWorkflowTriggers(makeDeps()),
      runDueWorkflowTriggers(makeDeps()),
    ]);
    expect(started).toEqual(['wf-1-t1']);
    expect(a.started + b.started).toBe(1);
    expect(a.claimed + b.claimed).toBe(1);
    expect(a.skipped + b.skipped).toBe(1);
  });

  it('skips disabled/invalid triggers and records start failures', async () => {
    const errors: Array<{ id: string; error: string }> = [];
    const result = await runDueWorkflowTriggers({
      clock: () => now,
      listDueTriggers: async () => [
        dueRecord({ id: 'disabled', enabled: false }),
        dueRecord({ id: 'invalid', type: 'interval', everyMs: 0 }),
        dueRecord({ id: 'broken' }),
      ],
      claimTrigger: async ({ triggerId }) => triggerId === 'broken',
      startRun: async () => {
        throw new Error('workflow_disabled');
      },
      markTriggerError: (id, error) => {
        errors.push({ id, error });
      },
      createRunId: (workflowId, triggerId) => `${workflowId}-${triggerId}`,
    });
    expect(result).toEqual({ scanned: 3, claimed: 1, started: 0, skipped: 2, failed: 1 });
    expect(errors).toEqual([{ id: 'broken', error: 'workflow_disabled' }]);
  });

  it('counts claim errors as failed and skips when claim returns false', async () => {
    const result = await runDueWorkflowTriggers({
      clock: () => now,
      listDueTriggers: async () => [dueRecord({ id: 'err' }), dueRecord({ id: 'lost' })],
      claimTrigger: async ({ triggerId }) => {
        if (triggerId === 'err') {
          throw new Error('mongo down');
        }
        return false;
      },
      startRun: async () => undefined,
      createRunId: (workflowId, triggerId) => `${workflowId}-${triggerId}`,
    });
    expect(result).toEqual({ scanned: 2, claimed: 0, started: 0, skipped: 1, failed: 1 });
  });
});

describe('createWorkflowTriggerLoop', () => {
  it('skips overlapping ticks, supports stop and single-loop restart', async () => {
    let release: (() => void) | undefined;
    let calls = 0;
    const deps: WorkflowTriggerRunnerDeps = {
      clock: () => new Date('2026-01-01T00:00:00.000Z'),
      listDueTriggers: async () => {
        calls += 1;
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return [];
      },
      claimTrigger: async () => false,
      startRun: async () => undefined,
      createRunId: (workflowId, triggerId) => `${workflowId}-${triggerId}`,
    };
    const loop = createWorkflowTriggerLoop(deps, { intervalMs: 60_000, runOnStart: false });
    expect(loop.isRunning()).toBe(true);
    const first = loop.runNow();
    const second = loop.runNow();
    expect(second).toBe(first);
    expect(calls).toBe(1);
    release?.();
    await first;
    loop.stop();
    expect(loop.isRunning()).toBe(false);
    expect(await loop.runNow()).toEqual({
      scanned: 0,
      claimed: 0,
      started: 0,
      skipped: 0,
      failed: 0,
    });
  });
});
