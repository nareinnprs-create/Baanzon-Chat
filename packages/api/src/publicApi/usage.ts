import { logger } from '@librechat/data-schemas';
import type { Request, Response } from 'express';
import type { PublicApiRequest } from './auth';
import { applyRecordCursor, decodeRequestCursor, encodeRequestCursor } from './requestLogs';
import { sendOpenAIError } from './errors';

export interface PublicApiUsageRecordRow {
  _id?: unknown;
  key: string;
  value: number;
  unit?: string;
  recordedAt?: Date | string;
  metadata?: Record<string, unknown>;
}

export interface UsageDeps {
  listUsageRecords?: (options: {
    scope: 'user';
    userId: string;
    key?: string;
    from?: Date;
    to?: Date;
    tenantId?: string;
  }) => Promise<PublicApiUsageRecordRow[]>;
  sumUsageRecords?: (params: { userId: string; key: string; from: Date }) => Promise<number>;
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

export function createUsageHandlers(deps: UsageDeps) {
  async function getUsage(req: Request, res: Response): Promise<void> {
    const publicReq = req as PublicApiRequest;
    const userId = publicReq.user?.id;
    if (!userId) {
      sendOpenAIError(res, 401, 'Authentication required');
      return;
    }
    const from = parseDate(req.query.from);
    const to = parseDate(req.query.to);
    if (from === null || to === null) {
      sendOpenAIError(res, 400, 'from and to must be valid ISO dates');
      return;
    }
    const key =
      typeof req.query.key === 'string' && req.query.key !== '' ? req.query.key : undefined;
    const tenantId =
      typeof publicReq.user?.tenantId === 'string' && publicReq.user.tenantId !== ''
        ? publicReq.user.tenantId
        : undefined;
    const cursorId = decodeRequestCursor(req.query.cursor);
    if (cursorId === null) {
      sendOpenAIError(res, 400, 'cursor is invalid');
      return;
    }
    try {
      let records: PublicApiUsageRecordRow[] = [];
      if (deps.listUsageRecords) {
        records = await deps.listUsageRecords({
          scope: 'user',
          userId,
          key,
          from: from ?? undefined,
          to: to ?? undefined,
          ...(tenantId ? { tenantId } : {}),
        });
      }
      const totalsByKey: Record<string, { value: number; unit?: string }> = {};
      const dailyByKey: Record<string, Record<string, number>> = {};
      for (const record of records) {
        const current = totalsByKey[record.key] ?? { value: 0, unit: record.unit };
        current.value += record.value;
        totalsByKey[record.key] = current;
        const day = new Date(record.recordedAt ?? Date.now()).toISOString().slice(0, 10);
        dailyByKey[day] = dailyByKey[day] ?? {};
        dailyByKey[day][record.key] = (dailyByKey[day][record.key] ?? 0) + record.value;
      }
      if (!deps.listUsageRecords && deps.sumUsageRecords) {
        const windowStart = from ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        for (const usageKey of ['public_api.requests', 'public_api.chat.tokens']) {
          if (key && key !== usageKey) {
            continue;
          }
          totalsByKey[usageKey] = {
            value: await deps.sumUsageRecords({ userId, key: usageKey, from: windowStart }),
          };
        }
      }
      const resumedRecords = applyRecordCursor(records, cursorId);
      const pageRecords = resumedRecords.slice(0, 500);
      const hasMoreRecords = resumedRecords.length > 500;
      const lastRecord = pageRecords[pageRecords.length - 1];
      res.status(200).json({
        object: 'usage',
        period: {
          from: from?.toISOString() ?? null,
          to: to?.toISOString() ?? null,
        },
        totals: Object.entries(totalsByKey).map(([usageKey, value]) => ({
          key: usageKey,
          value: value.value,
          unit: value.unit,
        })),
        daily: Object.entries(dailyByKey)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, values]) => ({ date, values })),
        records: pageRecords.map((record) => ({
          id: record._id != null ? String(record._id) : undefined,
          key: record.key,
          value: record.value,
          unit: record.unit,
          recorded_at: record.recordedAt,
          metadata: record.metadata,
        })),
        has_more: hasMoreRecords,
        next_cursor: hasMoreRecords
          ? encodeRequestCursor(lastRecord?._id != null ? String(lastRecord._id) : undefined)
          : null,
      });
    } catch (error) {
      logger.error('[publicApi] Error reading usage:', error);
      sendOpenAIError(res, 500, 'Failed to load usage', 'server_error');
    }
  }

  return { getUsage };
}
