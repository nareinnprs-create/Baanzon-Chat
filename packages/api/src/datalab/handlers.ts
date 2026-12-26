import { randomBytes } from 'node:crypto';
import { logger } from '@librechat/data-schemas';
import type { Response } from 'express';
import type {
  DataLabDashboardRecord,
  DataLabShareMode,
  DataLabShareSnapshot,
  DataLabStore,
  DataLabTable,
} from './store';
import type { DataLabPythonRunner } from './python';
import type { ServerRequest } from '~/types/http';
import {
  DATA_LAB_CHART_KINDS,
  DATA_LAB_MAX_CODE_LENGTH,
  DATA_LAB_MAX_COLUMNS,
  DATA_LAB_MAX_DASHBOARDS,
  DATA_LAB_MAX_DERIVED,
  DATA_LAB_MAX_FILTERS,
  DATA_LAB_MAX_NAME,
  DATA_LAB_MAX_ROWS,
  DATA_LAB_SHARE_MODES,
  DATA_LAB_SHARE_TOKEN_PATTERN,
} from './constants';

export interface DataLabHandlersDeps {
  store: DataLabStore;
  /** Undefined when the deployment has no Code API sandbox configured. */
  runPython?: DataLabPythonRunner;
}

export interface DataLabHandlers {
  listDashboards: (req: ServerRequest, res: Response) => Promise<Response>;
  createDashboard: (req: ServerRequest, res: Response) => Promise<Response>;
  getDashboard: (req: ServerRequest, res: Response) => Promise<Response>;
  deleteDashboard: (req: ServerRequest, res: Response) => Promise<Response>;
  shareDashboard: (req: ServerRequest, res: Response) => Promise<Response>;
  unshareDashboard: (req: ServerRequest, res: Response) => Promise<Response>;
  getSharedDashboard: (req: ServerRequest, res: Response) => Promise<Response>;
  runPython: (req: ServerRequest, res: Response) => Promise<Response>;
}

type ParseResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

function param(req: ServerRequest, key: string): string {
  const params = req.params as Record<string, string | undefined> | undefined;
  return String(params?.[key] ?? '');
}

function userIdOf(req: ServerRequest): string {
  return req.user?.id ?? '';
}

function summary(doc: DataLabDashboardRecord) {
  const shared = typeof doc.shareToken === 'string' && doc.shareToken.length > 0;
  let shareMode: 'live' | 'snapshot' | null = null;
  if (shared) {
    shareMode = doc.shareMode === 'snapshot' ? 'snapshot' : 'live';
  }
  return {
    id: String(doc._id),
    name: doc.name,
    createdAt: doc.createdAt,
    rowCount: doc.table?.rows?.length ?? 0,
    columnCount: doc.table?.columns?.length ?? 0,
    shared,
    shareMode,
  };
}

function fullView(doc: DataLabDashboardRecord) {
  return {
    id: String(doc._id),
    name: doc.name,
    table: doc.table,
    filters: doc.filters ?? [],
    derived: doc.derived ?? [],
    chartKind: doc.chartKind ?? 'line',
  };
}

function snapshotOf(doc: DataLabDashboardRecord): DataLabShareSnapshot {
  return {
    name: doc.name,
    table: doc.table,
    filters: doc.filters ?? [],
    derived: doc.derived ?? [],
    chartKind: doc.chartKind ?? 'line',
  };
}

function parseShareMode(value: unknown): DataLabShareMode | null {
  if (value === undefined || value === null || value === '') {
    return 'live';
  }
  if (typeof value === 'string' && DATA_LAB_SHARE_MODES.includes(value as DataLabShareMode)) {
    return value as DataLabShareMode;
  }
  return null;
}

function parseTable(table: unknown): ParseResult<DataLabTable> {
  if (table == null || typeof table !== 'object') {
    return { ok: false, status: 400, error: 'table with columns and rows is required' };
  }
  const candidate = table as { columns?: unknown; rows?: unknown };
  if (!Array.isArray(candidate.columns) || candidate.columns.length === 0) {
    return { ok: false, status: 400, error: 'table with columns and rows is required' };
  }
  if (!Array.isArray(candidate.rows)) {
    return { ok: false, status: 400, error: 'table with columns and rows is required' };
  }
  if (candidate.columns.length > DATA_LAB_MAX_COLUMNS) {
    return {
      ok: false,
      status: 413,
      error: `table exceeds ${DATA_LAB_MAX_COLUMNS} columns`,
    };
  }
  if (candidate.rows.length > DATA_LAB_MAX_ROWS) {
    return { ok: false, status: 413, error: `table exceeds ${DATA_LAB_MAX_ROWS} rows` };
  }
  return { ok: true, value: { columns: candidate.columns, rows: candidate.rows } };
}

