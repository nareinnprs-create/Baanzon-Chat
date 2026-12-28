import type { Model } from 'mongoose';
import type {
  IWorkflowRun,
  IWorkflowRunDocument,
  WorkflowRunStatus,
  StartWorkflowRunInput,
  CompleteWorkflowRunInput,
  ListWorkflowRunsOptions,
  RecordWorkflowRunStepInput,
} from '~/types/workflowRun';
import type {
  IWorkflowApprovalAudit,
  IWorkflowApprovalAuditDocument,
  RecordWorkflowApprovalAuditInput,
} from '~/types/workflowApproval';
import { isValidObjectIdString } from '~/utils/objectId';

/** Default page size for run listings. */
export const WORKFLOW_RUN_LIST_DEFAULT_LIMIT = 50;
/** Hard cap on a run listing page. */
export const WORKFLOW_RUN_LIST_MAX_LIMIT = 200;

function normalizeLimit(limit: number | undefined): number {
  if (limit == null || !Number.isFinite(limit) || limit <= 0) {
    return WORKFLOW_RUN_LIST_DEFAULT_LIMIT;
  }
  return Math.min(Math.floor(limit), WORKFLOW_RUN_LIST_MAX_LIMIT);
}

export interface WorkflowRunMethods {
  /** Creates the run, or returns the existing one for a repeated `runId`. */
  startWorkflowRun(input: StartWorkflowRunInput): Promise<IWorkflowRun>;
  getWorkflowRun(userId: string, runId: string): Promise<IWorkflowRun | null>;
  markWorkflowRunRunning(userId: string, runId: string): Promise<IWorkflowRun | null>;
  /** Parks a live run at the next step boundary. */
  markWorkflowRunPaused(userId: string, runId: string): Promise<IWorkflowRun | null>;
  /** Persists one concluded step result (engine checkpoint). */
  recordWorkflowRunStep(input: RecordWorkflowRunStepInput): Promise<IWorkflowRun | null>;
  /** Settles a run into a terminal state. */
  completeWorkflowRun(
    userId: string,
    runId: string,
    input: CompleteWorkflowRunInput,
  ): Promise<IWorkflowRun | null>;
  listWorkflowRunsForUser(
    userId: string,
    options?: ListWorkflowRunsOptions,
  ): Promise<IWorkflowRun[]>;
  listWorkflowRunsForWorkflow(
    workflowId: string,
    options?: ListWorkflowRunsOptions,
  ): Promise<IWorkflowRun[]>;
  /** Appends one approval request/decision audit row for a workflow run. */
  recordWorkflowApprovalAudit(
    input: RecordWorkflowApprovalAuditInput,
  ): Promise<IWorkflowApprovalAudit>;
  /** Lists approval audit rows for one owner-scoped run, oldest first. */
  listWorkflowApprovalAudits(
    userId: string,
    runId: string,
    options?: { limit?: number },
  ): Promise<IWorkflowApprovalAudit[]>;
  /**
   * Parks a run in an explicit operator-recoverable state when a persisted
   * control request (e.g. an approval decision on a crashed owner) cannot be
   * applied automatically.
   */
  markWorkflowRunRecoveryRequired(
    userId: string,
    runId: string,
    input: { error: string; action?: string; at?: string },
  ): Promise<IWorkflowRun | null>;
}

