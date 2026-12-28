import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { IWorkflowTrigger } from '..';
import { createWorkflowTriggerMethods } from './workflowTrigger';
import { tenantStorage } from '../config/tenantContext';
import { createModels } from '../models';

jest.mock('~/config/winston', () => ({
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
}));

const TENANT_A = 'tenant-aaaaaaaaaaaaaaaaaaaa';
const TENANT_B = 'tenant-bbbbbbbbbbbbbbbbbbbb';

let mongoServer: MongoMemoryServer;
let WorkflowTrigger: mongoose.Model<IWorkflowTrigger>;
let methods: ReturnType<typeof createWorkflowTriggerMethods>;

const user = new mongoose.Types.ObjectId().toString();
const otherUser = new mongoose.Types.ObjectId().toString();
const workflowId = new mongoose.Types.ObjectId().toString();
const otherWorkflowId = new mongoose.Types.ObjectId().toString();

function runAs<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
  return tenantStorage.run({ tenantId }, fn);
}

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create({ instance: { launchTimeout: 60_000 } });
  await mongoose.connect(mongoServer.getUri());
  createModels(mongoose);
  WorkflowTrigger = mongoose.models.WorkflowTrigger as mongoose.Model<IWorkflowTrigger>;
  methods = createWorkflowTriggerMethods(mongoose);
  await WorkflowTrigger.init();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await WorkflowTrigger.deleteMany({});
});

describe('workflow trigger CRUD', () => {
  it('creates schedule triggers with normalized fields and lists them per owner', async () => {
    const at = '2026-01-01T10:00:00.000Z';
    const once = await methods.createWorkflowTrigger({
      workflowId,
      createdBy: user,
      name: 'one shot',
      type: 'once',
      at,
      nextRunAt: at,
    });
    expect(once).toMatchObject({ type: 'once', enabled: true, name: 'one shot' });
    expect(once.at?.toISOString()).toBe(at);

    const interval = await methods.createWorkflowTrigger({
      workflowId,
      createdBy: user,
      type: 'interval',
      everyMs: 60_000,
      anchor: '2026-01-01T00:00:00.000Z',
    });
    expect(interval.everyMs).toBe(60_000);

    const cron = await methods.createWorkflowTrigger({
      workflowId,
      createdBy: user,
      type: 'cron',
      expression: '0 9 * * *',
      timezone: 'UTC',
    });
    expect(cron.expression).toBe('0 9 * * *');

    const webhook = await methods.createWorkflowTrigger({
      workflowId: otherWorkflowId,
      createdBy: user,
      type: 'webhook',
      webhookTokenHash: 'a'.repeat(64),
    });
    expect(webhook.webhookTokenHash).toBe('a'.repeat(64));

    await methods.createWorkflowTrigger({
      workflowId,
      createdBy: otherUser,
      type: 'webhook',
      webhookTokenHash: 'b'.repeat(64),
    });

    expect(await methods.listWorkflowTriggers(user)).toHaveLength(4);
    expect(await methods.listWorkflowTriggers(user, { workflowId })).toHaveLength(3);
    expect(await methods.listWorkflowTriggers(user, { workflowId: otherWorkflowId })).toHaveLength(
      1,
    );
    expect(await methods.listWorkflowTriggers(user, { workflowId: 'bad' })).toEqual([]);
    expect(await methods.listWorkflowTriggers('bad')).toEqual([]);
    expect(await methods.listWorkflowTriggers(user, { limit: 2 })).toHaveLength(2);
  });

  it('validates required fields per type and ids', async () => {
    await expect(
      methods.createWorkflowTrigger({
        workflowId: 'bad',
        createdBy: user,
        type: 'webhook',
        webhookTokenHash: 'x',
      }),
    ).rejects.toThrow(/workflowId/i);
    await expect(
      methods.createWorkflowTrigger({
        workflowId,
        createdBy: 'bad',
        type: 'webhook',
        webhookTokenHash: 'x',
      }),
    ).rejects.toThrow(/createdBy/i);
    await expect(
      methods.createWorkflowTrigger({ workflowId, createdBy: user, type: 'once' }),
    ).rejects.toThrow(/at date/i);
    await expect(
      methods.createWorkflowTrigger({ workflowId, createdBy: user, type: 'interval', everyMs: 0 }),
    ).rejects.toThrow(/everyMs/i);
    await expect(
      methods.createWorkflowTrigger({ workflowId, createdBy: user, type: 'cron', expression: ' ' }),
    ).rejects.toThrow(/expression/i);
    await expect(
      methods.createWorkflowTrigger({ workflowId, createdBy: user, type: 'webhook' }),
    ).rejects.toThrow(/token hash/i);
    await expect(
      methods.createWorkflowTrigger({
        workflowId,
        createdBy: user,
        type: 'bogus' as never,
      }),
    ).rejects.toThrow(/unsupported/i);
  });

  it('updates and deletes only triggers owned by the user', async () => {
    const trigger = await methods.createWorkflowTrigger({
      workflowId,
      createdBy: user,
      type: 'interval',
      everyMs: 60_000,
    });
    const id = trigger._id!.toString();

    const updated = await methods.updateWorkflowTrigger(id, user, {
      name: 'renamed',
      enabled: false,
      everyMs: 120_000,
      expression: null,
      nextRunAt: null,
    });
    expect(updated).toMatchObject({ name: 'renamed', enabled: false, everyMs: 120_000 });
    expect(updated?.nextRunAt).toBeNull();
    expect(await methods.updateWorkflowTrigger(id, otherUser, { enabled: true })).toBeNull();
    await expect(methods.updateWorkflowTrigger(id, user, { everyMs: -1 })).rejects.toThrow(
      /everyMs/i,
    );
    await expect(methods.updateWorkflowTrigger(id, user, { at: 'not-a-date' })).rejects.toThrow(
      /date/i,
    );
    expect(await methods.updateWorkflowTrigger(id, user, {})).toMatchObject({ name: 'renamed' });

    expect(await methods.deleteWorkflowTrigger(id, otherUser)).toBe(false);
    expect(await methods.deleteWorkflowTrigger(id, user)).toBe(true);
    expect(await methods.getWorkflowTrigger(id)).toBeNull();
    expect(await methods.getWorkflowTrigger('bad')).toBeNull();
  });
});

