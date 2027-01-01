import type {
  CreateRetentionPolicyInput,
  RetentionPolicy,
  RetentionPurgeReport,
  RetentionScope,
  RunRetentionPurgeInput,
  UpdateRetentionPolicyInput,
} from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { buildRequestAuditContext, isPlainObject, resolveCaller } from './shared';

export interface RetentionAuditEntry {
  action:
    | 'enterprise.retention_created'
    | 'enterprise.retention_updated'
    | 'enterprise.retention_deleted'
    | 'enterprise.retention_run';
  actorId: string;
  actorName: string;
  tenantId?: string;
  target: { type: string; id?: string; name?: string };
  metadata?: Record<string, string | number | boolean | null>;
  context?: Record<string, string | undefined>;
}

export interface RetentionHandlerDeps {
  listPolicies: (tenantId: string | undefined) => Promise<RetentionPolicy[]>;
  getPolicy: (tenantId: string | undefined, id: string) => Promise<RetentionPolicy | null>;
  createPolicy: (
    tenantId: string | undefined,
    input: CreateRetentionPolicyInput,
  ) => Promise<RetentionPolicy>;
  updatePolicy: (
    tenantId: string | undefined,
    id: string,
    patch: UpdateRetentionPolicyInput,
  ) => Promise<RetentionPolicy | null>;
  deletePolicy: (tenantId: string | undefined, id: string) => Promise<RetentionPolicy | null>;
  runPurge: (
    tenantId: string | undefined,
    input: RunRetentionPurgeInput,
  ) => Promise<RetentionPurgeReport>;
  defaults?: {
    conversationDays?: number;
    uploadDays?: number;
    auditDays?: number;
    memoryDays?: number;
    artifactDays?: number;
    workflowDays?: number;
    indiaRecordDays?: number;
  };
  getDefaults?: (req: ServerRequest) => RetentionHandlerDeps['defaults'];
  /** Best-effort search-index cleanup hook, forwarded to live purges. */
  meiliDelete?: (conversationIds: string[]) => Promise<number> | number;
  /** Optional durable per-policy schedule metadata (cadence/lastRun/nextRun). */
  scheduleStore?: RetentionScheduleStore;
  audit?: (entry: RetentionAuditEntry) => Promise<void> | void;
  logger?: { error: (...args: unknown[]) => void; warn: (...args: unknown[]) => void };
}

export interface RetentionScheduleMeta {
  cadenceDays?: number | null;
  lastRunAt?: string | null;
  nextRunAt?: string | null;
}

export interface RetentionScheduleStore {
  list?: (tenantId: string | undefined) => Promise<Record<string, RetentionScheduleMeta>>;
  get?: (tenantId: string | undefined, policyId: string) => Promise<RetentionScheduleMeta | null>;
  set: (
    tenantId: string | undefined,
    policyId: string,
    patch: RetentionScheduleMeta,
  ) => Promise<void> | void;
  delete?: (tenantId: string | undefined, policyId: string) => Promise<void> | void;
}

function parseCadenceDays(
  value: unknown,
): { ok: true; value: number | null | undefined } | { ok: false; error: string } {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null || value === '') return { ok: true, value: null };
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1 || n > 3650) {
    return { ok: false, error: 'cadenceDays must be an integer between 1 and 3650 days' };
  }
  return { ok: true, value: n };
}

function computeNextRun(
  cadenceDays: number | null | undefined,
  lastRunAt: string | null | undefined,
): string | null {
  if (!cadenceDays || cadenceDays <= 0) return null;
  const base = lastRunAt ? new Date(lastRunAt) : new Date();
  if (Number.isNaN(base.getTime())) return null;
  return new Date(base.getTime() + cadenceDays * 24 * 60 * 60 * 1000).toISOString();
}

function withSchedule<T extends { id: string }>(policy: T, meta: RetentionScheduleMeta | null): T {
  if (!meta) return policy;
  const enriched: T & RetentionScheduleMeta = { ...policy };
  if (meta.cadenceDays !== undefined) enriched.cadenceDays = meta.cadenceDays;
  if (meta.lastRunAt !== undefined) enriched.lastRunAt = meta.lastRunAt;
  if (meta.nextRunAt !== undefined) enriched.nextRunAt = meta.nextRunAt;
  else if (meta.cadenceDays) enriched.nextRunAt = computeNextRun(meta.cadenceDays, meta.lastRunAt);
  return enriched;
}