export function createWorkflowRunMethods(mongoose: typeof import('mongoose')): WorkflowRunMethods {
  const WorkflowRun = (): Model<IWorkflowRunDocument> =>
    mongoose.models.WorkflowRun as Model<IWorkflowRunDocument>;
  const WorkflowApprovalAudit = (): Model<IWorkflowApprovalAuditDocument> =>
    mongoose.models.WorkflowApprovalAudit as Model<IWorkflowApprovalAuditDocument>;

  async function startWorkflowRun(input: StartWorkflowRunInput): Promise<IWorkflowRun> {
    if (!isValidObjectIdString(input.workflowId)) {
      throw new Error('A valid workflowId is required');
    }
    if (!isValidObjectIdString(input.user)) {
      throw new Error('A valid user is required');
    }

    const run = await WorkflowRun()
      .findOneAndUpdate(
        { runId: input.runId, user: input.user },
        {
          $setOnInsert: {
            runId: input.runId,
            workflowId: input.workflowId,
            user: input.user,
            status: 'pending',
            metadata: input.metadata,
            startedAt: new Date(),
          },
        },
        { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
      )
      .lean<IWorkflowRun>();
    if (!run) {
      throw new Error('Failed to start workflow run');
    }
    return run;
  }

  async function getWorkflowRun(userId: string, runId: string): Promise<IWorkflowRun | null> {
    if (!isValidObjectIdString(userId)) {
      return null;
    }
    return await WorkflowRun().findOne({ runId, user: userId }).lean<IWorkflowRun>();
  }

  async function markWorkflowRunRunning(
    userId: string,
    runId: string,
  ): Promise<IWorkflowRun | null> {
    if (!isValidObjectIdString(userId)) {
      return null;
    }
    return await WorkflowRun()
      .findOneAndUpdate(
        { runId, user: userId, status: { $in: ['pending', 'running', 'paused'] } },
        { $set: { status: 'running' } },
        { new: true },
      )
      .lean<IWorkflowRun>();
  }

  async function markWorkflowRunPaused(
    userId: string,
    runId: string,
  ): Promise<IWorkflowRun | null> {
    if (!isValidObjectIdString(userId)) {
      return null;
    }
    return await WorkflowRun()
      .findOneAndUpdate(
        { runId, user: userId, status: { $in: ['pending', 'running', 'paused'] } },
        { $set: { status: 'paused' } },
        { new: true, runValidators: true },
      )
      .lean<IWorkflowRun>();
  }

  async function recordWorkflowRunStep(
    input: RecordWorkflowRunStepInput,
  ): Promise<IWorkflowRun | null> {
    if (!isValidObjectIdString(input.user)) {
      return null;
    }
    const set: Record<string, unknown> = {
      [`steps.${input.result.stepId}`]: input.result,
    };
    if (input.nextStepId !== undefined) {
      set.nextStepId = input.nextStepId;
    }
    if (input.variables !== undefined) {
      set.variables = input.variables;
    }
    return await WorkflowRun()
      .findOneAndUpdate({ runId: input.runId, user: input.user }, { $set: set }, { new: true })
      .lean<IWorkflowRun>();
  }

  async function completeWorkflowRun(
    userId: string,
    runId: string,
    input: CompleteWorkflowRunInput,
  ): Promise<IWorkflowRun | null> {
    if (!isValidObjectIdString(userId)) {
      return null;
    }

    const update: Partial<Pick<IWorkflowRun, 'status' | 'error' | 'finishedAt'>> & {
      steps?: Record<string, unknown>;
      nextStepId?: string;
    } = {
      status: input.status,
      finishedAt: new Date(),
    };
    if (input.error !== undefined) {
      update.error = input.error;
    }
    if (input.steps !== undefined) {
      update.steps = input.steps;
    }
    if (input.nextStepId !== undefined) {
      update.nextStepId = input.nextStepId;
    }

    return await WorkflowRun()
      .findOneAndUpdate(
        { runId, user: userId },
        { $set: update },
        { new: true, runValidators: true },
      )
      .lean<IWorkflowRun>();
  }

  async function listWorkflowRunsForUser(
    userId: string,
    options?: ListWorkflowRunsOptions,
  ): Promise<IWorkflowRun[]> {
    if (!isValidObjectIdString(userId)) {
      return [];
    }
    const filter: { user: string; status?: WorkflowRunStatus } = { user: userId };
    if (options?.status !== undefined) {
      filter.status = options.status;
    }
    return await WorkflowRun()
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(normalizeLimit(options?.limit))
      .lean<IWorkflowRun[]>();
  }

  async function listWorkflowRunsForWorkflow(
    workflowId: string,
    options?: ListWorkflowRunsOptions,
  ): Promise<IWorkflowRun[]> {
    if (!isValidObjectIdString(workflowId)) {
      return [];
    }
    const filter: { workflowId: string; status?: WorkflowRunStatus } = { workflowId };
    if (options?.status !== undefined) {
      filter.status = options.status;
    }
    return await WorkflowRun()
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(normalizeLimit(options?.limit))
      .lean<IWorkflowRun[]>();
  }

  async function recordWorkflowApprovalAudit(
    input: RecordWorkflowApprovalAuditInput,
  ): Promise<IWorkflowApprovalAudit> {
    if (!isValidObjectIdString(input.user)) {
      throw new Error('A valid user is required');
    }
    let at = new Date();
    if (input.at instanceof Date) {
      at = input.at;
    } else if (typeof input.at === 'string' && !Number.isNaN(Date.parse(input.at))) {
      at = new Date(input.at);
    }
    const doc: Record<string, unknown> = {
      user: input.user,
      runId: input.runId,
      stepId: input.stepId,
      decision: input.decision,
      at,
    };
    if (input.workflowId != null && isValidObjectIdString(input.workflowId)) {
      doc.workflowId = input.workflowId;
    }
    if (input.reason !== undefined) {
      doc.reason = input.reason;
    }
    if (input.prompt !== undefined) {
      doc.prompt = input.prompt;
    }
    const audit = await new (WorkflowApprovalAudit())(doc).save();
    return audit.toObject();
  }

  async function listWorkflowApprovalAudits(
    userId: string,
    runId: string,
    options?: { limit?: number },
  ): Promise<IWorkflowApprovalAudit[]> {
    if (!isValidObjectIdString(userId) || typeof runId !== 'string' || runId.trim() === '') {
      return [];
    }
    return await WorkflowApprovalAudit()
      .find({ user: userId, runId })
      .sort({ at: 1, _id: 1 })
      .limit(normalizeLimit(options?.limit))
      .lean<IWorkflowApprovalAudit[]>();
  }

  async function markWorkflowRunRecoveryRequired(
    userId: string,
    runId: string,
    input: { error: string; action?: string; at?: string },
  ): Promise<IWorkflowRun | null> {
    if (!isValidObjectIdString(userId)) {
      return null;
    }
    return await WorkflowRun()
      .findOneAndUpdate(
        { runId, user: userId, status: { $nin: ['succeeded', 'failed', 'cancelled'] } },
        {
          $set: {
            status: 'paused',
            error: input.error,
            'metadata.recoveryRequired': {
              action: input.action ?? 'unknown',
              error: input.error,
              at: input.at ?? new Date().toISOString(),
            },
          },
        },
        { new: true, runValidators: true },
      )
      .lean<IWorkflowRun>();
  }

  return {
    startWorkflowRun,
    getWorkflowRun,
    markWorkflowRunRunning,
    markWorkflowRunPaused,
    recordWorkflowRunStep,
    completeWorkflowRun,
    listWorkflowRunsForUser,
    listWorkflowRunsForWorkflow,
    recordWorkflowApprovalAudit,
    listWorkflowApprovalAudits,
    markWorkflowRunRecoveryRequired,
  };
}
