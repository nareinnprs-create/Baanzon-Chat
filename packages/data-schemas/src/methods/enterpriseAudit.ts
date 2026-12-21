import type { FilterQuery, Model } from 'mongoose';
import type {
  AdminAuditLogEntry,
  AuditLogPage,
  EnterpriseAuditFilters,
  EnterpriseAuditRetention,
  IAuditLog,
  RetentionPolicy,
} from '~/types';
import { ensureEnterpriseModels } from '~/models/enterprise';
import auditLogSchema from '~/schema/auditLog';
import { auditChainKey } from './auditLog';

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
const MAX_SEARCH_LENGTH = 200;

export interface EnterpriseAuditMethods {
  listEnterpriseAuditPage: (
    tenantId: string | undefined,
    filters: EnterpriseAuditFilters,
  ) => Promise<AuditLogPage>;
  streamEnterpriseAuditEntries: (
    tenantId: string | undefined,
    filters: Omit<EnterpriseAuditFilters, 'offset' | 'limit' | 'cursor'>,
    onEntry: (entry: AdminAuditLogEntry) => void | Promise<void>,
    options?: { isCancelled?: () => boolean; maxRows?: number },
  ) => Promise<{ count: number; truncated: boolean }>;
  getEnterpriseAuditRetention: (
    tenantId: string | undefined,
    defaultAuditDays?: number,
  ) => Promise<EnterpriseAuditRetention>;
}

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function regexFilter(value: string): { $regex: string; $options: string } {
  return { $regex: escapeRegex(value), $options: 'i' };
}

function oneOrIn<T>(values: T[]): T | { $in: T[] } {
  return values.length === 1 ? values[0] : { $in: values };
}

function normalizeContext(context?: IAuditLog['context']): AdminAuditLogEntry['context'] {
  if (!context) return undefined;
  const out: NonNullable<AdminAuditLogEntry['context']> = {};
  if (context.requestId) out.requestId = context.requestId;
  if (context.ip) out.ip = context.ip;
  if (context.userAgent) out.userAgent = context.userAgent;
  if (context.sessionId) out.sessionId = context.sessionId;
  return Object.keys(out).length > 0 ? out : undefined;
}

function toWire(doc: IAuditLog): AdminAuditLogEntry {
  const entry: AdminAuditLogEntry = {
    id: doc._id.toString(),
    schemaVersion: doc.schemaVersion,
    category: doc.category,
    action: doc.action,
    outcome: doc.outcome,
    severity: doc.severity,
    actor: {
      type: doc.actor.type,
      name: doc.actor.name,
      ...(doc.actor.id != null ? { id: doc.actor.id } : {}),
    },
    target: {
      type: doc.target.type,
      ...(doc.target.id != null ? { id: doc.target.id } : {}),
      ...(doc.target.name != null ? { name: doc.target.name } : {}),
    },
    integrity: { seq: doc.seq, hash: doc.hash, prevHash: doc.prevHash },
    timestamp: doc.createdAt.toISOString(),
  };
  if (doc.metadata != null) entry.metadata = doc.metadata;
  const context = normalizeContext(doc.context);
  if (context) entry.context = context;
  if (doc.tenantId != null) entry.tenantId = doc.tenantId;
  return entry;
}

function buildFilter(chainKey: string, filters: EnterpriseAuditFilters): FilterQuery<IAuditLog> {
  const query: FilterQuery<IAuditLog> = { chainKey };
  if (filters.category?.length) query.category = oneOrIn(filters.category) as never;
  if (filters.action?.length) query.action = oneOrIn(filters.action) as never;
  if (filters.outcome?.length) query.outcome = oneOrIn(filters.outcome) as never;
  if (filters.severity?.length) query.severity = oneOrIn(filters.severity) as never;
  if (filters.actorType) query['actor.type'] = filters.actorType as never;
  if (filters.actorId) {
    query['actor.id'] = filters.actorId;
  }
  if (filters.actorQuery) query['actor.name'] = regexFilter(filters.actorQuery);
  if (filters.targetType) query['target.type'] = filters.targetType;
  if (filters.targetId) query['target.id'] = filters.targetId;
  if (filters.targetQuery) query['target.name'] = regexFilter(filters.targetQuery);
  if (filters.capability) query['metadata.capability'] = regexFilter(filters.capability);
  if (filters.from || filters.to) {
    const createdAt: { $gte?: Date; $lte?: Date } = {};
    if (filters.from) createdAt.$gte = filters.from;
    if (filters.to) createdAt.$lte = filters.to;
    query.createdAt = createdAt;
  }
  if (filters.search) {
    const safe = regexFilter(filters.search.slice(0, MAX_SEARCH_LENGTH));
    query.$or = [
      { 'actor.name': safe },
      { 'target.name': safe },
      { action: safe },
      { 'metadata.capability': safe },
    ];
  }
  return query;
}

function clampLimit(limit?: number): number {
  if (!limit || Number.isNaN(limit) || limit < 1) return DEFAULT_LIMIT;
  return Math.min(Math.floor(limit), MAX_LIMIT);
}

