import { logger, MAX_AUDIT_EXPORT_ROWS } from '@librechat/data-schemas';
import type {
  AdminAuditLogEntry,
  AuditLogPage,
  EnterpriseAuditFilters,
  EnterpriseAuditRetention,
} from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import {
  CSV_BOM,
  createChunkWriter,
  escapeCsvCell,
  parseIsoDate,
  resolveCaller,
  trackAbort,
} from './shared';

const MAX_LIMIT = 500;
const DEFAULT_LIMIT = 100;
const OBJECT_ID_RE = /^[a-fA-F0-9]{24}$/;

export interface EnterpriseAuditHandlerDeps {
  listAuditLogPage: (
    tenantId: string | undefined,
    filters: EnterpriseAuditFilters,
  ) => Promise<AuditLogPage>;
  streamAuditLogEntries: (
    tenantId: string | undefined,
    filters: Omit<EnterpriseAuditFilters, 'offset' | 'limit' | 'cursor'>,
    onEntry: (entry: AdminAuditLogEntry) => void | Promise<void>,
    options?: { isCancelled?: () => boolean; maxRows?: number },
  ) => Promise<{ count: number; truncated: boolean }>;
  getRetentionMetadata: (
    tenantId: string | undefined,
    req?: ServerRequest,
  ) => Promise<EnterpriseAuditRetention>;
}

type ParsedFilters = Omit<EnterpriseAuditFilters, 'offset' | 'limit' | 'cursor'>;

interface AuditQuery {
  search?: unknown;
  category?: unknown;
  action?: unknown;
  outcome?: unknown;
  severity?: unknown;
  actorType?: unknown;
  actorId?: unknown;
  actorQuery?: unknown;
  actor?: unknown;
  targetType?: unknown;
  targetId?: unknown;
  targetQuery?: unknown;
  resourceType?: unknown;
  resource?: unknown;
  capability?: unknown;
  from?: unknown;
  to?: unknown;
  limit?: unknown;
  offset?: unknown;
  cursor?: unknown;
}

function toStringArray(value: unknown): string[] | undefined {
  if (value == null) return undefined;
  const raw = Array.isArray(value) ? value : [value];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    for (const part of item.split(',')) {
      const trimmed = part.trim();
      if (trimmed) out.push(trimmed);
    }
  }
  return out.length > 0 ? out : undefined;
}

function pickString(value: unknown, maxLen = 256): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function parsePositiveInt(
  value: unknown,
  label: string,
  min: number,
  max?: number,
): { ok: true; value?: number } | { ok: false; error: string } {
  if (value == null || value === '') return { ok: true };
  const n = typeof value === 'number' ? value : Number.parseInt(String(value), 10);
  if (!Number.isFinite(n)) return { ok: false, error: `${label} must be a number` };
  if (n < min) return { ok: false, error: `${label} must be >= ${min}` };
  if (max != null && n > max) return { ok: false, error: `${label} must be <= ${max}` };
  return { ok: true, value: Math.floor(n) };
}

function parseFilters(
  query: AuditQuery,
): { ok: true; value: ParsedFilters } | { ok: false; error: string } {
  const from = parseIsoDate(query.from, 'start');
  if (!from.ok) return { ok: false, error: `from: ${from.error}` };
  const to = parseIsoDate(query.to, 'end');
  if (!to.ok) return { ok: false, error: `to: ${to.error}` };
  if (from.value && to.value && from.value > to.value) {
    return { ok: false, error: '`from` must be earlier than `to`' };
  }
  const action = toStringArray(query.action);
  if (action && action.some((a) => a.length > 128)) {
    return { ok: false, error: 'action filter is too long' };
  }
  return {
    ok: true,
    value: {
      search: pickString(query.search, 200),
      category: toStringArray(query.category),
      action,
      outcome: toStringArray(query.outcome),
      severity: toStringArray(query.severity),
      actorType: pickString(query.actorType, 64),
      actorId: pickString(query.actorId, 128),
      actorQuery: pickString(query.actorQuery ?? query.actor, 128),
      targetType: pickString(query.targetType ?? query.resourceType, 128),
      targetId: pickString(query.targetId, 128),
      targetQuery: pickString(query.targetQuery ?? query.resource, 128),
      capability: pickString(query.capability, 256),
      from: from.value,
      to: to.value,
    },
  };
}

const CSV_COLUMNS: ReadonlyArray<{ label: string; value: (e: AdminAuditLogEntry) => string }> = [
  { label: 'Timestamp', value: (e) => e.timestamp },
  { label: 'Category', value: (e) => e.category },
  { label: 'Action', value: (e) => e.action },
  { label: 'Outcome', value: (e) => e.outcome },
  { label: 'Severity', value: (e) => e.severity },
  { label: 'Actor type', value: (e) => e.actor.type },
  { label: 'Actor', value: (e) => e.actor.name },
  { label: 'Actor ID', value: (e) => e.actor.id ?? '' },
  { label: 'Target type', value: (e) => e.target.type },
  { label: 'Target', value: (e) => e.target.name ?? '' },
  { label: 'Target ID', value: (e) => e.target.id ?? '' },
  { label: 'Capability', value: (e) => String(e.metadata?.capability ?? '') },
  { label: 'Details', value: (e) => (e.metadata ? JSON.stringify(e.metadata) : '') },
  { label: 'IP', value: (e) => e.context?.ip ?? '' },
  { label: 'Request ID', value: (e) => e.context?.requestId ?? '' },
  { label: 'Seq', value: (e) => String(e.integrity.seq) },
  { label: 'Hash', value: (e) => e.integrity.hash },
];

