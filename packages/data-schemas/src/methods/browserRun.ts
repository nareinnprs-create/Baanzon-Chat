import type { FilterQuery, Model } from 'mongoose';
import type {
  BrowserApproval,
  BrowserRunStatus,
  CompleteBrowserRunInput,
  CreateBrowserRunInput,
  IBrowserRun,
  IBrowserRunDocument,
  ListBrowserRunsParams,
  UpdateBrowserRunStepInput,
} from '~/types/browserRun';
import { BROWSER_RUN_STATUSES } from '~/types/browserRun';
import { isValidObjectIdString } from '~/utils/objectId';

export const BROWSER_RUN_LIST_DEFAULT_LIMIT = 25;
export const BROWSER_RUN_LIST_MAX_LIMIT = 100;

const knownStatuses = new Set<string>(BROWSER_RUN_STATUSES);
const activeStatuses: BrowserRunStatus[] = ['pending_approval', 'approved', 'running'];

export interface BrowserRunMethods {
  createBrowserRun(input: CreateBrowserRunInput): Promise<IBrowserRun>;
  getBrowserRun(userId: string, runId: string): Promise<IBrowserRun | null>;
  listBrowserRuns(userId: string, params?: ListBrowserRunsParams): Promise<IBrowserRun[]>;
  markBrowserRunRunning(userId: string, runId: string): Promise<IBrowserRun | null>;
  approveBrowserRun(
    userId: string,
    runId: string,
    approval: BrowserApproval,
  ): Promise<IBrowserRun | null>;
  rejectBrowserRun(
    userId: string,
    runId: string,
    approval: BrowserApproval,
  ): Promise<IBrowserRun | null>;
  cancelBrowserRun(userId: string, runId: string, reason?: string): Promise<IBrowserRun | null>;
  updateBrowserRunStep(input: UpdateBrowserRunStepInput): Promise<IBrowserRun | null>;
  completeBrowserRun(input: CompleteBrowserRunInput): Promise<IBrowserRun | null>;
}

function resolveListLimit(limit?: number): number {
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) {
    return BROWSER_RUN_LIST_DEFAULT_LIMIT;
  }
  return Math.min(Math.floor(limit), BROWSER_RUN_LIST_MAX_LIMIT);
}

function assertRunId(runId: string): void {
  if (!isValidObjectIdString(runId)) {
    throw new Error('A browser run id must be a valid id');
  }
}

