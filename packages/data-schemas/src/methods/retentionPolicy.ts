import type { FilterQuery, Model } from 'mongoose';
import type {
  CreateRetentionPolicyInput,
  IRetentionPolicy,
  RetentionPolicy,
  RetentionPurgeReport,
  RunRetentionPurgeInput,
  UpdateRetentionPolicyInput,
} from '~/types/enterprise';
import type { IConversation, IMessage, IMongoFile, IAuditLog } from '~/types';
import { auditChainKey, createAuditLogMethods } from './auditLog';
import { ensureEnterpriseModels } from '~/models/enterprise';
import { isValidObjectIdString } from '~/utils/objectId';
import { tenantStorage } from '~/config/tenantContext';
import auditLogSchema from '~/schema/auditLog';

const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface RetentionPolicyMethods {
  listRetentionPolicies: (tenantId?: string) => Promise<RetentionPolicy[]>;
  getRetentionPolicy: (tenantId: string | undefined, id: string) => Promise<RetentionPolicy | null>;
  createRetentionPolicy: (
    tenantId: string | undefined,
    input: CreateRetentionPolicyInput,
  ) => Promise<RetentionPolicy>;
  updateRetentionPolicy: (
    tenantId: string | undefined,
    id: string,
    patch: UpdateRetentionPolicyInput,
  ) => Promise<RetentionPolicy | null>;
  deleteRetentionPolicy: (
    tenantId: string | undefined,
    id: string,
  ) => Promise<RetentionPolicy | null>;
  runRetentionPurge: (
    tenantId: string | undefined,
    input: RunRetentionPurgeInput,
  ) => Promise<RetentionPurgeReport>;
}

function runInTenant<T>(tenantId: string | undefined, fn: () => Promise<T>): Promise<T> {
  if (typeof tenantId === 'string' && tenantId.trim().length > 0) {
    return tenantStorage.run({ tenantId }, fn);
  }
  return fn();
}

function tenantMatch(tenantId?: string): FilterQuery<unknown> {
  if (typeof tenantId === 'string' && tenantId.trim().length > 0) {
    return { tenantId };
  }
  return { $or: [{ tenantId: { $exists: false } }, { tenantId: null }, { tenantId: '' }] };
}

function normalizeDays(value: unknown, label: string): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new Error(`${label} must be an integer number of days`);
  }
  if (value < 1 || value > 3650) {
    throw new Error(`${label} must be between 1 and 3650 days`);
  }
  return value;
}

function validateScopeTarget(
  scope: unknown,
  targetId: unknown,
): {
  scope: 'workspace' | 'user';
  targetId: string;
} {
  if (scope !== 'workspace' && scope !== 'user') {
    throw new Error('scope must be "workspace" or "user"');
  }
  if (typeof targetId !== 'string' || targetId.trim().length === 0) {
    throw new Error('targetId is required');
  }
  const trimmed = targetId.trim();
  if (trimmed.length > 128) {
    throw new Error('targetId is too long');
  }
  return { scope, targetId: trimmed };
}

function mapPolicy(doc: IRetentionPolicy & { _id?: { toString(): string } }): RetentionPolicy {
  return {
    id: doc._id?.toString() ?? '',
    ...(doc.tenantId ? { tenantId: doc.tenantId } : {}),
    scope: doc.scope,
    targetId: doc.targetId,
    conversationDays: doc.conversationDays ?? null,
    uploadDays: doc.uploadDays ?? null,
    auditDays: doc.auditDays ?? null,
    // Older policies predate the extended purge targets: expose them as null
    // (disabled) instead of undefined so callers never infer a missing value.
    memoryDays: doc.memoryDays ?? null,
    artifactDays: doc.artifactDays ?? null,
    workflowDays: doc.workflowDays ?? null,
    indiaRecordDays: doc.indiaRecordDays ?? null,
    enabled: doc.enabled !== false,
    ...(doc.updatedBy ? { updatedBy: doc.updatedBy } : {}),
    ...(doc.createdAt ? { createdAt: doc.createdAt } : {}),
    ...(doc.updatedAt ? { updatedAt: doc.updatedAt } : {}),
  };
}