function formatCsvHeader(): string {
  return CSV_COLUMNS.map((c) => escapeCsvCell(c.label)).join(',');
}

function formatCsvRow(entry: AdminAuditLogEntry): string {
  return CSV_COLUMNS.map((c) => escapeCsvCell(c.value(entry))).join(',');
}

export function createEnterpriseAuditHandlers(deps: EnterpriseAuditHandlerDeps) {
  async function listAuditLog(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const query = (req.query ?? {}) as AuditQuery;
      const parsed = parseFilters(query);
      if (!parsed.ok) return res.status(400).json({ error: parsed.error });
      const limit = parsePositiveInt(query.limit, 'limit', 1, MAX_LIMIT);
      if (!limit.ok) return res.status(400).json({ error: limit.error });
      const offset = parsePositiveInt(query.offset, 'offset', 0);
      if (!offset.ok) return res.status(400).json({ error: offset.error });
      const cursor = parsePositiveInt(query.cursor, 'cursor', 1);
      if (!cursor.ok) return res.status(400).json({ error: cursor.error });
      const page = await deps.listAuditLogPage(caller.tenantId, {
        ...parsed.value,
        limit: limit.value ?? DEFAULT_LIMIT,
        offset: offset.value,
        cursor: cursor.value,
      });
      return res.status(200).json(page);
    } catch (err) {
      logger.error('[enterpriseAudit] list error:', err);
      return res.status(500).json({ error: 'Failed to fetch audit log' });
    }
  }

  async function exportAuditLogCsv(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const parsed = parseFilters((req.query ?? {}) as AuditQuery);
      if (!parsed.ok) return res.status(400).json({ error: parsed.error });
      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="audit-log-${stamp}.csv"`);
      res.setHeader('Cache-Control', 'no-store');
      const abort = trackAbort(req, res);
      const writeChunk = createChunkWriter(res);
      await writeChunk(CSV_BOM);
      await writeChunk(formatCsvHeader());
      await writeChunk('\r\n');
      const { truncated } = await deps.streamAuditLogEntries(
        caller.tenantId,
        parsed.value,
        async (entry) => {
          if (abort.isCancelled()) return;
          await writeChunk(formatCsvRow(entry));
          await writeChunk('\r\n');
        },
        { isCancelled: abort.isCancelled, maxRows: MAX_AUDIT_EXPORT_ROWS },
      );
      abort.cleanup();
      if (!abort.isCancelled()) {
        if (truncated) {
          logger.warn('[enterpriseAudit] CSV export truncated at row cap', {
            maxRows: MAX_AUDIT_EXPORT_ROWS,
          });
          await writeChunk(
            `# TRUNCATED: export capped at ${MAX_AUDIT_EXPORT_ROWS} rows — narrow the from/to range to export the complete set\r\n`,
          );
        }
        res.end();
      }
    } catch (err) {
      logger.error('[enterpriseAudit] CSV export error:', err);
      if (!res.headersSent) {
        return res.status(500).json({ error: 'Failed to export audit log' });
      }
      res.end();
    }
  }

  async function exportAuditLogJson(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const parsed = parseFilters((req.query ?? {}) as AuditQuery);
      if (!parsed.ok) return res.status(400).json({ error: parsed.error });
      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="audit-log-${stamp}.json"`);
      res.setHeader('Cache-Control', 'no-store');
      const abort = trackAbort(req, res);
      const writeChunk = createChunkWriter(res);
      await writeChunk(`{"exportedAt":${JSON.stringify(new Date().toISOString())},"entries":[`);
      let first = true;
      const { truncated } = await deps.streamAuditLogEntries(
        caller.tenantId,
        parsed.value,
        async (entry) => {
          if (abort.isCancelled()) return;
          await writeChunk(`${first ? '' : ','}${JSON.stringify(entry)}`);
          first = false;
        },
        { isCancelled: abort.isCancelled, maxRows: MAX_AUDIT_EXPORT_ROWS },
      );
      abort.cleanup();
      if (!abort.isCancelled()) {
        if (truncated) {
          logger.warn('[enterpriseAudit] JSON export truncated at row cap', {
            maxRows: MAX_AUDIT_EXPORT_ROWS,
          });
        }
        await writeChunk(`],"truncated":${truncated}}`);
        res.end();
      }
    } catch (err) {
      logger.error('[enterpriseAudit] JSON export error:', err);
      if (!res.headersSent) {
        return res.status(500).json({ error: 'Failed to export audit log' });
      }
      res.end();
    }
  }

  async function getAuditRetention(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const retention = await deps.getRetentionMetadata(caller.tenantId, req);
      return res.status(200).json({ retention });
    } catch (err) {
      logger.error('[enterpriseAudit] retention metadata error:', err);
      return res.status(500).json({ error: 'Failed to load audit retention metadata' });
    }
  }

  return {
    listAuditLog,
    exportAuditLogCsv,
    exportAuditLogJson,
    getAuditRetention,
  };
}

export function isValidObjectId(value: string): boolean {
  return OBJECT_ID_RE.test(value);
}