export interface RetentionPurgeJobDeps {
  runPurge: (
    tenantId: string | undefined,
    input: RunRetentionPurgeInput,
  ) => Promise<RetentionPurgeReport>;
}

export function createRetentionPurgeJob(deps: RetentionPurgeJobDeps) {
  return {
    dryRun(tenantId: string | undefined, input: Omit<RunRetentionPurgeInput, 'dryRun'>) {
      return deps.runPurge(tenantId, { ...input, dryRun: true });
    },
    run(tenantId: string | undefined, input: Omit<RunRetentionPurgeInput, 'dryRun'>) {
      return deps.runPurge(tenantId, { ...input, dryRun: false });
    },
  };
}

function parseDays(
  value: unknown,
  label: string,
): { ok: true; value: number | null | undefined } | { ok: false; error: string } {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null || value === '') return { ok: true, value: null };
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    return { ok: false, error: `${label} must be an integer number of days` };
  }
  if (n < 1 || n > 3650) {
    return { ok: false, error: `${label} must be between 1 and 3650 days` };
  }
  return { ok: true, value: n };
}

function parseScope(value: unknown): RetentionScope | undefined {
  return value === 'workspace' || value === 'user' ? value : undefined;
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000;
}

export function createRetentionHandlers(deps: RetentionHandlerDeps) {
  const logger = deps.logger ?? { error: () => undefined, warn: () => undefined };
  const job = createRetentionPurgeJob({ runPurge: deps.runPurge });

  async function emitAudit(
    req: ServerRequest,
    caller: { userId: string; name: string; tenantId?: string },
    entry: Omit<RetentionAuditEntry, 'actorId' | 'actorName' | 'tenantId' | 'context'>,
  ) {
    if (!deps.audit) return;
    try {
      await deps.audit({
        ...entry,
        actorId: caller.userId,
        actorName: caller.name,
        tenantId: caller.tenantId,
        context: buildRequestAuditContext(req),
      });
    } catch (err) {
      logger.warn('[enterprise] retention audit failed', err);
    }
  }

  async function listPolicies(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const policies = await deps.listPolicies(caller.tenantId);
      const schedules = deps.scheduleStore?.list
        ? await deps.scheduleStore.list(caller.tenantId)
        : null;
      const enriched = schedules
        ? policies.map((policy) => withSchedule(policy, schedules[policy.id] ?? null))
        : policies;
      const defaults = { ...(deps.defaults ?? {}), ...(deps.getDefaults?.(req) ?? {}) };
      return res.status(200).json({ policies: enriched, defaults });
    } catch (err) {
      logger.error('[enterprise] list retention policies error', err);
      return res.status(500).json({ error: 'Failed to list retention policies' });
    }
  }

  async function getPolicy(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const { id } = req.params as { id?: string };
      if (!id) return res.status(400).json({ error: 'Policy id is required' });
      const policy = await deps.getPolicy(caller.tenantId, id);
      if (!policy) return res.status(404).json({ error: 'Retention policy not found' });
      const meta = deps.scheduleStore?.get
        ? await deps.scheduleStore.get(caller.tenantId, id)
        : null;
      return res.status(200).json({ policy: withSchedule(policy, meta) });
    } catch (err) {
      logger.error('[enterprise] get retention policy error', err);
      return res.status(500).json({ error: 'Failed to load retention policy' });
    }
  }

  async function createPolicy(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const body = req.body;
      if (!isPlainObject(body)) return res.status(400).json({ error: 'Invalid request body' });
      const scope = parseScope(body.scope);
      if (!scope) return res.status(400).json({ error: 'scope must be "workspace" or "user"' });
      const targetId = typeof body.targetId === 'string' ? body.targetId.trim() : '';
      if (!targetId) return res.status(400).json({ error: 'targetId is required' });
      if (targetId.length > 128) return res.status(400).json({ error: 'targetId is too long' });
      const defaults = { ...(deps.defaults ?? {}), ...(deps.getDefaults?.(req) ?? {}) };
      const conversationDays = parseDays(
        body.conversationDays ?? defaults.conversationDays,
        'conversationDays',
      );
      if (!conversationDays.ok) return res.status(400).json({ error: conversationDays.error });
      const uploadDays = parseDays(body.uploadDays ?? defaults.uploadDays, 'uploadDays');
      if (!uploadDays.ok) return res.status(400).json({ error: uploadDays.error });
      const auditDays = parseDays(body.auditDays ?? defaults.auditDays, 'auditDays');
      if (!auditDays.ok) return res.status(400).json({ error: auditDays.error });
      const extendedDays = {} as {
        memoryDays?: number | null;
        artifactDays?: number | null;
        workflowDays?: number | null;
        indiaRecordDays?: number | null;
      };
      for (const key of [
        'memoryDays',
        'artifactDays',
        'workflowDays',
        'indiaRecordDays',
      ] as const) {
        const parsed = parseDays(body[key] ?? defaults[key], key);
        if (!parsed.ok) return res.status(400).json({ error: parsed.error });
        if (parsed.value !== undefined) extendedDays[key] = parsed.value;
      }
      if (body.enabled !== undefined && typeof body.enabled !== 'boolean') {
        return res.status(400).json({ error: 'enabled must be a boolean' });
      }
      const cadence = parseCadenceDays(body.cadenceDays);
      if (!cadence.ok) return res.status(400).json({ error: cadence.error });
      const input: CreateRetentionPolicyInput = {
        scope,
        targetId,
        conversationDays: conversationDays.value ?? null,
        uploadDays: uploadDays.value ?? null,
        auditDays: auditDays.value ?? null,
        ...extendedDays,
        enabled: body.enabled !== false,
        updatedBy: caller.userId,
      };
      const created = await deps.createPolicy(caller.tenantId, input);
      let policy = created;
      if (cadence.value !== undefined && deps.scheduleStore) {
        const meta: RetentionScheduleMeta = {
          cadenceDays: cadence.value,
          lastRunAt: null,
          nextRunAt: computeNextRun(cadence.value, null),
        };
        await deps.scheduleStore.set(caller.tenantId, created.id, meta);
        policy = withSchedule(created, meta);
      }
      await emitAudit(req, caller, {
        action: 'enterprise.retention_created',
        target: {
          type: 'retention_policy',
          id: policy.id,
          name: `${policy.scope}:${policy.targetId}`,
        },
        metadata: {
          scope: policy.scope,
          targetId: policy.targetId,
          conversationDays: policy.conversationDays,
          uploadDays: policy.uploadDays,
          auditDays: policy.auditDays,
          enabled: policy.enabled,
        },
      });
      return res.status(201).json({ policy });
    } catch (err) {
      if (isDuplicateKey(err)) {
        return res.status(409).json({ error: 'A retention policy already exists for this target' });
      }
      if (err instanceof Error && /must be|required/.test(err.message)) {
        return res.status(400).json({ error: err.message });
      }
      logger.error('[enterprise] create retention policy error', err);
      return res.status(500).json({ error: 'Failed to create retention policy' });
    }
  }

  async function updatePolicy(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const { id } = req.params as { id?: string };
      if (!id) return res.status(400).json({ error: 'Policy id is required' });
      const body = req.body;
      if (!isPlainObject(body)) return res.status(400).json({ error: 'Invalid request body' });
      const patch: UpdateRetentionPolicyInput = { updatedBy: caller.userId };
      const conversationDays = parseDays(body.conversationDays, 'conversationDays');
      if (!conversationDays.ok) return res.status(400).json({ error: conversationDays.error });
      if (conversationDays.value !== undefined) patch.conversationDays = conversationDays.value;
      const uploadDays = parseDays(body.uploadDays, 'uploadDays');
      if (!uploadDays.ok) return res.status(400).json({ error: uploadDays.error });
      if (uploadDays.value !== undefined) patch.uploadDays = uploadDays.value;
      const auditDays = parseDays(body.auditDays, 'auditDays');
      if (!auditDays.ok) return res.status(400).json({ error: auditDays.error });
      if (auditDays.value !== undefined) patch.auditDays = auditDays.value;
      for (const key of [
        'memoryDays',
        'artifactDays',
        'workflowDays',
        'indiaRecordDays',
      ] as const) {
        const parsed = parseDays(body[key], key);
        if (!parsed.ok) return res.status(400).json({ error: parsed.error });
        if (parsed.value !== undefined) patch[key] = parsed.value;
      }
      if (body.enabled !== undefined) {
        if (typeof body.enabled !== 'boolean') {
          return res.status(400).json({ error: 'enabled must be a boolean' });
        }
        patch.enabled = body.enabled;
      }
      const cadence = parseCadenceDays(body.cadenceDays);
      if (!cadence.ok) return res.status(400).json({ error: cadence.error });
      const updated = await deps.updatePolicy(caller.tenantId, id, patch);
      if (!updated) return res.status(404).json({ error: 'Retention policy not found' });
      let policy = updated;
      if (cadence.value !== undefined && deps.scheduleStore) {
        const existing = deps.scheduleStore.get
          ? await deps.scheduleStore.get(caller.tenantId, id)
          : null;
        const meta: RetentionScheduleMeta = {
          cadenceDays: cadence.value,
          lastRunAt: existing?.lastRunAt ?? null,
          nextRunAt: computeNextRun(cadence.value, existing?.lastRunAt ?? null),
        };
        await deps.scheduleStore.set(caller.tenantId, id, meta);
        policy = withSchedule(updated, meta);
      }
      await emitAudit(req, caller, {
        action: 'enterprise.retention_updated',
        target: {
          type: 'retention_policy',
          id: policy.id,
          name: `${policy.scope}:${policy.targetId}`,
        },
        metadata: {
          conversationDays: policy.conversationDays,
          uploadDays: policy.uploadDays,
          auditDays: policy.auditDays,
          enabled: policy.enabled,
        },
      });
      return res.status(200).json({ policy });
    } catch (err) {
      if (err instanceof Error && /must be|required/.test(err.message)) {
        return res.status(400).json({ error: err.message });
      }
      logger.error('[enterprise] update retention policy error', err);
      return res.status(500).json({ error: 'Failed to update retention policy' });
    }
  }

  async function deletePolicy(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const { id } = req.params as { id?: string };
      if (!id) return res.status(400).json({ error: 'Policy id is required' });
      const policy = await deps.deletePolicy(caller.tenantId, id);
      if (!policy) return res.status(404).json({ error: 'Retention policy not found' });
      if (deps.scheduleStore?.delete) {
        await deps.scheduleStore.delete(caller.tenantId, id);
      }
      await emitAudit(req, caller, {
        action: 'enterprise.retention_deleted',
        target: {
          type: 'retention_policy',
          id: policy.id,
          name: `${policy.scope}:${policy.targetId}`,
        },
      });
      return res.status(200).json({ policy });
    } catch (err) {
      logger.error('[enterprise] delete retention policy error', err);
      return res.status(500).json({ error: 'Failed to delete retention policy' });
    }
  }

  async function executeRun(req: ServerRequest, res: Response, policyId?: string) {
    const caller = resolveCaller(req);
    if (!caller) return res.status(401).json({ error: 'Authentication required' });
    const body = isPlainObject(req.body) ? req.body : {};
    const dryRun = body.dryRun === true;
    let scope: RetentionScope | undefined;
    let targetId: string | undefined;
    let conversationDays: number | null | undefined;
    let uploadDays: number | null | undefined;
    let auditDays: number | null | undefined;
    const extended: {
      memoryDays?: number | null;
      artifactDays?: number | null;
      workflowDays?: number | null;
      indiaRecordDays?: number | null;
    } = {};
    let policy: RetentionPolicy | null = null;
    if (policyId) {
      policy = await deps.getPolicy(caller.tenantId, policyId);
      if (!policy) return res.status(404).json({ error: 'Retention policy not found' });
      if (!policy.enabled) {
        return res.status(400).json({ error: 'Retention policy is disabled' });
      }
      scope = policy.scope;
      targetId = policy.targetId;
      conversationDays = policy.conversationDays;
      uploadDays = policy.uploadDays;
      auditDays = policy.auditDays;
      for (const key of [
        'memoryDays',
        'artifactDays',
        'workflowDays',
        'indiaRecordDays',
      ] as const) {
        if (policy[key] !== undefined) extended[key] = policy[key];
      }
    } else {
      scope = parseScope(body.scope);
      targetId = typeof body.targetId === 'string' ? body.targetId.trim() : undefined;
      if (!scope || !targetId) {
        return res.status(400).json({ error: 'Provide a policy id or scope and targetId' });
      }
      const parsedConversation = parseDays(body.conversationDays, 'conversationDays');
      if (!parsedConversation.ok) return res.status(400).json({ error: parsedConversation.error });
      const parsedUpload = parseDays(body.uploadDays, 'uploadDays');
      if (!parsedUpload.ok) return res.status(400).json({ error: parsedUpload.error });
      const parsedAudit = parseDays(body.auditDays, 'auditDays');
      if (!parsedAudit.ok) return res.status(400).json({ error: parsedAudit.error });
      conversationDays = parsedConversation.value;
      uploadDays = parsedUpload.value;
      auditDays = parsedAudit.value;
      for (const key of [
        'memoryDays',
        'artifactDays',
        'workflowDays',
        'indiaRecordDays',
      ] as const) {
        const parsed = parseDays(body[key], key);
        if (!parsed.ok) return res.status(400).json({ error: parsed.error });
        if (parsed.value !== undefined) extended[key] = parsed.value;
      }
    }
    if (!scope || !targetId) {
      return res.status(400).json({ error: 'Provide a policy id or scope and targetId' });
    }
    const input: Omit<RunRetentionPurgeInput, 'dryRun'> = {
      scope,
      targetId,
      conversationDays: conversationDays ?? null,
      uploadDays: uploadDays ?? null,
      auditDays: auditDays ?? null,
      ...extended,
      ...(deps.meiliDelete
        ? { meiliDelete: async (ids: string[]) => await deps.meiliDelete!(ids) }
        : {}),
    };
    const report = dryRun
      ? await job.dryRun(caller.tenantId, input)
      : await job.run(caller.tenantId, input);
    let schedule: RetentionScheduleMeta | null = null;
    if (!dryRun && policy && deps.scheduleStore) {
      const existing = deps.scheduleStore.get
        ? await deps.scheduleStore.get(caller.tenantId, policy.id)
        : null;
      const lastRunAt = new Date().toISOString();
      const cadenceDays = existing?.cadenceDays ?? null;
      schedule = {
        cadenceDays,
        lastRunAt,
        nextRunAt: computeNextRun(cadenceDays, lastRunAt),
      };
      await deps.scheduleStore.set(caller.tenantId, policy.id, schedule);
    }
    await emitAudit(req, caller, {
      action: 'enterprise.retention_run',
      target: {
        type: 'retention_policy',
        id: policy?.id ?? `${scope}:${targetId}`,
        name: `${scope}:${targetId}`,
      },
      metadata: {
        dryRun,
        conversations: report.counts.conversations,
        messages: report.counts.messages,
        files: report.counts.files,
        auditEntries: report.counts.auditEntries,
      },
    });
    return res.status(200).json({ report, ...(schedule ? { schedule } : {}) });
  }

  async function runPolicyById(req: ServerRequest, res: Response) {
    try {
      const { id } = req.params as { id?: string };
      if (!id) return res.status(400).json({ error: 'Policy id is required' });
      return await executeRun(req, res, id);
    } catch (err) {
      logger.error('[enterprise] run retention policy error', err);
      return res.status(500).json({ error: 'Retention run failed' });
    }
  }

  async function runAdHoc(req: ServerRequest, res: Response) {
    try {
      const body = isPlainObject(req.body) ? req.body : {};
      let policyId: string | undefined;
      if (typeof body.policyId === 'string') {
        policyId = body.policyId;
      } else if (typeof body.id === 'string') {
        policyId = body.id;
      }
      return await executeRun(req, res, policyId);
    } catch (err) {
      logger.error('[enterprise] run retention error', err);
      return res.status(500).json({ error: 'Retention run failed' });
    }
  }

  return {
    listPolicies,
    getPolicy,
    createPolicy,
    updatePolicy,
    deletePolicy,
    runPolicyById,
    runAdHoc,
  };
}
