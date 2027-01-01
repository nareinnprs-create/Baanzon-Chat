import { logger } from '@librechat/data-schemas';
import type { Request, Response } from 'express';
import type { PublicApiUsageRecordRow } from './usage';
import type { PublicApiRequest } from './auth';

export const REQUEST_LOG_DEFAULT_LIMIT = 50;
export const REQUEST_LOG_MAX_LIMIT = 100;

export interface RequestLogDeps {
  listUsageRecords?: (options: {
    scope: 'user';
    userId: string;
    key?: string;
    from?: Date;
    to?: Date;
    tenantId?: string;
  }) => Promise<PublicApiUsageRecordRow[]>;
}

export function decodeRequestCursor(value: unknown): string | undefined | null {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value !== 'string') {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as {
      id?: unknown;
    };
    return typeof parsed.id === 'string' && parsed.id.length > 0 ? parsed.id : null;
  } catch {
    return null;
  }
}

export function encodeRequestCursor(id: string | undefined): string | null {
  if (!id) {
    return null;
  }
  return Buffer.from(JSON.stringify({ id }), 'utf8').toString('base64url');
}

/** Applies the opaque cursor by resuming after the matching record id. */
export function applyRecordCursor<T extends { _id?: unknown }>(
  records: T[],
  cursorId: string | undefined,
): T[] {
  if (!cursorId) {
    return records;
  }
  const index = records.findIndex(
    (record) => record._id != null && String(record._id) === cursorId,
  );
  return index < 0 ? records : records.slice(index + 1);
}

function parseDate(value: unknown): Date | undefined | null {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value !== 'string' && typeof value !== 'number') {
    return null;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function createRequestLogHandlers(deps: RequestLogDeps) {
  async function list(req: Request, res: Response): Promise<void> {
    const user = (req as PublicApiRequest).user;
    if (!user?.id) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    let limit = REQUEST_LOG_DEFAULT_LIMIT;
    const rawLimit = req.query?.limit;
    if (rawLimit !== undefined && rawLimit !== '') {
      const parsed = typeof rawLimit === 'string' ? Number(rawLimit) : NaN;
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > REQUEST_LOG_MAX_LIMIT) {
        res
          .status(400)
          .json({ error: `limit must be an integer between 1 and ${REQUEST_LOG_MAX_LIMIT}` });
        return;
      }
      limit = parsed;
    }
    const from = parseDate(req.query?.from);
    const to = parseDate(req.query?.to);
    if (from === null || to === null) {
      res.status(400).json({ error: 'from and to must be valid ISO dates' });
      return;
    }
    const key =
      typeof req.query?.key === 'string' && req.query.key !== ''
        ? req.query.key
        : 'public_api.request_log';
    const cursorId = decodeRequestCursor(req.query?.cursor);
    if (cursorId === null) {
      res.status(400).json({ error: 'cursor is invalid' });
      return;
    }
    const tenantId =
      typeof (user as { tenantId?: unknown }).tenantId === 'string' &&
      (user as { tenantId?: string }).tenantId !== ''
        ? (user as { tenantId?: string }).tenantId
        : undefined;
    try {
      let records: PublicApiUsageRecordRow[] = [];
      if (deps.listUsageRecords) {
        records = await deps.listUsageRecords({
          scope: 'user',
          userId: user.id,
          key,
          from: from ?? undefined,
          to: to ?? undefined,
          ...(tenantId ? { tenantId } : {}),
        });
      }
      const resumed = applyRecordCursor(records, cursorId);
      const page = resumed.slice(0, limit);
      const hasMore = resumed.length > limit;
      const last = page[page.length - 1];
      res.status(200).json({
        data: page.map((record) => ({
          id: record._id != null ? String(record._id) : undefined,
          key: record.key,
          value: record.value,
          unit: record.unit,
          recorded_at: record.recordedAt,
          metadata: record.metadata,
        })),
        limit,
        has_more: hasMore,
        next_cursor: hasMore
          ? encodeRequestCursor(last?._id != null ? String(last._id) : undefined)
          : null,
      });
    } catch (error) {
      logger.error('[developerRequestLogs] Error reading request logs:', error);
      res.status(500).json({ error: 'Failed to load request logs' });
    }
  }

  return { list };
}