export function createEnterpriseAuditMethods(
  mongoose: typeof import('mongoose'),
): EnterpriseAuditMethods {
  function auditModel(): Model<IAuditLog> {
    if (!mongoose.models.AuditLog) {
      mongoose.model<IAuditLog>('AuditLog', auditLogSchema);
    }
    return mongoose.models.AuditLog as Model<IAuditLog>;
  }

  async function listEnterpriseAuditPage(
    tenantId: string | undefined,
    filters: EnterpriseAuditFilters,
  ): Promise<AuditLogPage> {
    const AuditLog = auditModel();
    const chainKey = auditChainKey(tenantId);
    const limit = clampLimit(filters.limit);
    const base = buildFilter(chainKey, filters);
    const cursorSeq =
      typeof filters.cursor === 'number' && Number.isFinite(filters.cursor)
        ? filters.cursor
        : undefined;
    const paged: FilterQuery<IAuditLog> =
      cursorSeq !== undefined ? { ...base, seq: { $lt: cursorSeq } } : base;
    const offset =
      cursorSeq === undefined && filters.offset && filters.offset > 0
        ? Math.floor(filters.offset)
        : 0;

    let pageQuery = AuditLog.find(paged)
      .sort({ seq: -1 })
      .limit(limit + 1);
    if (offset > 0) pageQuery = pageQuery.skip(offset);

    const [rowsPlusOne, total] = await Promise.all([
      pageQuery.lean<IAuditLog[]>(),
      AuditLog.countDocuments(base),
    ]);
    const hasMore = rowsPlusOne.length > limit;
    const rows = hasMore ? rowsPlusOne.slice(0, limit) : rowsPlusOne;
    const nextCursor = hasMore && rows.length > 0 ? rows[rows.length - 1].seq : null;
    return { entries: rows.map(toWire), total, nextCursor };
  }

  async function streamEnterpriseAuditEntries(
    tenantId: string | undefined,
    filters: Omit<EnterpriseAuditFilters, 'offset' | 'limit' | 'cursor'>,
    onEntry: (entry: AdminAuditLogEntry) => void | Promise<void>,
    options?: { isCancelled?: () => boolean; maxRows?: number },
  ): Promise<{ count: number; truncated: boolean }> {
    const AuditLog = auditModel();
    const query = buildFilter(auditChainKey(tenantId), filters);
    const cursor = AuditLog.find(query)
      .sort({ seq: -1 })
      .lean<IAuditLog[]>()
      .cursor({ batchSize: 500 });
    const isCancelled = options?.isCancelled;
    const maxRows = options?.maxRows;
    let count = 0;
    let truncated = false;
    try {
      for await (const doc of cursor) {
        if (isCancelled?.()) {
          await cursor.close();
          break;
        }
        if (maxRows != null && count >= maxRows) {
          truncated = true;
          await cursor.close();
          break;
        }
        await onEntry(toWire(doc));
        count++;
      }
    } finally {
      await cursor.close().catch(() => undefined);
    }
    return { count, truncated };
  }

  async function getEnterpriseAuditRetention(
    tenantId: string | undefined,
    defaultAuditDays?: number,
  ): Promise<EnterpriseAuditRetention> {
    const AuditLog = auditModel();
    const { RetentionPolicy: RetentionPolicyModel } = ensureEnterpriseModels(mongoose);
    const chainKey = auditChainKey(tenantId);
    const policyFilter: FilterQuery<unknown> =
      typeof tenantId === 'string' && tenantId.trim().length > 0
        ? { tenantId }
        : { $or: [{ tenantId: { $exists: false } }, { tenantId: null }, { tenantId: '' }] };
    const [totalEntries, oldest, newest, policies] = await Promise.all([
      AuditLog.countDocuments({ chainKey }),
      AuditLog.findOne({ chainKey })
        .sort({ createdAt: 1 })
        .select('createdAt')
        .lean<{ createdAt: Date }>(),
      AuditLog.findOne({ chainKey })
        .sort({ createdAt: -1 })
        .select('createdAt')
        .lean<{ createdAt: Date }>(),
      RetentionPolicyModel.find(policyFilter).lean(),
    ]);
    return {
      chainKey,
      totalEntries,
      ...(oldest?.createdAt ? { oldestEntryAt: oldest.createdAt.toISOString() } : {}),
      ...(newest?.createdAt ? { newestEntryAt: newest.createdAt.toISOString() } : {}),
      ...(defaultAuditDays != null ? { defaultAuditDays } : {}),
      policies: (policies as unknown as RetentionPolicy[]).map((p) => ({
        id: p.id ?? (p as unknown as { _id: { toString(): string } })._id.toString(),
        scope: p.scope,
        targetId: p.targetId,
        auditDays: p.auditDays ?? null,
        enabled: p.enabled,
      })),
    };
  }

  return {
    listEnterpriseAuditPage,
    streamEnterpriseAuditEntries,
    getEnterpriseAuditRetention,
  };
}
