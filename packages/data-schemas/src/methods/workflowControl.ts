import type { Model } from 'mongoose';
import type {
  IWorkflowControl,
  IWorkflowControlDocument,
  WorkflowControlState,
  SaveWorkflowControlRecordInput,
  ListWorkflowControlRecordsOptions,
} from '~/types/workflowControl';
import { isValidObjectIdString } from '~/utils/objectId';

/** Default page size for control record scans. */
export const WORKFLOW_CONTROL_LIST_DEFAULT_LIMIT = 50;
/** Hard cap on a control record scan page. */
export const WORKFLOW_CONTROL_LIST_MAX_LIMIT = 200;

const CONTROL_STATES: readonly WorkflowControlState[] = [
  'queued',
  'running',
  'paused',
  'awaiting_approval',
  'completed',
  'failed',
  'cancelled',
];

const TERMINAL_STATES: readonly WorkflowControlState[] = ['completed', 'failed', 'cancelled'];

function normalizeLimit(limit: number | undefined): number {
  if (limit == null || !Number.isFinite(limit) || limit <= 0) {
    return WORKFLOW_CONTROL_LIST_DEFAULT_LIMIT;
  }
  return Math.min(Math.floor(limit), WORKFLOW_CONTROL_LIST_MAX_LIMIT);
}

export interface WorkflowControlMethods {
  /** Upserts the durable control record for one owner-scoped run. */
  saveWorkflowControlRecord(input: SaveWorkflowControlRecordInput): Promise<IWorkflowControl>;
  getWorkflowControlRecord(userId: string, runId: string): Promise<IWorkflowControl | null>;
  /**
   * Atomically clears `requestedAction` when it still matches `requestedAt`,
   * returning the pre-claim record so only one recovery worker applies it.
   */
  claimWorkflowControlAction(
    userId: string,
    runId: string,
    requestedAt: string,
  ): Promise<IWorkflowControl | null>;
  deleteWorkflowControlRecord(userId: string, runId: string): Promise<boolean>;
  listWorkflowControlRecords(
    options?: ListWorkflowControlRecordsOptions,
  ): Promise<IWorkflowControl[]>;
  /** Pending approval records across all of one user's runs (inbox). */
  listPendingWorkflowApprovalsForUser(
    userId: string,
    options?: { limit?: number },
  ): Promise<IWorkflowControl[]>;
}

export function createWorkflowControlMethods(
  mongoose: typeof import('mongoose'),
): WorkflowControlMethods {
  const WorkflowControl = (): Model<IWorkflowControlDocument> =>
    mongoose.models.WorkflowControl as Model<IWorkflowControlDocument>;

  async function saveWorkflowControlRecord(
    input: SaveWorkflowControlRecordInput,
  ): Promise<IWorkflowControl> {
    if (!isValidObjectIdString(input.userId)) {
      throw new Error('A valid userId is required');
    }
    const runId = typeof input.runId === 'string' ? input.runId.trim() : '';
    if (!runId) {
      throw new Error('A valid runId is required');
    }
    if (!CONTROL_STATES.includes(input.state)) {
      throw new Error('Unsupported workflow control state');
    }
    const set: Record<string, unknown> = {
      state: input.state,
      updatedAt: input.updatedAt ?? new Date().toISOString(),
    };
    const unset: Record<string, ''> = {};
    for (const field of ['ownerId', 'requestedAction', 'pendingApproval', 'checkpoint'] as const) {
      const value = input[field];
      if (value == null) {
        unset[field] = '';
      } else {
        set[field] = value;
      }
    }
    const update: Record<string, unknown> = { $set: set };
    if (Object.keys(unset).length > 0) {
      update.$unset = unset;
    }
    const saved = await WorkflowControl()
      .findOneAndUpdate({ runId, user: input.userId }, update, {
        new: true,
        upsert: true,
        runValidators: true,
        setDefaultsOnInsert: true,
      })
      .lean<IWorkflowControl>();
    if (!saved) {
      throw new Error('Failed to save workflow control record');
    }
    return saved;
  }

  async function getWorkflowControlRecord(
    userId: string,
    runId: string,
  ): Promise<IWorkflowControl | null> {
    if (!isValidObjectIdString(userId) || typeof runId !== 'string' || runId.trim() === '') {
      return null;
    }
    return await WorkflowControl()
      .findOne({ user: userId, runId: runId.trim() })
      .lean<IWorkflowControl>();
  }

  async function claimWorkflowControlAction(
    userId: string,
    runId: string,
    requestedAt: string,
  ): Promise<IWorkflowControl | null> {
    if (
      !isValidObjectIdString(userId) ||
      typeof runId !== 'string' ||
      runId.trim() === '' ||
      typeof requestedAt !== 'string' ||
      requestedAt.trim() === ''
    ) {
      return null;
    }
    return await WorkflowControl()
      .findOneAndUpdate(
        { user: userId, runId: runId.trim(), 'requestedAction.at': requestedAt },
        {
          $unset: { requestedAction: '' },
          $set: { updatedAt: new Date().toISOString() },
        },
        { new: false },
      )
      .lean<IWorkflowControl>();
  }

  async function deleteWorkflowControlRecord(userId: string, runId: string): Promise<boolean> {
    if (!isValidObjectIdString(userId) || typeof runId !== 'string' || runId.trim() === '') {
      return false;
    }
    const result = await WorkflowControl().deleteOne({ user: userId, runId: runId.trim() });
    return (result.deletedCount ?? 0) > 0;
  }

  async function listWorkflowControlRecords(
    options?: ListWorkflowControlRecordsOptions,
  ): Promise<IWorkflowControl[]> {
    const filter: Record<string, unknown> = {};
    if (options?.pendingActionOnly) {
      filter.requestedAction = { $exists: true, $ne: null };
    }
    if (options?.pendingApprovalOnly) {
      filter.pendingApproval = { $exists: true, $ne: null };
      filter.state = { $nin: TERMINAL_STATES };
    }
    if (options?.recoverableOnly) {
      filter.$or = [
        { requestedAction: { $exists: true, $ne: null } },
        { state: 'awaiting_approval' },
        { pendingApproval: { $exists: true, $ne: null }, state: { $nin: TERMINAL_STATES } },
      ];
    }
    if (options?.states?.length) {
      filter.state = { $in: options.states };
    }
    return await WorkflowControl()
      .find(filter)
      .sort({ updatedAt: 1, _id: 1 })
      .limit(normalizeLimit(options?.limit))
      .lean<IWorkflowControl[]>();
  }

  async function listPendingWorkflowApprovalsForUser(
    userId: string,
    options?: { limit?: number },
  ): Promise<IWorkflowControl[]> {
    if (!isValidObjectIdString(userId)) {
      return [];
    }
    return await WorkflowControl()
      .find({
        user: userId,
        pendingApproval: { $exists: true, $ne: null },
        state: { $nin: TERMINAL_STATES },
      })
      .sort({ updatedAt: -1, _id: -1 })
      .limit(normalizeLimit(options?.limit))
      .lean<IWorkflowControl[]>();
  }

  return {
    saveWorkflowControlRecord,
    getWorkflowControlRecord,
    claimWorkflowControlAction,
    deleteWorkflowControlRecord,
    listWorkflowControlRecords,
    listPendingWorkflowApprovalsForUser,
  };
}
