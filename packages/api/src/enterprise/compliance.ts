import JSZip from 'jszip';
import type {
  ComplianceExport,
  ComplianceExportCollectedData,
  ComplianceExportDataOptions,
  ComplianceExportSection,
  CreateComplianceExportInput,
} from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import {
  buildRequestAuditContext,
  formatCsv,
  isPlainObject,
  resolveCaller,
  stringifyCell,
} from './shared';

const SECTIONS: readonly ComplianceExportSection[] = [
  'conversations',
  'files',
  'audit',
  'settings',
];
const DEFAULT_TTL_HOURS = 72;
const DEFAULT_MAX_AUDIT_ROWS = 10_000;

export interface ComplianceAuditEntry {
  action: 'enterprise.compliance_export_created' | 'enterprise.compliance_export_downloaded';
  actorId: string;
  actorName: string;
  tenantId?: string;
  target: { type: string; id?: string; name?: string };
  metadata?: Record<string, string | number | boolean | null>;
  context?: Record<string, string | undefined>;
}

export interface ComplianceArchiveResult {
  buffer: Buffer;
  counts: Record<string, number>;
}

function rowsFrom(records: Array<Record<string, unknown>>, columns: string[]): string[][] {
  return records.map((record) => columns.map((column) => stringifyCell(record[column])));
}

function addSection(
  zip: JSZip,
  name: string,
  payload: unknown,
  columns: string[],
  rows: Array<Record<string, unknown>>,
) {
  zip.file(`${name}.json`, JSON.stringify(payload, null, 2));
  zip.file(`${name}.csv`, `\uFEFF${formatCsv(columns, rowsFrom(rows, columns))}`);
}

export async function buildComplianceArchive(
  data: ComplianceExportCollectedData,
  include: ComplianceExportSection[],
): Promise<ComplianceArchiveResult> {
  const zip = new JSZip();
  const included = new Set(include);
  const counts: Record<string, number> = {
    users: data.users.length,
    conversations: 0,
    messages: 0,
    files: 0,
    audit: 0,
    settings: 0,
  };

  if (included.has('conversations')) {
    counts.conversations = data.conversations.length;
    counts.messages = data.messages.length;
    addSection(
      zip,
      'conversations',
      { conversations: data.conversations, messages: data.messages },
      [
        'conversationId',
        'title',
        'user',
        'model',
        'endpoint',
        'isTemporary',
        'chatProjectId',
        'createdAt',
        'updatedAt',
      ],
      data.conversations,
    );
    zip.file(
      'messages.csv',
      `\uFEFF${formatCsv(
        ['messageId', 'conversationId', 'user', 'sender', 'text', 'model', 'createdAt'],
        rowsFrom(data.messages, [
          'messageId',
          'conversationId',
          'user',
          'sender',
          'text',
          'model',
          'createdAt',
        ]),
      )}`,
    );
  }

  if (included.has('files')) {
    counts.files = data.files.length;
    addSection(
      zip,
      'files',
      { files: data.files },
      [
        'file_id',
        'filename',
        'bytes',
        'type',
        'context',
        'conversationId',
        'messageId',
        'embedded',
        'createdAt',
        'updatedAt',
      ],
      data.files,
    );
  }

  if (included.has('audit')) {
    counts.audit = data.audit.length;
    const auditRows = data.audit.map((entry) => {
      const actor = (entry.actor ?? {}) as Record<string, unknown>;
      const target = (entry.target ?? {}) as Record<string, unknown>;
      const context = (entry.context ?? {}) as Record<string, unknown>;
      return {
        timestamp: entry.timestamp,
        category: entry.category,
        action: entry.action,
        outcome: entry.outcome,
        severity: entry.severity,
        actorType: actor.type,
        actor: actor.name,
        actorId: actor.id,
        targetType: target.type,
        target: target.name,
        targetId: target.id,
        details: entry.metadata ? JSON.stringify(entry.metadata) : '',
        ip: context.ip,
        requestId: context.requestId,
      };
    });
    addSection(
      zip,
      'audit',
      { audit: data.audit },
      [
        'timestamp',
        'category',
        'action',
        'outcome',
        'severity',
        'actorType',
        'actor',
        'actorId',
        'targetType',
        'target',
        'targetId',
        'details',
        'ip',
        'requestId',
      ],
      auditRows,
    );
  }

  if (included.has('settings')) {
    const settingRows = Object.entries(data.settings).map(([key, value]) => ({
      key,
      value,
    }));
    counts.settings = settingRows.length;
    addSection(zip, 'settings', { settings: data.settings }, ['key', 'value'], settingRows);
  }

  zip.file(
    'manifest.json',
    JSON.stringify(
      {
        generatedAt: data.generatedAt,
        scope: data.scope,
        targetId: data.targetId,
        include,
        counts,
      },
      null,
      2,
    ),
  );

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  return { buffer: Buffer.from(buffer), counts };
}

