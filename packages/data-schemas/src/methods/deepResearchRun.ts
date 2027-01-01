import type { Model } from 'mongoose';
import type {
  CreateDeepResearchRunInput,
  IDeepResearchRun,
  IDeepResearchRunDocument,
  UpdateDeepResearchRunInput,
} from '~/types/deepResearchRun';
import { isValidObjectIdString } from '~/utils/objectId';

export const DEEP_RESEARCH_RUN_LIST_DEFAULT_LIMIT = 20;
export const DEEP_RESEARCH_RUN_LIST_MAX_LIMIT = 100;

export interface DeepResearchRunMethods {
  createDeepResearchRun(input: CreateDeepResearchRunInput): Promise<IDeepResearchRun>;
  listDeepResearchRuns(userId: string, limit?: number): Promise<IDeepResearchRun[]>;
  getDeepResearchRun(userId: string, runId: string): Promise<IDeepResearchRun | null>;
  updateDeepResearchRun(
    userId: string,
    runId: string,
    patch: UpdateDeepResearchRunInput,
  ): Promise<IDeepResearchRun | null>;
  deleteDeepResearchRun(userId: string, runId: string): Promise<boolean>;
}

function normalizeLimit(limit: number | undefined): number {
  if (limit == null || !Number.isFinite(limit) || limit <= 0) {
    return DEEP_RESEARCH_RUN_LIST_DEFAULT_LIMIT;
  }
  return Math.min(Math.floor(limit), DEEP_RESEARCH_RUN_LIST_MAX_LIMIT);
}

function normalizeTopic(topic: unknown): string {
  if (typeof topic !== 'string') {
    throw new Error('A deep research run requires a topic');
  }
  const trimmed = topic.trim();
  if (!trimmed) {
    throw new Error('A deep research run requires a topic');
  }
  return trimmed.slice(0, 500);
}

export function createDeepResearchRunMethods(
  mongoose: typeof import('mongoose'),
): DeepResearchRunMethods {
  const DeepResearchRun = (): Model<IDeepResearchRunDocument> =>
    mongoose.models.DeepResearchRun as Model<IDeepResearchRunDocument>;

  async function createDeepResearchRun(
    input: CreateDeepResearchRunInput,
  ): Promise<IDeepResearchRun> {
    if (!isValidObjectIdString(input.user)) {
      throw new Error('A valid user is required');
    }
    const doc = await DeepResearchRun().create({
      user: input.user,
      topic: normalizeTopic(input.topic),
      ...(input.templateId ? { templateId: input.templateId } : {}),
      ...(input.scope !== undefined ? { scope: input.scope } : {}),
      status:
        typeof input.status === 'string' && input.status.trim() ? input.status.trim() : 'saved',
      ...(input.plan !== undefined ? { plan: input.plan } : {}),
      ...(input.report !== undefined ? { report: input.report } : {}),
      ...(input.stepCursor !== undefined ? { stepCursor: input.stepCursor } : {}),
    });
    return doc.toObject() as IDeepResearchRun;
  }

  async function listDeepResearchRuns(userId: string, limit?: number): Promise<IDeepResearchRun[]> {
    if (!isValidObjectIdString(userId)) {
      return [];
    }
    return await DeepResearchRun()
      .find({ user: userId })
      .sort({ updatedAt: -1, _id: -1 })
      .limit(normalizeLimit(limit))
      .lean<IDeepResearchRun[]>();
  }

  async function getDeepResearchRun(
    userId: string,
    runId: string,
  ): Promise<IDeepResearchRun | null> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(runId)) {
      return null;
    }
    return await DeepResearchRun().findOne({ _id: runId, user: userId }).lean<IDeepResearchRun>();
  }

  async function updateDeepResearchRun(
    userId: string,
    runId: string,
    patch: UpdateDeepResearchRunInput,
  ): Promise<IDeepResearchRun | null> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(runId)) {
      return null;
    }
    const update: Record<string, unknown> = {};
    if (patch.topic !== undefined) {
      update.topic = normalizeTopic(patch.topic);
    }
    if (patch.templateId !== undefined) {
      update.templateId = patch.templateId;
    }
    if (patch.scope !== undefined) {
      update.scope = patch.scope;
    }
    if (patch.status !== undefined) {
      update.status = patch.status;
    }
    if (patch.plan !== undefined) {
      update.plan = patch.plan;
    }
    if (patch.report !== undefined) {
      update.report = patch.report;
    }
    if (patch.stepCursor !== undefined) {
      update.stepCursor = patch.stepCursor;
    }
    if (Object.keys(update).length === 0) {
      return await getDeepResearchRun(userId, runId);
    }
    return await DeepResearchRun()
      .findOneAndUpdate(
        { _id: runId, user: userId },
        { $set: update },
        { new: true, runValidators: true },
      )
      .lean<IDeepResearchRun>();
  }

  async function deleteDeepResearchRun(userId: string, runId: string): Promise<boolean> {
    if (!isValidObjectIdString(userId) || !isValidObjectIdString(runId)) {
      return false;
    }
    const result = await DeepResearchRun().deleteOne({ _id: runId, user: userId });
    return result.deletedCount === 1;
  }

  return {
    createDeepResearchRun,
    listDeepResearchRuns,
    getDeepResearchRun,
    updateDeepResearchRun,
    deleteDeepResearchRun,
  };
}
