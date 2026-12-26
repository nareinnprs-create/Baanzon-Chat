import { logger } from '@librechat/data-schemas';
import type {
  SummarizeUsageRecordsOptions,
  UsageRecordScope,
  UsageRecordSummary,
} from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { parseIsoDate, resolveCaller } from '../enterprise/shared';

const VALID_SCOPES = new Set<UsageRecordScope>(['user', 'organization', 'workspace']);
const MAX_KEY_LENGTH = 200;

export interface AdminUsageHandlerDeps {
  summarizeUsageRecords: (options?: SummarizeUsageRecordsOptions) => Promise<UsageRecordSummary[]>;
}

interface UsageQuery {
  from?: unknown;
  to?: unknown;
  key?: unknown;
  scope?: unknown;
}

export interface AdminUsageRollupRow extends Omit<UsageRecordSummary, 'lastRecordedAt'> {
  lastRecordedAt: string | null;
}

/**
 * Per-tenant usage rollup for administrators. Reads the same metered records
 * users see, grouped by key/scope/unit, and never exposes per-user rows.
 */
export function createAdminUsageHandlers(deps: AdminUsageHandlerDeps) {
  async function getUsageRollup(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });

      const query = (req.query ?? {}) as UsageQuery;
      const from = parseIsoDate(query.from, 'start');
      if (!from.ok) return res.status(400).json({ error: `from: ${from.error}` });
      const to = parseIsoDate(query.to, 'end');
      if (!to.ok) return res.status(400).json({ error: `to: ${to.error}` });
      if (from.value && to.value && from.value > to.value) {
        return res.status(400).json({ error: '`from` must be earlier than `to`' });
      }

      let scope: UsageRecordScope | undefined;
      if (query.scope != null && query.scope !== '') {
        if (typeof query.scope !== 'string' || !VALID_SCOPES.has(query.scope as UsageRecordScope)) {
          return res.status(400).json({ error: 'scope must be user, organization or workspace' });
        }
        scope = query.scope as UsageRecordScope;
      }

      let key: string | undefined;
      if (query.key != null && query.key !== '') {
        if (typeof query.key !== 'string') {
          return res.status(400).json({ error: 'key must be a string' });
        }
        const trimmed = query.key.trim();
        if (trimmed.length > MAX_KEY_LENGTH) {
          return res.status(400).json({ error: 'key is too long' });
        }
        key = trimmed || undefined;
      }

      const rows = await deps.summarizeUsageRecords({
        tenantId: caller.tenantId,
        from: from.value,
        to: to.value,
        scope,
        key,
      });
      const usage: AdminUsageRollupRow[] = rows.map((row) => ({
        ...row,
        lastRecordedAt: row.lastRecordedAt ? new Date(row.lastRecordedAt).toISOString() : null,
      }));
      const totalRecords = usage.reduce((sum, row) => sum + row.count, 0);
      return res.status(200).json({
        usage,
        totalRecords,
        from: from.value?.toISOString() ?? null,
        to: to.value?.toISOString() ?? null,
      });
    } catch (err) {
      logger.error('[adminUsage] rollup error:', err);
      return res.status(500).json({ error: 'Failed to load usage rollup' });
    }
  }

  return { getUsageRollup };
}