export interface ComplianceHandlerDeps {
  createExport: (
    tenantId: string | undefined,
    input: CreateComplianceExportInput,
  ) => Promise<ComplianceExport>;
  listExports: (tenantId: string | undefined) => Promise<ComplianceExport[]>;
  getExport: (tenantId: string | undefined, id: string) => Promise<ComplianceExport | null>;
  getExportWithData: (
    tenantId: string | undefined,
    id: string,
  ) => Promise<(ComplianceExport & { data?: Buffer }) | null>;
  updateExport: (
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
  collectData: (
    tenantId: string | undefined,
    options: ComplianceExportDataOptions,
  ) => Promise<ComplianceExportCollectedData>;
  schedule?: (task: () => Promise<void>) => void;
  /** Durable resume hook: returns exports left pending/processing (e.g. after a restart). */
  listPendingExports?: () => Promise<ComplianceExport[]>;
  downloadTtlHours?: number;
  maxAuditRows?: number;
  getDownloadTtlHours?: (req: ServerRequest) => number | undefined;
  getMaxAuditRows?: (req: ServerRequest) => number | undefined;
  audit?: (entry: ComplianceAuditEntry) => Promise<void> | void;
  logger?: { error: (...args: unknown[]) => void; warn: (...args: unknown[]) => void };
}

function defaultSchedule(task: () => Promise<void>) {
  setImmediate(() => {
    void task();
  });
}

function parseSections(
  value: unknown,
): { ok: true; include: ComplianceExportSection[] } | { ok: false; error: string } {
  if (value === undefined) return { ok: true, include: [...SECTIONS] };
  if (!Array.isArray(value) || value.length === 0) {
    return { ok: false, error: 'include must be a non-empty array' };
  }
  const out: ComplianceExportSection[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !(SECTIONS as readonly string[]).includes(item)) {
      return { ok: false, error: `Unsupported export section: ${String(item)}` };
    }
    if (!out.includes(item as ComplianceExportSection)) {
      out.push(item as ComplianceExportSection);
    }
  }
  return { ok: true, include: out };
}

export function createComplianceExportProcessor(deps: ComplianceHandlerDeps) {
  const logger = deps.logger ?? { error: () => undefined, warn: () => undefined };
  const ttlHours = deps.downloadTtlHours ?? DEFAULT_TTL_HOURS;

  return async function processComplianceExport(
    tenantId: string | undefined,
    id: string,
    overrides?: { ttlHours?: number; maxAuditRows?: number },
  ): Promise<void> {
    try {
      const record = await deps.getExport(tenantId, id);
      if (!record) return;
      if (record.status === 'completed' || record.status === 'failed') return;
      await deps.updateExport(tenantId, id, { status: 'processing', error: undefined });
      const data = await deps.collectData(tenantId, {
        tenantId,
        scope: record.scope,
        targetId: record.targetId,
        include: record.include,
        maxAuditRows: overrides?.maxAuditRows ?? deps.maxAuditRows ?? DEFAULT_MAX_AUDIT_ROWS,
      });
      const archive = await buildComplianceArchive(data, record.include);
      const completedAt = new Date();
      const effectiveTtlHours = overrides?.ttlHours ?? ttlHours;
      const expiresAt = new Date(completedAt.getTime() + effectiveTtlHours * 60 * 60 * 1000);
      const filename = `compliance-export-${record.id}.zip`;
      await deps.updateExport(tenantId, id, {
        status: 'completed',
        counts: archive.counts,
        filename,
        sizeBytes: archive.buffer.length,
        data: archive.buffer,
        completedAt,
        expiresAt,
        error: undefined,
      });
    } catch (error) {
      logger.error('[enterprise] compliance export processing failed', error);
      const message =
        error instanceof Error ? error.message.slice(0, 1000) : 'Compliance export failed';
      try {
        await deps.updateExport(tenantId, id, { status: 'failed', error: message });
      } catch (updateError) {
        logger.error('[enterprise] compliance export failure update failed', updateError);
      }
    }
  };
}