export function createBrowserRunMethods(mongoose: typeof import('mongoose')): BrowserRunMethods {
  const BrowserRun = (): Model<IBrowserRunDocument> =>
    mongoose.models.BrowserRun as Model<IBrowserRunDocument>;

  async function createBrowserRun(input: CreateBrowserRunInput): Promise<IBrowserRun> {
    if (typeof input.userId !== 'string' || input.userId.trim().length === 0) {
      throw new Error('A browser run requires a userId');
    }
    if (typeof input.goal !== 'string' || input.goal.trim().length === 0) {
      throw new Error('A browser run requires a non-empty goal');
    }
    if (!Array.isArray(input.steps) || input.steps.length === 0) {
      throw new Error('A browser run requires at least one step');
    }
    const doc = await BrowserRun().create({
      userId: input.userId,
      goal: input.goal,
      startUrl: input.startUrl ?? null,
      status: 'pending_approval',
      steps: input.steps.map((step) => ({
        ...step,
        status: 'pending',
        result: null,
        error: null,
        logs: [],
        startedAt: null,
        finishedAt: null,
        durationMs: null,
      })),
      approvals: [],
      results: null,
      error: null,
      startedAt: null,
      finishedAt: null,
    });
    return doc.toObject() as IBrowserRun;
  }

  async function getBrowserRun(userId: string, runId: string): Promise<IBrowserRun | null> {
    if (!isValidObjectIdString(runId)) {
      return null;
    }
    return await BrowserRun()
      .findOne({ _id: new mongoose.Types.ObjectId(runId), userId })
      .lean<IBrowserRun>();
  }

  async function listBrowserRuns(
    userId: string,
    params: ListBrowserRunsParams = {},
  ): Promise<IBrowserRun[]> {
    const filter: FilterQuery<IBrowserRunDocument> = { userId };
    if (params.status && knownStatuses.has(params.status)) {
      filter.status = params.status;
    }
    return await BrowserRun()
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(resolveListLimit(params.limit))
      .lean<IBrowserRun[]>();
  }

  async function markBrowserRunRunning(userId: string, runId: string): Promise<IBrowserRun | null> {
    assertRunId(runId);
    const doc = await BrowserRun().findOneAndUpdate(
      {
        _id: new mongoose.Types.ObjectId(runId),
        userId,
        status: { $in: ['approved', 'running'] },
      },
      { $set: { status: 'running' } },
      { new: true },
    );
    if (!doc) {
      return null;
    }
    if (doc.startedAt == null) {
      doc.startedAt = new Date();
      await doc.save();
    }
    return doc.toObject() as IBrowserRun;
  }

  async function approveBrowserRun(
    userId: string,
    runId: string,
    approval: BrowserApproval,
  ): Promise<IBrowserRun | null> {
    assertRunId(runId);
    return await BrowserRun()
      .findOneAndUpdate(
        { _id: new mongoose.Types.ObjectId(runId), userId, status: 'pending_approval' },
        { $set: { status: 'approved' }, $push: { approvals: approval } },
        { new: true },
      )
      .lean<IBrowserRun>();
  }

  async function rejectBrowserRun(
    userId: string,
    runId: string,
    approval: BrowserApproval,
  ): Promise<IBrowserRun | null> {
    assertRunId(runId);
    return await BrowserRun()
      .findOneAndUpdate(
        { _id: new mongoose.Types.ObjectId(runId), userId, status: 'pending_approval' },
        {
          $set: {
            status: 'rejected',
            error: approval.note ? `Rejected: ${approval.note}` : 'Rejected by user',
            finishedAt: new Date(),
          },
          $push: { approvals: approval },
        },
        { new: true },
      )
      .lean<IBrowserRun>();
  }

  async function cancelBrowserRun(
    userId: string,
    runId: string,
    reason?: string,
  ): Promise<IBrowserRun | null> {
    assertRunId(runId);
    return await BrowserRun()
      .findOneAndUpdate(
        {
          _id: new mongoose.Types.ObjectId(runId),
          userId,
          status: { $in: activeStatuses },
        },
        {
          $set: {
            status: 'cancelled',
            error: reason ? `Cancelled: ${reason}` : 'Cancelled by user',
            finishedAt: new Date(),
          },
        },
        { new: true },
      )
      .lean<IBrowserRun>();
  }

  async function updateBrowserRunStep(
    input: UpdateBrowserRunStepInput,
  ): Promise<IBrowserRun | null> {
    assertRunId(input.runId);
    const { patch } = input;
    const set: Record<string, unknown> = {};
    if (patch.status !== undefined) {
      set['steps.$[step].status'] = patch.status;
    }
    if (patch.result !== undefined) {
      set['steps.$[step].result'] = patch.result;
    }
    if (patch.error !== undefined) {
      set['steps.$[step].error'] = patch.error;
    }
    if (patch.logs !== undefined) {
      set['steps.$[step].logs'] = patch.logs;
    }
    if (patch.startedAt !== undefined) {
      set['steps.$[step].startedAt'] = patch.startedAt;
    }
    if (patch.finishedAt !== undefined) {
      set['steps.$[step].finishedAt'] = patch.finishedAt;
    }
    if (patch.durationMs !== undefined) {
      set['steps.$[step].durationMs'] = patch.durationMs;
    }
    if (Object.keys(set).length === 0) {
      return await getBrowserRun(input.userId, input.runId);
    }
    return await BrowserRun()
      .findOneAndUpdate(
        {
          _id: new mongoose.Types.ObjectId(input.runId),
          userId: input.userId,
          'steps.id': input.stepId,
        },
        { $set: set },
        { new: true, arrayFilters: [{ 'step.id': input.stepId }] },
      )
      .lean<IBrowserRun>();
  }

  async function completeBrowserRun(input: CompleteBrowserRunInput): Promise<IBrowserRun | null> {
    assertRunId(input.runId);
    if (input.status !== 'completed' && input.status !== 'failed' && input.status !== 'cancelled') {
      throw new Error('A browser run completion requires a terminal status');
    }
    const set: Record<string, unknown> = {
      status: input.status,
      finishedAt: input.finishedAt ?? new Date(),
      error: input.error ?? null,
    };
    if (input.results !== undefined) {
      set.results = input.results;
    }
    return await BrowserRun()
      .findOneAndUpdate(
        {
          _id: new mongoose.Types.ObjectId(input.runId),
          userId: input.userId,
          status: { $nin: ['cancelled', 'rejected'] },
        },
        { $set: set },
        { new: true },
      )
      .lean<IBrowserRun>();
  }

  return {
    createBrowserRun,
    getBrowserRun,
    listBrowserRuns,
    markBrowserRunRunning,
    approveBrowserRun,
    rejectBrowserRun,
    cancelBrowserRun,
    updateBrowserRunStep,
    completeBrowserRun,
  };
}