export function createRetentionPolicyMethods(
  mongoose: typeof import('mongoose'),
): RetentionPolicyMethods {
  const models = () => ensureEnterpriseModels(mongoose);
  const auditMethods = () => {
    if (!mongoose.models.AuditLog) {
      mongoose.model<IAuditLog>('AuditLog', auditLogSchema);
    }
    return createAuditLogMethods(mongoose);
  };

  async function listRetentionPolicies(tenantId?: string): Promise<RetentionPolicy[]> {
    const { RetentionPolicy: RetentionPolicyModel } = models();
    return runInTenant(tenantId, async () => {
      const docs = await RetentionPolicyModel.find(tenantMatch(tenantId))
        .sort({ scope: 1, targetId: 1 })
        .lean();
      return docs.map((doc) => mapPolicy(doc as never));
    });
  }

  async function getRetentionPolicy(
    tenantId: string | undefined,
    id: string,
  ): Promise<RetentionPolicy | null> {
    if (!OBJECT_ID_RE.test(id)) return null;
    const { RetentionPolicy: RetentionPolicyModel } = models();
    return runInTenant(tenantId, async () => {
      const doc = await RetentionPolicyModel.findOne({
        _id: id,
        ...tenantMatch(tenantId),
      }).lean();
      return doc ? mapPolicy(doc as never) : null;
    });
  }

  async function createRetentionPolicy(
    tenantId: string | undefined,
    input: CreateRetentionPolicyInput,
  ): Promise<RetentionPolicy> {
    const { RetentionPolicy: RetentionPolicyModel } = models();
    const { scope, targetId } = validateScopeTarget(input.scope, input.targetId);
    const conversationDays = normalizeDays(input.conversationDays, 'conversationDays');
    const uploadDays = normalizeDays(input.uploadDays, 'uploadDays');
    const auditDays = normalizeDays(input.auditDays, 'auditDays');
    const memoryDays = normalizeDays(input.memoryDays, 'memoryDays');
    const artifactDays = normalizeDays(input.artifactDays, 'artifactDays');
    const workflowDays = normalizeDays(input.workflowDays, 'workflowDays');
    const indiaRecordDays = normalizeDays(input.indiaRecordDays, 'indiaRecordDays');
    return runInTenant(tenantId, async () => {
      const doc = await RetentionPolicyModel.create({
        ...(tenantId ? { tenantId } : {}),
        scope,
        targetId,
        conversationDays,
        uploadDays,
        auditDays,
        ...(input.memoryDays !== undefined ? { memoryDays } : {}),
        ...(input.artifactDays !== undefined ? { artifactDays } : {}),
        ...(input.workflowDays !== undefined ? { workflowDays } : {}),
        ...(input.indiaRecordDays !== undefined ? { indiaRecordDays } : {}),
        enabled: input.enabled !== false,
        ...(input.updatedBy ? { updatedBy: input.updatedBy } : {}),
      });
      return mapPolicy(doc.toObject() as never);
    });
  }

  async function updateRetentionPolicy(
    tenantId: string | undefined,
    id: string,
    patch: UpdateRetentionPolicyInput,
  ): Promise<RetentionPolicy | null> {
    if (!OBJECT_ID_RE.test(id)) return null;
    const { RetentionPolicy: RetentionPolicyModel } = models();
    const update: Record<string, unknown> = {};
    if (patch.conversationDays !== undefined) {
      update.conversationDays = normalizeDays(patch.conversationDays, 'conversationDays');
    }
    if (patch.uploadDays !== undefined) {
      update.uploadDays = normalizeDays(patch.uploadDays, 'uploadDays');
    }
    if (patch.auditDays !== undefined) {
      update.auditDays = normalizeDays(patch.auditDays, 'auditDays');
    }
    if (patch.memoryDays !== undefined) {
      update.memoryDays = normalizeDays(patch.memoryDays, 'memoryDays');
    }
    if (patch.artifactDays !== undefined) {
      update.artifactDays = normalizeDays(patch.artifactDays, 'artifactDays');
    }
    if (patch.workflowDays !== undefined) {
      update.workflowDays = normalizeDays(patch.workflowDays, 'workflowDays');
    }
    if (patch.indiaRecordDays !== undefined) {
      update.indiaRecordDays = normalizeDays(patch.indiaRecordDays, 'indiaRecordDays');
    }
    if (patch.enabled !== undefined) {
      if (typeof patch.enabled !== 'boolean') throw new Error('enabled must be a boolean');
      update.enabled = patch.enabled;
    }
    if (patch.updatedBy !== undefined) update.updatedBy = patch.updatedBy;
    return runInTenant(tenantId, async () => {
      const doc = await RetentionPolicyModel.findOneAndUpdate(
        { _id: id, ...tenantMatch(tenantId) },
        { $set: update },
        { new: true, runValidators: true },
      ).lean();
      return doc ? mapPolicy(doc as never) : null;
    });
  }

  async function deleteRetentionPolicy(
    tenantId: string | undefined,
    id: string,
  ): Promise<RetentionPolicy | null> {
    if (!OBJECT_ID_RE.test(id)) return null;
    const { RetentionPolicy: RetentionPolicyModel } = models();
    return runInTenant(tenantId, async () => {
      const doc = await RetentionPolicyModel.findOneAndDelete({
        _id: id,
        ...tenantMatch(tenantId),
      }).lean();
      return doc ? mapPolicy(doc as never) : null;
    });
  }

  async function runRetentionPurge(
    tenantId: string | undefined,
    input: RunRetentionPurgeInput,
  ): Promise<RetentionPurgeReport> {
    const { scope, targetId } = validateScopeTarget(input.scope, input.targetId);
    const conversationDays = normalizeDays(input.conversationDays, 'conversationDays');
    const uploadDays = normalizeDays(input.uploadDays, 'uploadDays');
    const auditDays = normalizeDays(input.auditDays, 'auditDays');
    const now = input.now ?? new Date();
    const dryRun = input.dryRun === true;

    const cutoffFor = (days: number | null): Date | undefined =>
      days == null ? undefined : new Date(now.getTime() - days * DAY_MS);

    const conversationCutoff = cutoffFor(conversationDays);
    const uploadCutoff = cutoffFor(uploadDays);
    const auditCutoff = cutoffFor(auditDays);
    const memoryCutoff = cutoffFor(normalizeDays(input.memoryDays, 'memoryDays'));
    const artifactCutoff = cutoffFor(normalizeDays(input.artifactDays, 'artifactDays'));
    const workflowCutoff = cutoffFor(normalizeDays(input.workflowDays, 'workflowDays'));
    const indiaRecordCutoff = cutoffFor(normalizeDays(input.indiaRecordDays, 'indiaRecordDays'));

    return runInTenant(tenantId, async () => {
      const Conversation = mongoose.models.Conversation as Model<IConversation>;
      const Message = mongoose.models.Message as Model<IMessage>;
      const File = mongoose.models.File as Model<IMongoFile>;
      const ChatProject = mongoose.models.ChatProject as Model<{
        _id: { toString(): string };
        workspaceId?: string;
      }>;

      const scopeFilter: FilterQuery<unknown> = { ...tenantMatch(tenantId) };
      const projectIds: string[] = [];
      const workspaceUserIds: string[] = [];
      if (scope === 'workspace') {
        const projects = await ChatProject.find({
          ...scopeFilter,
          workspaceId: targetId,
        })
          .select('_id user')
          .lean<Array<{ _id: { toString(): string }; user?: unknown }>>();
        projectIds.push(...projects.map((p) => p._id.toString()));
        for (const project of projects) {
          const owner = project.user != null ? String(project.user) : '';
          if (owner && !workspaceUserIds.includes(owner)) {
            workspaceUserIds.push(owner);
          }
        }
      }

      // Conversations: user scope matches the owner string; workspace scope
      // matches conversations filed in any project owned by the workspace.
      let conversationBase: FilterQuery<IConversation>;
      if (scope === 'user') {
        conversationBase = { ...scopeFilter, user: targetId };
      } else {
        conversationBase = { ...scopeFilter, chatProjectId: { $in: projectIds } };
      }

      let allScopedConvos: Array<{ conversationId: string }> = [];
      if (scope === 'workspace' && projectIds.length > 0) {
        allScopedConvos = await Conversation.find(conversationBase)
          .select('conversationId')
          .lean<Array<{ conversationId: string }>>();
      }

      let conversationsCount = 0;
      let messagesCount = 0;
      let purgedConversationIds: string[] = [];
      if (conversationCutoff) {
        const retentionFilter: FilterQuery<IConversation> = {
          ...conversationBase,
          updatedAt: { $lt: conversationCutoff },
        };
        if (dryRun) {
          conversationsCount = await Conversation.countDocuments(retentionFilter);
          const ids = await Conversation.distinct('conversationId', retentionFilter);
          purgedConversationIds = ids as string[];
          messagesCount = ids.length
            ? await Message.countDocuments({ conversationId: { $in: ids as string[] } })
            : 0;
        } else {
          const ids = (await Conversation.distinct('conversationId', retentionFilter)) as string[];
          purgedConversationIds = ids;
          if (ids.length > 0) {
            const messageResult = await Message.deleteMany({
              conversationId: { $in: ids },
            });
            messagesCount = messageResult.deletedCount ?? 0;
          }
          const result = await Conversation.deleteMany(retentionFilter);
          conversationsCount = result.deletedCount ?? 0;
        }
      }

      // Uploads: user scope matches the owner ObjectId; workspace scope matches
      // files attached to any conversation in the workspace's projects. The
      // existing file sweep removes storage before metadata once `expiredAt`
      // passes, so retention marks the record instead of orphaning its blob.
      let filesCount = 0;
      if (uploadCutoff) {
        let fileBase: FilterQuery<IMongoFile>;
        if (scope === 'user') {
          fileBase = isValidObjectIdString(targetId)
            ? { ...scopeFilter, user: targetId }
            : { ...scopeFilter, _id: { $in: [] } };
        } else {
          const workspaceConversationIds = allScopedConvos.map((c) => c.conversationId);
          fileBase =
            workspaceConversationIds.length > 0
              ? { ...scopeFilter, conversationId: { $in: workspaceConversationIds } }
              : { ...scopeFilter, _id: { $in: [] } };
        }
        const fileFilter: FilterQuery<IMongoFile> = {
          ...fileBase,
          updatedAt: { $lt: uploadCutoff },
          $and: [
            {
              $or: [
                { expiredAt: { $exists: false } },
                { expiredAt: null },
                { expiredAt: { $gt: now } },
              ],
            },
          ],
        };
        if (dryRun) {
          filesCount = await File.countDocuments(fileFilter);
        } else {
          const result = await File.updateMany(fileFilter, { $set: { expiredAt: now } });
          filesCount = result.modifiedCount ?? 0;
        }
      }

      const contentOwnerIds = scope === 'user' ? [targetId] : workspaceUserIds;
      const ownerFilter = (field: string): Record<string, unknown> =>
        contentOwnerIds.length > 0 ? { [field]: { $in: contentOwnerIds } } : { _id: { $in: [] } };

      // Memories (extended coverage): purge stale entries owned by the target user(s).
      let memoriesCount = 0;
      if (memoryCutoff) {
        const MemoryEntry = mongoose.models.MemoryEntry as
          | Model<Record<string, unknown>>
          | undefined;
        if (MemoryEntry) {
          const filter: FilterQuery<Record<string, unknown>> = {
            ...tenantMatch(tenantId),
            ...ownerFilter('userId'),
            updated_at: { $lt: memoryCutoff },
          };
          if (dryRun) {
            memoriesCount = await MemoryEntry.countDocuments(filter);
          } else {
            const result = await MemoryEntry.deleteMany(filter);
            memoriesCount = result.deletedCount ?? 0;
          }
        }
      }

      // Artifacts (extended coverage).
      let artifactsCount = 0;
      if (artifactCutoff) {
        const Artifact = mongoose.models.Artifact as Model<Record<string, unknown>> | undefined;
        if (Artifact) {
          const filter: FilterQuery<Record<string, unknown>> = {
            ...tenantMatch(tenantId),
            ...ownerFilter('user'),
            updatedAt: { $lt: artifactCutoff },
          };
          if (dryRun) {
            artifactsCount = await Artifact.countDocuments(filter);
          } else {
            const result = await Artifact.deleteMany(filter);
            artifactsCount = result.deletedCount ?? 0;
          }
        }
      }

      // Workflows (extended coverage): remove stale definitions; triggers/runs
      // cascade by workflowId so no orphaned scheduler rows remain.
      let workflowsCount = 0;
      if (workflowCutoff) {
        const Workflow = mongoose.models.Workflow as Model<Record<string, unknown>> | undefined;
        if (Workflow) {
          const filter: FilterQuery<Record<string, unknown>> = {
            ...tenantMatch(tenantId),
            ...ownerFilter('createdBy'),
            updatedAt: { $lt: workflowCutoff },
          };
          const stale = await Workflow.find(filter).select('_id').lean<Array<{ _id: unknown }>>();
          const staleIds = stale.map((row) => row._id);
          if (dryRun) {
            workflowsCount = staleIds.length;
          } else {
            if (staleIds.length > 0) {
              const Trigger = mongoose.models.WorkflowTrigger as
                | Model<Record<string, unknown>>
                | undefined;
              const Run = mongoose.models.WorkflowRun as Model<Record<string, unknown>> | undefined;
              await Trigger?.deleteMany({
                ...tenantMatch(tenantId),
                workflowId: { $in: staleIds },
              });
              await Run?.deleteMany({ ...tenantMatch(tenantId), workflowId: { $in: staleIds } });
            }
            const result = await Workflow.deleteMany({ _id: { $in: staleIds } });
            workflowsCount = result.deletedCount ?? 0;
          }
        }
      }

      // India records (extended coverage): generic per-kind documents.
      let indiaRecordsCount = 0;
      if (indiaRecordCutoff) {
        const IndiaRecord = mongoose.models.IndiaRecord as
          | Model<Record<string, unknown>>
          | undefined;
        if (IndiaRecord) {
          // IndiaRecord documents have no tenantId field (user ids are globally
          // unique), so scope by owner only instead of an impossible tenant match.
          const filter: FilterQuery<Record<string, unknown>> = {
            ...ownerFilter('user'),
            updatedAt: { $lt: indiaRecordCutoff },
          };
          if (dryRun) {
            indiaRecordsCount = await IndiaRecord.countDocuments(filter);
          } else {
            const result = await IndiaRecord.deleteMany(filter);
            indiaRecordsCount = result.deletedCount ?? 0;
          }
        }
        const DeepResearchRun = mongoose.models.DeepResearchRun as
          | Model<Record<string, unknown>>
          | undefined;
        if (DeepResearchRun) {
          const filter: FilterQuery<Record<string, unknown>> = {
            ...ownerFilter('user'),
            updatedAt: { $lt: indiaRecordCutoff },
          };
          if (dryRun) {
            indiaRecordsCount += await DeepResearchRun.countDocuments(filter);
          } else {
            const result = await DeepResearchRun.deleteMany(filter);
            indiaRecordsCount += result.deletedCount ?? 0;
          }
        }
      }

      // Search index cleanup: only on live runs, through the API-supplied hook.
      let meiliDocuments = 0;
      if (!dryRun && input.meiliDelete && purgedConversationIds.length > 0) {
        try {
          meiliDocuments = await input.meiliDelete(purgedConversationIds);
        } catch {
          meiliDocuments = 0;
        }
      }

      // Audit retention: the hash chain is per-tenant and only a contiguous
      // prefix can be removed without breaking verification. Purge the prefix
      // that every active policy allows to expire (the earliest cutoff), so a
      // short user policy can never delete entries another policy must retain.
      let auditEntries = 0;
      let auditCheckpoint: RetentionPurgeReport['auditCheckpoint'];
      let safeAuditCutoff: Date | undefined;
      if (auditCutoff) {
        const { RetentionPolicy: RetentionPolicyModel } = models();
        const policies = (await RetentionPolicyModel.find({
          ...tenantMatch(tenantId),
          enabled: true,
          auditDays: { $ne: null },
        }).lean()) as unknown as Array<{
          auditDays?: number | null;
          enabled?: boolean;
        }>;
        const cutoffs = [
          auditCutoff.getTime(),
          ...policies
            .filter((p) => typeof p.auditDays === 'number' && p.auditDays > 0)
            .map((p) => now.getTime() - (p.auditDays as number) * DAY_MS),
        ];
        safeAuditCutoff = new Date(Math.min(...cutoffs));
        const AuditLog = mongoose.models.AuditLog as Model<IAuditLog>;
        const chainKey = auditChainKey(tenantId);
        if (dryRun) {
          auditEntries = await AuditLog.countDocuments({
            chainKey,
            createdAt: { $lt: safeAuditCutoff },
          });
        } else {
          const result = await auditMethods().purgeAuditLogEntries(tenantId, {
            before: safeAuditCutoff,
            confirm: true,
          });
          auditEntries = result.deletedCount;
          auditCheckpoint = result.checkpoint;
        }
      }

      return {
        dryRun,
        scope,
        targetId,
        cutoffs: {
          ...(conversationCutoff ? { conversations: conversationCutoff.toISOString() } : {}),
          ...(uploadCutoff ? { uploads: uploadCutoff.toISOString() } : {}),
          ...(safeAuditCutoff ? { audit: safeAuditCutoff.toISOString() } : {}),
          ...(memoryCutoff ? { memories: memoryCutoff.toISOString() } : {}),
          ...(artifactCutoff ? { artifacts: artifactCutoff.toISOString() } : {}),
          ...(workflowCutoff ? { workflows: workflowCutoff.toISOString() } : {}),
          ...(indiaRecordCutoff ? { indiaRecords: indiaRecordCutoff.toISOString() } : {}),
        },
        counts: {
          conversations: conversationsCount,
          messages: messagesCount,
          files: filesCount,
          auditEntries,
          memories: memoriesCount,
          artifacts: artifactsCount,
          workflows: workflowsCount,
          indiaRecords: indiaRecordsCount,
          meiliDocuments,
        },
        ...(auditCheckpoint ? { auditCheckpoint } : {}),
      };
    });
  }

  return {
    listRetentionPolicies,
    getRetentionPolicy,
    createRetentionPolicy,
    updateRetentionPolicy,
    deleteRetentionPolicy,
    runRetentionPurge,
  };
}