export function createComplianceHandlers(deps: ComplianceHandlerDeps) {
  const logger = deps.logger ?? { error: () => undefined, warn: () => undefined };
  const baseSchedule = deps.schedule ?? defaultSchedule;
  const processExport = createComplianceExportProcessor(deps);
  /** Serialize export processing so a burst cannot exhaust memory/CPU. */
  let queueTail: Promise<void> = Promise.resolve();
  const schedule = (task: () => Promise<void>) => {
    queueTail = queueTail.then(task, task).catch((err) => {
      logger.error('[enterprise] compliance export queue task failed', err);
    });
    baseSchedule(() => queueTail);
  };

  async function emitAudit(
    req: ServerRequest,
    caller: { userId: string; name: string; tenantId?: string },
    entry: Omit<ComplianceAuditEntry, 'actorId' | 'actorName' | 'tenantId' | 'context'>,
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
      logger.warn('[enterprise] compliance audit failed', err);
    }
  }

  async function createComplianceExport(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const body = req.body;
      if (!isPlainObject(body)) return res.status(400).json({ error: 'Invalid request body' });
      const scope = body.scope;
      if (scope !== 'user' && scope !== 'workspace') {
        return res.status(400).json({ error: 'scope must be "user" or "workspace"' });
      }
      const targetId = typeof body.targetId === 'string' ? body.targetId.trim() : '';
      if (!targetId) return res.status(400).json({ error: 'targetId is required' });
      if (targetId.length > 128) return res.status(400).json({ error: 'targetId is too long' });
      const sections = parseSections(body.include);
      if (!sections.ok) return res.status(400).json({ error: sections.error });
      const created = await deps.createExport(caller.tenantId, {
        tenantId: caller.tenantId,
        requestedBy: caller.userId,
        scope,
        targetId,
        include: sections.include,
      });
      await emitAudit(req, caller, {
        action: 'enterprise.compliance_export_created',
        target: { type: 'compliance_export', id: created.id, name: `${scope}:${targetId}` },
        metadata: { scope, targetId, include: sections.include.join(',') },
      });
      const ttlHoursOverride = deps.getDownloadTtlHours?.(req);
      const maxAuditRowsOverride = deps.getMaxAuditRows?.(req);
      schedule(() =>
        processExport(caller.tenantId, created.id, {
          ttlHours: ttlHoursOverride,
          maxAuditRows: maxAuditRowsOverride,
        }),
      );
      return res.status(202).json({ export: created });
    } catch (err) {
      if (err instanceof Error && /required|must be|At least one/.test(err.message)) {
        return res.status(400).json({ error: err.message });
      }
      logger.error('[enterprise] create compliance export error', err);
      return res.status(500).json({ error: 'Failed to create compliance export' });
    }
  }

  async function listComplianceExports(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const exports = await deps.listExports(caller.tenantId);
      return res.status(200).json({ exports });
    } catch (err) {
      logger.error('[enterprise] list compliance exports error', err);
      return res.status(500).json({ error: 'Failed to list compliance exports' });
    }
  }

  async function getComplianceExport(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const { id } = req.params as { id?: string };
      if (!id) return res.status(400).json({ error: 'Export id is required' });
      const record = await deps.getExport(caller.tenantId, id);
      if (!record) return res.status(404).json({ error: 'Compliance export not found' });
      return res.status(200).json({ export: record });
    } catch (err) {
      logger.error('[enterprise] get compliance export error', err);
      return res.status(500).json({ error: 'Failed to load compliance export' });
    }
  }

  async function downloadComplianceExport(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const { id } = req.params as { id?: string };
      if (!id) return res.status(400).json({ error: 'Export id is required' });
      const record = await deps.getExportWithData(caller.tenantId, id);
      if (!record) return res.status(404).json({ error: 'Compliance export not found' });
      if (record.status !== 'completed') {
        return res.status(409).json({
          error: 'Compliance export is not ready',
          status: record.status,
        });
      }
      if (record.expiresAt && record.expiresAt.getTime() <= Date.now()) {
        return res.status(410).json({ error: 'Compliance export has expired' });
      }
      if (!record.data) {
        return res.status(404).json({ error: 'Compliance export archive is missing' });
      }
      const filename = record.filename ?? `compliance-export-${record.id}.zip`;
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', String(record.data.length));
      res.setHeader('Cache-Control', 'no-store');
      await emitAudit(req, caller, {
        action: 'enterprise.compliance_export_downloaded',
        target: { type: 'compliance_export', id: record.id, name: filename },
        metadata: { sizeBytes: record.data.length },
      });
      return res.status(200).send(record.data);
    } catch (err) {
      logger.error('[enterprise] download compliance export error', err);
      if (!res.headersSent) {
        return res.status(500).json({ error: 'Failed to download compliance export' });
      }
      res.end();
    }
  }

  async function resumePendingExports(): Promise<{ resumed: number }> {
    if (!deps.listPendingExports) return { resumed: 0 };
    let resumed = 0;
    try {
      const pending = await deps.listPendingExports();
      for (const record of pending || []) {
        if (!record?.id) continue;
        if (record.status !== 'pending' && record.status !== 'processing') continue;
        schedule(() => processExport(record.tenantId, record.id));
        resumed += 1;
      }
    } catch (err) {
      logger.error('[enterprise] resume pending compliance exports failed', err);
    }
    return { resumed };
  }

  return {
    createComplianceExport,
    listComplianceExports,
    getComplianceExport,
    downloadComplianceExport,
    processExport,
    resumePendingExports,
  };
}
