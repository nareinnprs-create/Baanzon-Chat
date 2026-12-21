import type { FilterQuery, Model } from 'mongoose';
import type {
  ComplianceExport,
  ComplianceExportCollectedData,
  ComplianceExportDataOptions,
  ComplianceExportSection,
  CreateComplianceExportInput,
  IComplianceExport,
} from '~/types/enterprise';
import type { IUser, IConversation, IMessage, IMongoFile, IAuditLog } from '~/types';
import { COMPLIANCE_EXPORT_SECTIONS } from '~/types/enterprise';
import { ensureEnterpriseModels } from '~/models/enterprise';
import { isValidObjectIdString } from '~/utils/objectId';
import { tenantStorage } from '~/config/tenantContext';
import auditLogSchema from '~/schema/auditLog';
import { auditChainKey } from './auditLog';

const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;
const MAX_AUDIT_ROWS_DEFAULT = 10_000;

export interface ComplianceExportMethods {
  createComplianceExport: (
    tenantId: string | undefined,
    input: CreateComplianceExportInput,
  ) => Promise<ComplianceExport>;
  listComplianceExports: (tenantId?: string) => Promise<ComplianceExport[]>;
  getComplianceExport: (
    tenantId: string | undefined,
    id: string,
  ) => Promise<ComplianceExport | null>;
  getComplianceExportWithData: (
    tenantId: string | undefined,
    id: string,
  ) => Promise<(ComplianceExport & { data?: Buffer }) | null>;
  updateComplianceExport: (
    tenantId: string | undefined,
    id: string,
    patch: Partial<{
      status: ComplianceExport['status'];
      counts: Record<string, number>;
      error: string;
      filename: string;
      sizeBytes: number;
      data: Buffer;
      completedAt: Date;
      expiresAt: Date;
    }>,
  ) => Promise<ComplianceExport | null>;
  collectComplianceData: (
    tenantId: string | undefined,
    options: ComplianceExportDataOptions,
  ) => Promise<ComplianceExportCollectedData>;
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

function mapExport(doc: IComplianceExport & { _id?: { toString(): string } }): ComplianceExport {
  const include = Array.isArray(doc.include)
    ? doc.include.filter((s): s is ComplianceExportSection =>
        (COMPLIANCE_EXPORT_SECTIONS as readonly string[]).includes(s),
      )
    : [...COMPLIANCE_EXPORT_SECTIONS];
  return {
    id: doc._id?.toString() ?? '',
    ...(doc.tenantId ? { tenantId: doc.tenantId } : {}),
    ...(doc.requestedBy ? { requestedBy: doc.requestedBy } : {}),
    status: doc.status,
    scope: doc.scope,
    targetId: doc.targetId,
    include,
    ...(doc.counts ? { counts: doc.counts as Record<string, number> } : {}),
    ...(doc.error ? { error: doc.error } : {}),
    ...(doc.filename ? { filename: doc.filename } : {}),
    ...(typeof doc.sizeBytes === 'number' ? { sizeBytes: doc.sizeBytes } : {}),
    ...(doc.expiresAt ? { expiresAt: doc.expiresAt } : {}),
    ...(doc.completedAt ? { completedAt: doc.completedAt } : {}),
    ...(doc.createdAt ? { createdAt: doc.createdAt } : {}),
    ...(doc.updatedAt ? { updatedAt: doc.updatedAt } : {}),
  };
}

function sanitizeUser(user: IUser & { _id?: { toString(): string } }): Record<string, unknown> {
  return {
    id: user._id?.toString() ?? user.id,
    name: user.name,
    email: user.email,
    username: user.username,
    role: user.role,
    provider: user.provider,
    scimActive: user.scimActive,
    emailVerified: user.emailVerified,
    telemetryOptOut: user.telemetryOptOut,
    trainingConsent: user.trainingConsent,
    personalization: user.personalization,
    notificationPrefs: user.notificationPrefs,
    idOnTheSource: user.idOnTheSource,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function mapConversation(
  convo: IConversation & { _id?: { toString(): string } },
): Record<string, unknown> {
  return {
    id: convo._id?.toString(),
    conversationId: convo.conversationId,
    title: convo.title,
    user: convo.user,
    model: convo.model,
    endpoint: convo.endpoint,
    agent_id: convo.agent_id,
    isTemporary: convo.isTemporary,
    chatProjectId: convo.chatProjectId,
    createdAt: convo.createdAt,
    updatedAt: convo.updatedAt,
  };
}

function mapMessage(msg: IMessage & { _id?: { toString(): string } }): Record<string, unknown> {
  return {
    id: msg._id?.toString(),
    messageId: msg.messageId,
    conversationId: msg.conversationId,
    user: msg.user,
    sender: msg.sender,
    text: msg.text,
    model: msg.model,
    endpoint: msg.endpoint,
    createdAt: msg.createdAt,
    updatedAt: msg.updatedAt,
  };
}

function mapFileMetadata(
  file: IMongoFile & { _id?: { toString(): string } },
): Record<string, unknown> {
  return {
    id: file._id?.toString(),
    file_id: file.file_id,
    filename: file.filename,
    bytes: file.bytes,
    type: file.type,
    context: file.context,
    object: file.object,
    conversationId: file.conversationId,
    messageId: file.messageId,
    embedded: file.embedded,
    expiredAt: file.expiredAt,
    createdAt: file.createdAt,
    updatedAt: file.updatedAt,
  };
}

function mapAudit(doc: IAuditLog): Record<string, unknown> {
  return {
    id: doc._id.toString(),
    schemaVersion: doc.schemaVersion,
    category: doc.category,
    action: doc.action,
    outcome: doc.outcome,
    severity: doc.severity,
    actor: doc.actor,
    target: doc.target,
    metadata: doc.metadata,
    context: doc.context,
    timestamp: doc.createdAt.toISOString(),
    integrity: { seq: doc.seq, hash: doc.hash, prevHash: doc.prevHash },
  };
}

export function createComplianceExportMethods(
  mongoose: typeof import('mongoose'),
): ComplianceExportMethods {
  const models = () => ensureEnterpriseModels(mongoose);

  function auditModel(): Model<IAuditLog> {
    if (!mongoose.models.AuditLog) {
      mongoose.model<IAuditLog>('AuditLog', auditLogSchema);
    }
    return mongoose.models.AuditLog as Model<IAuditLog>;
  }

  async function createComplianceExport(
    tenantId: string | undefined,
    input: CreateComplianceExportInput,
  ): Promise<ComplianceExport> {
    const { ComplianceExport: Model } = models();
    if (input.scope !== 'user' && input.scope !== 'workspace') {
      throw new Error('scope must be "user" or "workspace"');
    }
    if (typeof input.targetId !== 'string' || input.targetId.trim().length === 0) {
      throw new Error('targetId is required');
    }
    const include = (input.include ?? [...COMPLIANCE_EXPORT_SECTIONS]).filter((section) =>
      (COMPLIANCE_EXPORT_SECTIONS as readonly string[]).includes(section),
    );
    if (include.length === 0) {
      throw new Error('At least one export section is required');
    }
    return runInTenant(tenantId, async () => {
      const doc = await Model.create({
        ...(tenantId ? { tenantId } : {}),
        ...(input.requestedBy ? { requestedBy: input.requestedBy } : {}),
        status: 'pending',
        scope: input.scope,
        targetId: input.targetId.trim(),
        include,
      });
      return mapExport(doc.toObject() as never);
    });
  }

  async function listComplianceExports(tenantId?: string): Promise<ComplianceExport[]> {
    const { ComplianceExport: Model } = models();
    return runInTenant(tenantId, async () => {
      const docs = await Model.find(tenantMatch(tenantId))
        .sort({ createdAt: -1, _id: -1 })
        .limit(200)
        .lean();
      return docs.map((doc) => mapExport(doc as never));
    });
  }

  async function getComplianceExport(
    tenantId: string | undefined,
    id: string,
  ): Promise<ComplianceExport | null> {
    if (!OBJECT_ID_RE.test(id)) return null;
    const { ComplianceExport: Model } = models();
    return runInTenant(tenantId, async () => {
      const doc = await Model.findOne({ _id: id, ...tenantMatch(tenantId) }).lean();
      return doc ? mapExport(doc as never) : null;
    });
  }

  async function getComplianceExportWithData(
    tenantId: string | undefined,
    id: string,
  ): Promise<(ComplianceExport & { data?: Buffer }) | null> {
    if (!OBJECT_ID_RE.test(id)) return null;
    const { ComplianceExport: Model } = models();
    return runInTenant(tenantId, async () => {
      const doc = await Model.findOne({ _id: id, ...tenantMatch(tenantId) })
        .select('+data')
        .lean();
      if (!doc) return null;
      const mapped = mapExport(doc as never);
      const data = (doc as { data?: Buffer }).data;
      return data ? { ...mapped, data } : mapped;
    });
  }

  async function updateComplianceExport(
    tenantId: string | undefined,
    id: string,
    patch: Partial<{
      status: ComplianceExport['status'];
      counts: Record<string, number>;
      error: string;
      filename: string;
      sizeBytes: number;
      data: Buffer;
      completedAt: Date;
      expiresAt: Date;
    }>,
  ): Promise<ComplianceExport | null> {
    if (!OBJECT_ID_RE.test(id)) return null;
    const { ComplianceExport: Model } = models();
    return runInTenant(tenantId, async () => {
      const doc = await Model.findOneAndUpdate(
        { _id: id, ...tenantMatch(tenantId) },
        { $set: patch },
        { new: true, runValidators: true },
      ).lean();
      return doc ? mapExport(doc as never) : null;
    });
  }

  async function collectComplianceData(
    tenantId: string | undefined,
    options: ComplianceExportDataOptions,
  ): Promise<ComplianceExportCollectedData> {
    const { RetentionPolicy, DomainVerification } = models();
    const include = new Set<ComplianceExportSection>(
      options.include ?? [...COMPLIANCE_EXPORT_SECTIONS],
    );
    const maxAuditRows = options.maxAuditRows ?? MAX_AUDIT_ROWS_DEFAULT;
    const scope = options.scope;
    const targetId = options.targetId.trim();

    return runInTenant(tenantId, async () => {
      const User = mongoose.models.User as Model<IUser> | undefined;
      const Conversation = mongoose.models.Conversation as Model<IConversation> | undefined;
      const Message = mongoose.models.Message as Model<IMessage> | undefined;
      const File = mongoose.models.File as Model<IMongoFile> | undefined;
      const ChatProject = mongoose.models.ChatProject as
        | Model<{ _id: { toString(): string }; workspaceId?: string }>
        | undefined;
      const Workspace = mongoose.models.Workspace as
        | Model<{
            _id: { toString(): string };
            organizationId: { toString(): string };
            name: string;
            slug: string;
            description?: string;
            visibility?: string;
            createdBy?: { toString(): string };
            createdAt?: Date;
            updatedAt?: Date;
          }>
        | undefined;
      const Organization = mongoose.models.Organization as
        | Model<{
            _id: { toString(): string };
            name: string;
            slug: string;
            status?: string;
            isPersonal?: boolean;
            settings?: Record<string, unknown>;
            createdAt?: Date;
            updatedAt?: Date;
          }>
        | undefined;
      const Membership = mongoose.models.Membership as
        | Model<{ userId: { toString(): string } }>
        | undefined;

      const users: Array<Record<string, unknown>> = [];
      const conversations: Array<Record<string, unknown>> = [];
      const messages: Array<Record<string, unknown>> = [];
      const files: Array<Record<string, unknown>> = [];
      const audit: Array<Record<string, unknown>> = [];
      let settings: Record<string, unknown> = {};

      let conversationIds: string[] = [];
      let conversationFilter: FilterQuery<IConversation> | undefined;

      if (scope === 'user') {
        if (User && OBJECT_ID_RE.test(targetId)) {
          const user = await User.findOne({
            _id: targetId,
            ...tenantMatch(tenantId),
          }).lean<IUser>();
          if (user) {
            users.push(sanitizeUser(user as never));
            settings = {
              user: sanitizeUser(user as never),
            };
          }
        }
        if (include.has('conversations')) {
          conversationFilter = { ...tenantMatch(tenantId), user: targetId };
        }
        if (include.has('files') && File) {
          const fileFilter: FilterQuery<IMongoFile> = isValidObjectIdString(targetId)
            ? { ...tenantMatch(tenantId), user: targetId }
            : { ...tenantMatch(tenantId), _id: { $in: [] } };
          const fileDocs = await File.find(fileFilter)
            .select('-text -filepath -storageKey -storageRegion')
            .sort({ createdAt: -1 })
            .limit(10_000)
            .lean<IMongoFile[]>();
          files.push(...fileDocs.map((f) => mapFileMetadata(f as never)));
        }
      } else {
        const workspace =
          Workspace && OBJECT_ID_RE.test(targetId)
            ? await Workspace.findOne({
                _id: targetId,
                ...tenantMatch(tenantId),
              }).lean()
            : null;
        const organization =
          workspace && Organization && OBJECT_ID_RE.test(workspace.organizationId.toString())
            ? await Organization.findOne({
                _id: workspace.organizationId,
                ...tenantMatch(tenantId),
              }).lean()
            : null;
        if (workspace && Membership && User && organization) {
          const memberships = await Membership.find({
            organizationId: organization._id,
            ...tenantMatch(tenantId),
          })
            .select('userId')
            .lean<Array<{ userId: { toString(): string } }>>();
          const userIds = memberships
            .map((m) => m.userId.toString())
            .filter((id) => OBJECT_ID_RE.test(id));
          if (userIds.length > 0) {
            const memberUsers = await User.find({
              _id: { $in: userIds },
              ...tenantMatch(tenantId),
            }).lean<IUser[]>();
            users.push(...memberUsers.map((u) => sanitizeUser(u as never)));
          }
        }
        let projectIds: string[] = [];
        if (ChatProject) {
          const projects = await ChatProject.find({
            ...tenantMatch(tenantId),
            workspaceId: targetId,
          })
            .select('_id')
            .lean<Array<{ _id: { toString(): string } }>>();
          projectIds = projects.map((p) => p._id.toString());
        }
        if (include.has('conversations')) {
          conversationFilter =
            projectIds.length > 0
              ? { ...tenantMatch(tenantId), chatProjectId: { $in: projectIds } }
              : { ...tenantMatch(tenantId), _id: { $in: [] } };
        }
        if (include.has('files') && File) {
          const allWorkspaceConvos =
            projectIds.length > 0 && Conversation
              ? await Conversation.find({
                  ...tenantMatch(tenantId),
                  chatProjectId: { $in: projectIds },
                })
                  .select('conversationId')
                  .lean<Array<{ conversationId: string }>>()
              : [];
          const workspaceConvoIds = allWorkspaceConvos.map((c) => c.conversationId);
          const fileFilter: FilterQuery<IMongoFile> =
            workspaceConvoIds.length > 0
              ? { ...tenantMatch(tenantId), conversationId: { $in: workspaceConvoIds } }
              : { ...tenantMatch(tenantId), _id: { $in: [] } };
          const fileDocs = await File.find(fileFilter)
            .select('-text -filepath -storageKey -storageRegion')
            .sort({ createdAt: -1 })
            .limit(10_000)
            .lean<IMongoFile[]>();
          files.push(...fileDocs.map((f) => mapFileMetadata(f as never)));
        }
        const retentionPolicies = await RetentionPolicy.find({
          ...tenantMatch(tenantId),
          scope: 'workspace',
          targetId,
        }).lean();
        const domainVerifications = await DomainVerification.find(tenantMatch(tenantId)).lean();
        settings = {
          workspace: workspace
            ? {
                id: workspace._id.toString(),
                organizationId: workspace.organizationId.toString(),
                name: workspace.name,
                slug: workspace.slug,
                description: workspace.description,
                visibility: workspace.visibility,
                createdBy: workspace.createdBy?.toString(),
                createdAt: workspace.createdAt,
                updatedAt: workspace.updatedAt,
              }
            : null,
          organization: organization
            ? {
                id: organization._id.toString(),
                name: organization.name,
                slug: organization.slug,
                status: organization.status,
                isPersonal: organization.isPersonal,
                settings: organization.settings,
                createdAt: organization.createdAt,
                updatedAt: organization.updatedAt,
              }
            : null,
          retentionPolicies,
          domainVerifications: domainVerifications.map((d) => ({
            domain: (d as { domain: string }).domain,
            status: (d as { status: string }).status,
            verifiedAt: (d as { verifiedAt?: Date }).verifiedAt,
          })),
        };
      }

      if (include.has('conversations') && Conversation && conversationFilter) {
        const convoDocs = await Conversation.find(conversationFilter)
          .sort({ updatedAt: -1, _id: -1 })
          .limit(10_000)
          .lean<IConversation[]>();
        conversations.push(...convoDocs.map((c) => mapConversation(c as never)));
        conversationIds = convoDocs.map((c) => c.conversationId).filter(Boolean);
        if (Message && conversationIds.length > 0) {
          const messageDocs = await Message.find({
            ...tenantMatch(tenantId),
            conversationId: { $in: conversationIds },
          })
            .sort({ createdAt: 1, _id: 1 })
            .limit(50_000)
            .lean<IMessage[]>();
          messages.push(...messageDocs.map((m) => mapMessage(m as never)));
        }
      }

      if (include.has('audit')) {
        const AuditLog = auditModel();
        const chainKey = auditChainKey(tenantId);
        const auditFilter: FilterQuery<IAuditLog> = {
          chainKey,
          $or:
            scope === 'user'
              ? [{ 'actor.id': targetId }, { 'target.id': targetId }]
              : [
                  { 'target.id': targetId },
                  { 'target.type': 'workspace', 'target.id': targetId },
                  { 'metadata.workspaceId': targetId },
                ],
        };
        const auditDocs = await AuditLog.find(auditFilter)
          .sort({ seq: -1 })
          .limit(maxAuditRows)
          .lean<IAuditLog[]>();
        audit.push(...auditDocs.map((doc) => mapAudit(doc)));
      }

      return {
        generatedAt: new Date().toISOString(),
        scope,
        targetId,
        users,
        conversations,
        messages,
        files,
        audit,
        settings,
      };
    });
  }

  return {
    createComplianceExport,
    listComplianceExports,
    getComplianceExport,
    getComplianceExportWithData,
    updateComplianceExport,
    collectComplianceData,
  };
}
