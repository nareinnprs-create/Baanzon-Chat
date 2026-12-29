import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { IWorkflowControl } from '..';
import { createWorkflowControlMethods } from './workflowControl';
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
let WorkflowControl: mongoose.Model<IWorkflowControl>;
let methods: ReturnType<typeof createWorkflowControlMethods>;

const user = new mongoose.Types.ObjectId().toString();
const otherUser = new mongoose.Types.ObjectId().toString();

function runAs<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
  return tenantStorage.run({ tenantId }, fn);
}

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create({ instance: { launchTimeout: 60_000 } });
  await mongoose.connect(mongoServer.getUri());
  createModels(mongoose);
  WorkflowControl = mongoose.models.WorkflowControl as mongoose.Model<IWorkflowControl>;
  methods = createWorkflowControlMethods(mongoose);
  await WorkflowControl.init();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await WorkflowControl.deleteMany({});
});

describe('workflow control durable records', () => {
  it('saves, updates, reads and deletes a control record with checkpoints', async () => {
    const saved = await methods.saveWorkflowControlRecord({
      userId: user,
      runId: 'run-1',
      state: 'running',
      ownerId: 'replica-a',
      updatedAt: '2026-01-01T00:00:00.000Z',
      checkpoint: { steps: { a: { status: 'succeeded' } }, nextStepId: 'b' },
    });
    expect(saved).toMatchObject({ runId: 'run-1', state: 'running', ownerId: 'replica-a' });
    expect(saved.user.toString()).toBe(user);

    const updated = await methods.saveWorkflowControlRecord({
      userId: user,
      runId: 'run-1',
      state: 'awaiting_approval',
      updatedAt: '2026-01-01T00:00:01.000Z',
      pendingApproval: { stepId: 'gate', prompt: 'Ship?', requestedAt: '2026-01-01T00:00:01.000Z' },
      checkpoint: { steps: { a: { status: 'succeeded' } }, nextStepId: 'gate' },
    });
    expect(updated.state).toBe('awaiting_approval');
    expect(updated.ownerId).toBeUndefined();
    expect(updated.pendingApproval).toMatchObject({ stepId: 'gate' });

    const fetched = await methods.getWorkflowControlRecord(user, 'run-1');
    expect(fetched).toMatchObject({ state: 'awaiting_approval' });
    expect(fetched?.checkpoint).toMatchObject({ nextStepId: 'gate' });
    expect(await methods.getWorkflowControlRecord(otherUser, 'run-1')).toBeNull();
    expect(await methods.getWorkflowControlRecord('bad', 'run-1')).toBeNull();
    expect(await methods.getWorkflowControlRecord(user, '')).toBeNull();

    expect(await methods.deleteWorkflowControlRecord(otherUser, 'run-1')).toBe(false);
    expect(await methods.deleteWorkflowControlRecord(user, 'run-1')).toBe(true);
    expect(await methods.getWorkflowControlRecord(user, 'run-1')).toBeNull();
  });

  it('validates inputs', async () => {
    await expect(
      methods.saveWorkflowControlRecord({ userId: 'bad', runId: 'r', state: 'running' }),
    ).rejects.toThrow(/userId/i);
    await expect(
      methods.saveWorkflowControlRecord({ userId: user, runId: ' ', state: 'running' }),
    ).rejects.toThrow(/runId/i);
    await expect(
      methods.saveWorkflowControlRecord({ userId: user, runId: 'r', state: 'bogus' as never }),
    ).rejects.toThrow(/state/i);
  });

  it('atomically claims a requested action exactly once', async () => {
    await methods.saveWorkflowControlRecord({
      userId: user,
      runId: 'run-1',
      state: 'running',
      requestedAction: { action: 'cancel', reason: 'stop', at: '2026-01-01T00:00:02.000Z' },
    });

    const first = await methods.claimWorkflowControlAction(
      user,
      'run-1',
      '2026-01-01T00:00:02.000Z',
    );
    expect(first?.requestedAction).toMatchObject({ action: 'cancel', reason: 'stop' });
    expect(
      await methods.claimWorkflowControlAction(user, 'run-1', '2026-01-01T00:00:02.000Z'),
    ).toBeNull();
    const after = await methods.getWorkflowControlRecord(user, 'run-1');
    expect(after?.requestedAction).toBeUndefined();
    expect(await methods.claimWorkflowControlAction(user, 'run-1', '')).toBeNull();
  });

  it('lists pending actions and pending approvals for inbox/recovery', async () => {
    await methods.saveWorkflowControlRecord({
      userId: user,
      runId: 'run-action',
      state: 'running',
      requestedAction: { action: 'pause', at: '2026-01-01T00:00:00.000Z' },
    });
    await methods.saveWorkflowControlRecord({
      userId: user,
      runId: 'run-approval',
      state: 'awaiting_approval',
      pendingApproval: { stepId: 'gate', prompt: 'Ship?', requestedAt: '2026-01-01T00:00:01.000Z' },
    });
    await methods.saveWorkflowControlRecord({
      userId: user,
      runId: 'run-done',
      state: 'completed',
      pendingApproval: { stepId: 'gate', requestedAt: '2026-01-01T00:00:01.000Z' },
    });
    await methods.saveWorkflowControlRecord({
      userId: otherUser,
      runId: 'run-other',
      state: 'awaiting_approval',
      pendingApproval: { stepId: 'gate', requestedAt: '2026-01-01T00:00:01.000Z' },
    });

    const actions = await methods.listWorkflowControlRecords({ pendingActionOnly: true });
    expect(actions.map((row) => row.runId)).toEqual(['run-action']);
    const recoverable = await methods.listWorkflowControlRecords({ recoverableOnly: true });
    expect(recoverable.map((row) => row.runId)).toEqual(
      expect.arrayContaining(['run-action', 'run-approval', 'run-other']),
    );
    expect(recoverable.map((row) => row.runId)).not.toContain('run-done');
    const all = await methods.listWorkflowControlRecords({ limit: 2 });
    expect(all).toHaveLength(2);

    const inbox = await methods.listPendingWorkflowApprovalsForUser(user);
    expect(inbox.map((row) => row.runId)).toEqual(['run-approval']);
    expect(await methods.listPendingWorkflowApprovalsForUser('bad')).toEqual([]);
  });
});

describe('tenant isolation', () => {
  it('keeps control records invisible across tenants', async () => {
    await runAs(TENANT_A, () =>
      methods.saveWorkflowControlRecord({ userId: user, runId: 'run-1', state: 'running' }),
    );
    expect(await runAs(TENANT_B, () => methods.getWorkflowControlRecord(user, 'run-1'))).toBeNull();
    expect(
      await runAs(TENANT_B, () => methods.listWorkflowControlRecords({ pendingActionOnly: false })),
    ).toEqual([]);
  });
});
