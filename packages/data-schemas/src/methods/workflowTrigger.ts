import type { Model } from 'mongoose';
import type {
  IWorkflowTrigger,
  IWorkflowTriggerDocument,
  WorkflowTriggerType,
  CreateWorkflowTriggerInput,
  UpdateWorkflowTriggerInput,
  ListWorkflowTriggersOptions,
  ClaimWorkflowTriggerInput,
} from '~/types/workflowTrigger';
import { isValidObjectIdString } from '~/utils/objectId';

/** Default page size for trigger listings. */
export const WORKFLOW_TRIGGER_LIST_DEFAULT_LIMIT = 100;
/** Hard cap on a trigger listing page. */
export const WORKFLOW_TRIGGER_LIST_MAX_LIMIT = 500;
/** Max due triggers scanned per scheduler tick. */
export const WORKFLOW_TRIGGER_DUE_MAX_LIMIT = 200;

const TRIGGER_TYPES: readonly WorkflowTriggerType[] = ['once', 'interval', 'cron', 'webhook'];

function normalizeLimit(limit: number | undefined, fallback: number, max: number): number {
  if (limit == null || !Number.isFinite(limit) || limit <= 0) {
    return fallback;
  }
  return Math.min(Math.floor(limit), max);
}

function parseDate(value: Date | string | null | undefined, field: string): Date | undefined {
  if (value == null) {
    return undefined;
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`A valid ${field} date is required`);
  }
  return date;
}

export interface WorkflowTriggerMethods {
  createWorkflowTrigger(input: CreateWorkflowTriggerInput): Promise<IWorkflowTrigger>;
  getWorkflowTrigger(triggerId: string): Promise<IWorkflowTrigger | null>;
  listWorkflowTriggers(
    userId: string,
    options?: ListWorkflowTriggersOptions,
  ): Promise<IWorkflowTrigger[]>;
  updateWorkflowTrigger(
    triggerId: string,
    userId: string,
    patch: UpdateWorkflowTriggerInput,
  ): Promise<IWorkflowTrigger | null>;
  deleteWorkflowTrigger(triggerId: string, userId: string): Promise<boolean>;
  /** Enabled scheduled triggers whose next fire instant is at or before `now`. */
  listDueWorkflowTriggers(
    now: Date,
    options?: { limit?: number },
  ): Promise<IWorkflowTrigger[]>;
  /**
   * Atomically claims a due trigger: advances `nextRunAt`/`lastRunAt` only when
   * the row is still due, so two replicas cannot fire the same occurrence.
   */
  claimWorkflowTrigger(
    triggerId: string,
    input: ClaimWorkflowTriggerInput,
  ): Promise<IWorkflowTrigger | null>;
  /** Atomically claims a webhook trigger for one invocation. */
  claimWebhookWorkflowTrigger(
    triggerId: string,
    input: { now: Date; runId: string },
  ): Promise<IWorkflowTrigger | null>;
  recordWorkflowTriggerResult(
    triggerId: string,
    input: { error?: string | null },
  ): Promise<IWorkflowTrigger | null>;
}