function parseList(value: unknown, max: number, label: string): ParseResult<unknown[]> {
  if (value === undefined || value === null) {
    return { ok: true, value: [] };
  }
  if (!Array.isArray(value)) {
    return { ok: false, status: 400, error: `${label} must be an array` };
  }
  if (value.length > max) {
    return { ok: false, status: 400, error: `at most ${max} ${label} are allowed` };
  }
  return { ok: true, value };
}

/**
 * Saved Data Lab views: owner-scoped dashboard CRUD, read-only share links
 * (a random token readable without auth), hard table/list limits, and the
 * optional Python bridge into the deployment's Code API sandbox.
 */
export function createDataLabHandlers(deps: DataLabHandlersDeps): DataLabHandlers {
  const { store, runPython } = deps;

  async function listDashboards(req: ServerRequest, res: Response): Promise<Response> {
    const userId = userIdOf(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
      const rows = await store.listByUser(userId, DATA_LAB_MAX_DASHBOARDS);
      return res.json({ dashboards: rows.map(summary) });
    } catch (error) {
      logger.error('[DataLab] Failed to list dashboards:', error);
      return res.status(500).json({ error: 'Failed to list dashboards' });
    }
  }

  async function createDashboard(req: ServerRequest, res: Response): Promise<Response> {
    const userId = userIdOf(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const { name, table, filters, derived, chartKind } = req.body ?? {};
    if (typeof name !== 'string' || name.trim() === '' || name.trim().length > DATA_LAB_MAX_NAME) {
      return res.status(400).json({ error: `name must be 1-${DATA_LAB_MAX_NAME} characters` });
    }
    const parsedTable = parseTable(table);
    if (!parsedTable.ok) {
      return res.status(parsedTable.status).json({ error: parsedTable.error });
    }
    const parsedFilters = parseList(filters, DATA_LAB_MAX_FILTERS, 'filters');
    if (!parsedFilters.ok) {
      return res.status(parsedFilters.status).json({ error: parsedFilters.error });
    }
    const parsedDerived = parseList(derived, DATA_LAB_MAX_DERIVED, 'derived series');
    if (!parsedDerived.ok) {
      return res.status(parsedDerived.status).json({ error: parsedDerived.error });
    }
    try {
      const count = await store.countByUser(userId);
      if (count >= DATA_LAB_MAX_DASHBOARDS) {
        return res.status(409).json({ error: `At most ${DATA_LAB_MAX_DASHBOARDS} saved views` });
      }
      const doc = {
        userId,
        name: name.trim(),
        table: parsedTable.value,
        filters: parsedFilters.value,
        derived: parsedDerived.value,
        chartKind: DATA_LAB_CHART_KINDS.includes(chartKind) ? chartKind : 'line',
        createdAt: new Date(),
        shareToken: null,
        sharedAt: null,
      };
      const inserted = await store.insert(doc);
      return res.status(201).json({ dashboard: summary({ ...doc, _id: inserted._id }) });
    } catch (error) {
      logger.error('[DataLab] Failed to save dashboard:', error);
      return res.status(500).json({ error: 'Failed to save dashboard' });
    }
  }

  async function getDashboard(req: ServerRequest, res: Response): Promise<Response> {
    const userId = userIdOf(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
      const doc = await store.findByIdForUser(userId, param(req, 'id'));
      if (!doc) {
        return res.status(404).json({ error: 'Dashboard not found' });
      }
      return res.json(fullView(doc));
    } catch {
      return res.status(404).json({ error: 'Dashboard not found' });
    }
  }

  async function deleteDashboard(req: ServerRequest, res: Response): Promise<Response> {
    const userId = userIdOf(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
      const deleted = await store.deleteByIdForUser(userId, param(req, 'id'));
      return res.json({ deleted });
    } catch {
      return res.json({ deleted: false });
    }
  }

  async function shareDashboard(req: ServerRequest, res: Response): Promise<Response> {
    const userId = userIdOf(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const rawMode =
      (req.body as { mode?: unknown } | undefined)?.mode ??
      (req.query as { mode?: unknown } | undefined)?.mode;
    const mode = parseShareMode(rawMode);
    if (!mode) {
      return res.status(400).json({
        error: `mode must be one of ${DATA_LAB_SHARE_MODES.join(', ')}`,
      });
    }
    try {
      const id = param(req, 'id');
      const doc = await store.findByIdForUser(userId, id);
      if (!doc) {
        return res.status(404).json({ error: 'Dashboard not found' });
      }
      const token = randomBytes(18).toString('base64url');
      const snapshot = mode === 'snapshot' ? snapshotOf(doc) : null;
      const updated = await store.setShareToken(userId, id, token, new Date(), mode, snapshot);
      if (!updated) {
        return res.status(404).json({ error: 'Dashboard not found' });
      }
      return res.json({ shared: true, token, mode, path: `/api/datalab/shared/${token}` });
    } catch (error) {
      logger.error('[DataLab] Failed to share dashboard:', error);
      return res.status(500).json({ error: 'Failed to share dashboard' });
    }
  }

  async function unshareDashboard(req: ServerRequest, res: Response): Promise<Response> {
    const userId = userIdOf(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
      const id = param(req, 'id');
      const doc = await store.findByIdForUser(userId, id);
      if (!doc) {
        return res.status(404).json({ error: 'Dashboard not found' });
      }
      await store.clearShareToken(userId, id);
      return res.json({ shared: false });
    } catch (error) {
      logger.error('[DataLab] Failed to unshare dashboard:', error);
      return res.status(500).json({ error: 'Failed to unshare dashboard' });
    }
  }

  async function getSharedDashboard(req: ServerRequest, res: Response): Promise<Response> {
    const token = param(req, 'token');
    if (!DATA_LAB_SHARE_TOKEN_PATTERN.test(token)) {
      return res.status(404).json({ error: 'Shared view not found' });
    }
    try {
      const doc = await store.findByShareToken(token);
      if (!doc) {
        return res.status(404).json({ error: 'Shared view not found' });
      }
      const sharedAt = doc.sharedAt ?? null;
      // Legacy shares (no shareMode) keep reading the current dashboard.
      if (doc.shareMode === 'snapshot' && doc.shareSnapshot) {
        const snapshot = doc.shareSnapshot;
        return res.json({
          id: String(doc._id),
          name: snapshot.name,
          table: snapshot.table,
          filters: snapshot.filters ?? [],
          derived: snapshot.derived ?? [],
          chartKind: snapshot.chartKind ?? 'line',
          sharedAt,
          mode: 'snapshot',
        });
      }
      return res.json({
        ...fullView(doc),
        sharedAt,
        mode: 'live',
      });
    } catch (error) {
      logger.error('[DataLab] Failed to read shared dashboard:', error);
      return res.status(500).json({ error: 'Failed to read shared view' });
    }
  }

  async function runPythonHandler(req: ServerRequest, res: Response): Promise<Response> {
    const userId = userIdOf(req);
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const { code, table } = req.body ?? {};
    if (typeof code !== 'string' || code.trim() === '') {
      return res.status(400).json({ error: 'code is required' });
    }
    if (code.length > DATA_LAB_MAX_CODE_LENGTH) {
      return res.status(413).json({ error: `code exceeds ${DATA_LAB_MAX_CODE_LENGTH} characters` });
    }
    let parsedTable: DataLabTable | undefined;
    if (table !== undefined && table !== null) {
      const parsed = parseTable(table);
      if (!parsed.ok) {
        return res.status(parsed.status).json({ error: parsed.error });
      }
      parsedTable = parsed.value;
    }
    if (!runPython) {
      return res.status(503).json({
        code: 'NOT_CONFIGURED',
        error: 'Data Lab Python execution is not configured',
      });
    }
    try {
      const result = await runPython({
        code,
        userId,
        table: parsedTable,
        req,
      });
      return res.json({
        ok: true,
        stdout: result.stdout,
        stderr: result.stderr,
        exitCode: result.exitCode,
        timedOut: result.timedOut ?? false,
        truncated: result.truncated ?? false,
      });
    } catch (error) {
      logger.error('[DataLab] Python execution failed:', error);
      return res.status(502).json({
        code: 'EXECUTION_FAILED',
        error: error instanceof Error ? error.message : 'Python execution failed',
      });
    }
  }

  return {
    listDashboards,
    createDashboard,
    getDashboard,
    deleteDashboard,
    shareDashboard,
    unshareDashboard,
    getSharedDashboard,
    runPython: runPythonHandler,
  };
}
