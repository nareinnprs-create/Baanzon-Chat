import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';

export const CSV_BOM = '\uFEFF';
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export interface EnterpriseCaller {
  userId: string;
  role: string;
  tenantId?: string;
  name: string;
}

export function resolveCaller(req: ServerRequest): EnterpriseCaller | null {
  const user = req.user;
  if (!user) return null;
  const userId = user._id?.toString() ?? user.id;
  if (!userId || !user.role) return null;
  return {
    userId,
    role: user.role,
    tenantId: user.tenantId,
    name: user.name || user.username || user.email || userId,
  };
}

export function escapeCsvCell(value: string): string {
  if (value === '') return '';
  const guarded = FORMULA_PREFIX.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(guarded)) {
    return `"${guarded.replace(/"/g, '""')}"`;
  }
  return guarded;
}

export function formatCsv(columns: string[], rows: string[][]): string {
  const header = columns.map(escapeCsvCell).join(',');
  const body = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  return body ? `${header}\r\n${body}` : header;
}

export function stringifyCell(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString();
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
}

export function createChunkWriter(res: Response): (chunk: string | Buffer) => Promise<void> {
  return (chunk) => {
    if (res.write(chunk)) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const onDrain = () => {
        res.removeListener('close', onClose);
        resolve();
      };
      const onClose = () => {
        res.removeListener('drain', onDrain);
        resolve();
      };
      res.once('drain', onDrain);
      res.once('close', onClose);
    });
  };
}

export function trackAbort(
  req: ServerRequest,
  res: Response,
): { isCancelled: () => boolean; cleanup: () => void } {
  let aborted = false;
  const mark = () => {
    aborted = true;
  };
  res.once('close', mark);
  req.once('aborted', mark);
  return {
    isCancelled: () => aborted,
    cleanup: () => {
      res.removeListener('close', mark);
      req.removeListener('aborted', mark);
    },
  };
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parsePaginationQuery(
  query: Record<string, unknown>,
  defaults: { limit: number; maxLimit: number },
): { limit: number; offset: number } {
  const rawLimit = Number.parseInt(String(query.limit ?? ''), 10);
  const rawOffset = Number.parseInt(String(query.offset ?? ''), 10);
  const limit = Math.min(
    Math.max(Number.isNaN(rawLimit) ? defaults.limit : rawLimit, 1),
    defaults.maxLimit,
  );
  const offset = Math.max(Number.isNaN(rawOffset) ? 0 : rawOffset, 0);
  return { limit, offset };
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2}))?$/;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseIsoDate(
  raw: unknown,
  boundary: 'start' | 'end' = 'start',
): { ok: true; value?: Date } | { ok: false; error: string } {
  if (raw == null || raw === '') return { ok: true };
  if (typeof raw !== 'string' || !ISO_DATE_RE.test(raw)) {
    return { ok: false, error: 'Date must be ISO 8601' };
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return { ok: false, error: 'Invalid date' };
  const [year, month, day] = raw.slice(0, 10).split('-').map(Number);
  const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (month < 1 || month > 12 || day < 1 || day > lastDayOfMonth) {
    return { ok: false, error: 'Invalid date' };
  }
  if (boundary === 'end' && DATE_ONLY_RE.test(raw)) {
    d.setUTCHours(23, 59, 59, 999);
  }
  return { ok: true, value: d };
}

export function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return typeof value === 'string' ? value : undefined;
}

export function buildRequestAuditContext(req: ServerRequest) {
  const headers = req.headers ?? {};
  const forwarded = firstHeaderValue(headers['x-forwarded-for']);
  const forwardedIp = forwarded ? forwarded.split(',')[0]?.trim() : undefined;
  return {
    ip: req.ip || forwardedIp || req.socket?.remoteAddress || undefined,
    userAgent: firstHeaderValue(headers['user-agent']),
    requestId: firstHeaderValue(headers['x-request-id'] ?? headers['x-correlation-id']),
  };
}