export function createWorkflowTriggerMethods(
  mongoose: typeof import('mongoose'),
): WorkflowTriggerMethods {
  const WorkflowTrigger = (): Model<IWorkflowTriggerDocument> =>
    mongoose.models.WorkflowTrigger as Model<IWorkflowTriggerDocument>;

  async function createWorkflowTrigger(
    input: CreateWorkflowTriggerInput,
  ): Promise<IWorkflowTrigger> {
    if (!isValidObjectIdString(input.workflowId)) {
      throw new Error('A valid workflowId is required');
    }
    if (!isValidObjectIdString(input.createdBy)) {
      throw new Error('A valid createdBy is required');
    }
    if (!TRIGGER_TYPES.includes(input.type)) {
      throw new Error('Unsupported workflow trigger type');
    }
    const doc: Record<string, unknown> = {
      workflowId: input.workflowId,
      createdBy: input.createdBy,
      type: input.type,
      enabled: input.enabled ?? true,
    };
    if (input.name != null) {
      doc.name = input.name.trim();
    }
    if (input.type === 'once') {
      const at = parseDate(input.at, 'at');
      if (at == null) {
        throw new Error('A once trigger requires an at date');
      }
      doc.at = at;
    }
    if (input.type === 'interval') {
      if (typeof input.everyMs !== 'number' || !(input.everyMs > 0)) {
        throw new Error('An interval trigger requires a positive everyMs');
      }
      doc.everyMs = input.everyMs;
      const anchor = parseDate(input.anchor, 'anchor');
      if (anchor != null) {
        doc.anchor = anchor;
      }
    }
    if (input.type === 'cron') {
      const expression = typeof input.expression === 'string' ? input.expression.trim() : '';
      if (!expression) {
        throw new Error('A cron trigger requires an expression');
      }
      doc.expression = expression;
      if (input.timezone != null) {
        doc.timezone = input.timezone.trim();
      }
    }
    if (input.type === 'webhook') {
      if (typeof input.webhookTokenHash !== 'string' || input.webhookTokenHash.trim() === '') {
        throw new Error('A webhook trigger requires a token hash');
      }
      doc.webhookTokenHash = input.webhookTokenHash.trim();
    }
    const nextRunAt = parseDate(input.nextRunAt, 'nextRunAt');
    if (nextRunAt != null) {
      doc.nextRunAt = nextRunAt;
    }
    const created = await WorkflowTrigger().create(doc);
    return created.toObject() as IWorkflowTrigger;
  }

  async function getWorkflowTrigger(triggerId: string): Promise<IWorkflowTrigger | null> {
    if (!isValidObjectIdString(triggerId)) {
      return null;
    }
    return await WorkflowTrigger().findById(triggerId).lean<IWorkflowTrigger>();
  }

  async function listWorkflowTriggers(
    userId: string,
    options?: ListWorkflowTriggersOptions,
  ): Promise<IWorkflowTrigger[]> {
    if (!isValidObjectIdString(userId)) {
      return [];
    }
    const filter: { createdBy: string; workflowId?: string } = { createdBy: userId };
    if (options?.workflowId !== undefined) {
      if (!isValidObjectIdString(options.workflowId)) {
        return [];
      }
      filter.workflowId = options.workflowId;
    }
    return await WorkflowTrigger()
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(
        normalizeLimit(
          options?.limit,
          WORKFLOW_TRIGGER_LIST_DEFAULT_LIMIT,
          WORKFLOW_TRIGGER_LIST_MAX_LIMIT,
        ),
      )
      .lean<IWorkflowTrigger[]>();
  }

  async function updateWorkflowTrigger(
    triggerId: string,
    userId: string,
    patch: UpdateWorkflowTriggerInput,
  ): Promise<IWorkflowTrigger | null> {
    if (!isValidObjectIdString(triggerId) || !isValidObjectIdString(userId)) {
      return null;
    }
    const set: Record<string, unknown> = {};
    const unset: Record<string, ''> = {};
    if (patch.name !== undefined) {
      set.name = patch.name.trim();
    }
    if (patch.enabled !== undefined) {
      set.enabled = patch.enabled;
    }
    if (patch.at !== undefined) {
      const at = parseDate(patch.at, 'at');
      if (at != null) {
        set.at = at;
      } else {
        unset.at = '';
      }
    }
    if (patch.everyMs !== undefined) {
      if (patch.everyMs == null) {
        unset.everyMs = '';
      } else {
        if (!(patch.everyMs > 0)) {
          throw new Error('An interval trigger requires a positive everyMs');
        }
        set.everyMs = patch.everyMs;
      }
    }
    if (patch.anchor !== undefined) {
      const anchor = parseDate(patch.anchor, 'anchor');
      if (anchor != null) {
        set.anchor = anchor;
      } else {
        unset.anchor = '';
      }
    }
    if (patch.expression !== undefined) {
      if (patch.expression == null || patch.expression.trim() === '') {
        unset.expression = '';
      } else {
        set.expression = patch.expression.trim();
      }
    }
    if (patch.timezone !== undefined) {
      if (patch.timezone == null || patch.timezone.trim() === '') {
        unset.timezone = '';
      } else {
        set.timezone = patch.timezone.trim();
      }
    }
    if (patch.webhookTokenHash !== undefined) {
      set.webhookTokenHash = patch.webhookTokenHash.trim();
    }
    if (patch.nextRunAt !== undefined) {
      const next = parseDate(patch.nextRunAt, 'nextRunAt');
      set.nextRunAt = next ?? null;
    }
    const update: Record<string, unknown> = {};
    if (Object.keys(set).length > 0) {
      update.$set = set;
    }
    if (Object.keys(unset).length > 0) {
      update.$unset = unset;
    }
    if (Object.keys(update).length === 0) {
      const existing = await getWorkflowTrigger(triggerId);
      if (!existing) {
        return null;
      }
      return existing.createdBy?.toString?.() === userId ? existing : null;
    }
    return await WorkflowTrigger()
      .findOneAndUpdate({ _id: triggerId, createdBy: userId }, update, {
        new: true,
        runValidators: true,
      })
      .lean<IWorkflowTrigger>();
  }

  async function deleteWorkflowTrigger(triggerId: string, userId: string): Promise<boolean> {
    if (!isValidObjectIdString(triggerId) || !isValidObjectIdString(userId)) {
      return false;
    }
    const deleted = await WorkflowTrigger().findOneAndDelete({
      _id: triggerId,
      createdBy: userId,
    });
    return deleted != null;
  }

  async function listDueWorkflowTriggers(
    now: Date,
    options?: { limit?: number },
  ): Promise<IWorkflowTrigger[]> {
    return await WorkflowTrigger()
      .find({
        enabled: true,
        type: { $in: ['once', 'interval', 'cron'] },
        nextRunAt: { $lte: now, $ne: null },
      })
      .sort({ nextRunAt: 1, _id: 1 })
      .limit(
        normalizeLimit(
          options?.limit,
          WORKFLOW_TRIGGER_DUE_MAX_LIMIT,
          WORKFLOW_TRIGGER_DUE_MAX_LIMIT,
        ),
      )
      .lean<IWorkflowTrigger[]>();
  }

  async function claimWorkflowTrigger(
    triggerId: string,
    input: ClaimWorkflowTriggerInput,
  ): Promise<IWorkflowTrigger | null> {
    if (!isValidObjectIdString(triggerId)) {
      return null;
    }
    const set: Record<string, unknown> = {
      lastRunAt: input.now,
      lastRunId: input.runId,
      nextRunAt: input.nextRunAt,
    };
    if (input.nextRunAt == null) {
      set.enabled = false;
    }
    return await WorkflowTrigger()
      .findOneAndUpdate(
        {
          _id: triggerId,
          enabled: true,
          nextRunAt: { $lte: input.now, $ne: null },
        },
        { $set: set, $unset: { lastError: '' } },
        { new: true },
      )
      .lean<IWorkflowTrigger>();
  }

  async function claimWebhookWorkflowTrigger(
    triggerId: string,
    input: { now: Date; runId: string },
  ): Promise<IWorkflowTrigger | null> {
    if (!isValidObjectIdString(triggerId)) {
      return null;
    }
    return await WorkflowTrigger()
      .findOneAndUpdate(
        { _id: triggerId, enabled: true, type: 'webhook' },
        {
          $set: { lastRunAt: input.now, lastRunId: input.runId },
          $unset: { lastError: '' },
        },
        { new: true },
      )
      .lean<IWorkflowTrigger>();
  }

  async function recordWorkflowTriggerResult(
    triggerId: string,
    input: { error?: string | null },
  ): Promise<IWorkflowTrigger | null> {
    if (!isValidObjectIdString(triggerId)) {
      return null;
    }
    const update =
      input.error == null
        ? { $unset: { lastError: '' } }
        : { $set: { lastError: String(input.error).slice(0, 1000) } };
    return await WorkflowTrigger()
      .findByIdAndUpdate(triggerId, update, { new: true })
      .lean<IWorkflowTrigger>();
  }

  return {
    createWorkflowTrigger,
    getWorkflowTrigger,
    listWorkflowTriggers,
    updateWorkflowTrigger,
    deleteWorkflowTrigger,
    listDueWorkflowTriggers,
    claimWorkflowTrigger,
    claimWebhookWorkflowTrigger,
    recordWorkflowTriggerResult,
  };
}