describe('workflow trigger scheduling claims', () => {
  it('lists only enabled due triggers and claims each occurrence once', async () => {
    const now = new Date('2026-01-01T01:00:00.000Z');
    const due = await methods.createWorkflowTrigger({
      workflowId,
      createdBy: user,
      type: 'interval',
      everyMs: 60_000,
      anchor: '2026-01-01T00:00:00.000Z',
      nextRunAt: '2026-01-01T00:59:00.000Z',
    });
    const future = await methods.createWorkflowTrigger({
      workflowId,
      createdBy: user,
      type: 'interval',
      everyMs: 60_000,
      anchor: '2026-01-01T00:00:00.000Z',
      nextRunAt: '2026-01-01T02:00:00.000Z',
    });
    const disabled = await methods.createWorkflowTrigger({
      workflowId,
      createdBy: user,
      type: 'once',
      at: '2026-01-01T00:00:00.000Z',
      enabled: false,
      nextRunAt: '2026-01-01T00:00:00.000Z',
    });
    await methods.createWorkflowTrigger({
      workflowId,
      createdBy: user,
      type: 'webhook',
      webhookTokenHash: 'c'.repeat(64),
    });

    const listed = await methods.listDueWorkflowTriggers(now);
    expect(listed.map((row) => row._id!.toString())).toEqual([due._id!.toString()]);

    const next = new Date('2026-01-01T01:01:00.000Z');
    const claimed = await methods.claimWorkflowTrigger(due._id!.toString(), {
      now,
      runId: 'run-1',
      nextRunAt: next,
    });
    expect(claimed).toMatchObject({ lastRunId: 'run-1' });
    expect(claimed?.lastRunAt?.toISOString()).toBe(now.toISOString());
    expect(claimed?.nextRunAt?.toISOString()).toBe(next.toISOString());

    // Second claim of the same occurrence loses: nextRunAt already advanced.
    expect(
      await methods.claimWorkflowTrigger(due._id!.toString(), {
        now,
        runId: 'run-2',
        nextRunAt: next,
      }),
    ).toBeNull();
    expect(await methods.listDueWorkflowTriggers(now)).toHaveLength(0);

    // A spent one-shot trigger is disabled on claim.
    const once = await methods.createWorkflowTrigger({
      workflowId,
      createdBy: user,
      type: 'once',
      at: '2026-01-01T00:30:00.000Z',
      nextRunAt: '2026-01-01T00:30:00.000Z',
    });
    const claimedOnce = await methods.claimWorkflowTrigger(once._id!.toString(), {
      now,
      runId: 'run-once',
      nextRunAt: null,
    });
    expect(claimedOnce).toMatchObject({ enabled: false, lastRunId: 'run-once' });
    expect(claimedOnce?.nextRunAt).toBeNull();
    expect((await methods.getWorkflowTrigger(once._id!.toString()))?.enabled).toBe(false);

    // Disabled and future rows never appear as due.
    expect(
      await methods.claimWorkflowTrigger(disabled._id!.toString(), {
        now,
        runId: 'run-disabled',
        nextRunAt: null,
      }),
    ).toBeNull();
    expect(
      await methods.claimWorkflowTrigger(future._id!.toString(), {
        now,
        runId: 'run-future',
        nextRunAt: next,
      }),
    ).toBeNull();
  });

  it('claims webhook triggers and records last errors', async () => {
    const trigger = await methods.createWorkflowTrigger({
      workflowId,
      createdBy: user,
      type: 'webhook',
      webhookTokenHash: 'd'.repeat(64),
    });
    const id = trigger._id!.toString();
    const claimed = await methods.claimWebhookWorkflowTrigger(id, {
      now: new Date('2026-01-01T00:00:00.000Z'),
      runId: 'run-hook',
    });
    expect(claimed).toMatchObject({ lastRunId: 'run-hook' });
    expect(
      await methods.claimWebhookWorkflowTrigger('bad', { now: new Date(), runId: 'x' }),
    ).toBeNull();

    const errored = await methods.recordWorkflowTriggerResult(id, { error: 'boom' });
    expect(errored?.lastError).toBe('boom');
    const cleared = await methods.recordWorkflowTriggerResult(id, { error: null });
    expect(cleared?.lastError).toBeUndefined();
    expect(await methods.recordWorkflowTriggerResult('bad', { error: 'x' })).toBeNull();
  });
});

describe('tenant isolation', () => {
  it('keeps triggers invisible across tenants', async () => {
    await runAs(TENANT_A, () =>
      methods.createWorkflowTrigger({
        workflowId,
        createdBy: user,
        type: 'webhook',
        webhookTokenHash: 'e'.repeat(64),
      }),
    );
    expect(await runAs(TENANT_B, () => methods.listWorkflowTriggers(user))).toEqual([]);
    expect(
      await runAs(TENANT_B, () =>
        methods.createWorkflowTrigger({
          workflowId,
          createdBy: user,
          type: 'webhook',
          webhookTokenHash: 'f'.repeat(64),
        }),
      ),
    ).toBeDefined();
  });
});
