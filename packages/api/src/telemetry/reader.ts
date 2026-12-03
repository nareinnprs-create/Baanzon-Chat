import type { ITelemetryEvent } from '@librechat/data-schemas';

/**
 * Admin telemetry reader.
 *
 * The list path never decrypts: it returns the plaintext dimensions the writer
 * stored for aggregation, so no conversation content can leak through a listing
 * that a reviewer did not ask for. Content is a separate, explicitly audited
 * call per record.
 *
 * Both paths write an audit entry. Reading captured conversations is exactly the
 * kind of access an audit log exists to make visible after the fact.
 */
export const TELEMETRY_PAGE_DEFAULT = 25;
export const TELEMETRY_PAGE_MAX = 100;

export interface TelemetrySummary {
  id: string;
  occurredAt: string;
  userId: string;
  module: string;
  action: string;
  outcome: string;
  model?: string;
  lane?: string;
  tier?: string;
  latencyMs?: number;
  tokensIn?: number;
  tokensOut?: number;
  costUnits?: number;
  errorCode?: string;
  /** Always true: every record carries a sealed payload. Named so a reader does
   *  not assume the absence of a `content` field means nothing was captured. */
  contentSealed: true;
}

export interface TelemetryQuery {
  userId?: string;
  module?: string;
  outcome?: string;
  from?: Date;
  to?: Date;
  limit: number;
  offset: number;
}

export interface AdminTelemetryDeps {
  listEvents: (
    query: TelemetryQuery,
  ) => Promise<{ events: Array<ITelemetryEvent & { _id?: unknown }>; hasMore: boolean }>;
  findEvent: (id: string) => Promise<(ITelemetryEvent & { _id?: unknown }) | null>;
  /** Decrypts the sealed payload. Throws when the key is wrong or tampered. */
  openContent: (event: ITelemetryEvent) => unknown;
  audit: (entry: {
    action: 'data_access.telemetry_listed' | 'data_access.telemetry_revealed';
    targetId?: string;
    metadata?: Record<string, unknown>;
  }) => Promise<void> | void;
  logger?: { error: (...args: unknown[]) => void };
}

interface ServerRequestLike {
  user?: { id?: string };
  query?: Record<string, unknown>;
  params?: Record<string, string>;
}

interface ResponseLike {
  status: (code: number) => ResponseLike;
  json: (body: unknown) => unknown;
}

const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;

function intInRange(value: unknown, fallback: number, min: number, max: number): number | null {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    return null;
  }
  return parsed;
}

function pickDate(value: unknown): Date | undefined {
  if (typeof value !== 'string' || value === '') {
    return undefined;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function pickString(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed.slice(0, max);
}

export function summarizeTelemetryEvent(
  event: ITelemetryEvent & { _id?: unknown },
): TelemetrySummary {
  return {
    id: String(event._id ?? ''),
    occurredAt: new Date(event.occurredAt).toISOString(),
    userId: event.userId,
    module: event.module,
    action: event.action,
    outcome: event.outcome,
    model: event.model,
    lane: event.lane,
    tier: event.tier,
    latencyMs: event.latencyMs,
    tokensIn: event.tokensIn,
    tokensOut: event.tokensOut,
    costUnits: event.costUnits,
    errorCode: event.errorCode,
    contentSealed: true,
  };
}

export function createAdminTelemetryHandlers(deps: AdminTelemetryDeps): {
  listTelemetry: (req: ServerRequestLike, res: ResponseLike) => Promise<unknown>;
  revealTelemetry: (req: ServerRequestLike, res: ResponseLike) => Promise<unknown>;
} {
  async function listTelemetry(req: ServerRequestLike, res: ResponseLike) {
    try {
      const limit = intInRange(req.query?.limit, TELEMETRY_PAGE_DEFAULT, 1, TELEMETRY_PAGE_MAX);
      if (limit === null) {
        return res.status(400).json({ error: 'limit must be an integer between 1 and 100' });
      }
      const offset = intInRange(req.query?.offset, 0, 0, Number.MAX_SAFE_INTEGER);
      if (offset === null) {
        return res.status(400).json({ error: 'offset must be a non-negative integer' });
      }

      const query: TelemetryQuery = {
        userId: pickString(req.query?.userId, 64),
        module: pickString(req.query?.module, 64),
        outcome: pickString(req.query?.outcome, 32),
        from: pickDate(req.query?.from),
        to: pickDate(req.query?.to),
        limit,
        offset,
      };

      const { events, hasMore } = await deps.listEvents(query);
      await deps.audit({
        action: 'data_access.telemetry_listed',
        metadata: { limit, offset, returned: events.length },
      });

      return res.status(200).json({
        events: events.map(summarizeTelemetryEvent),
        hasMore,
        limit,
        offset,
      });
    } catch (error) {
      deps.logger?.error('[adminTelemetry] list error:', error);
      return res.status(500).json({ error: 'Failed to list telemetry' });
    }
  }

  async function revealTelemetry(req: ServerRequestLike, res: ResponseLike) {
    try {
      const id = req.params?.id;
      if (!id || !OBJECT_ID_RE.test(id)) {
        return res.status(400).json({ error: 'Invalid id' });
      }

      const event = await deps.findEvent(id);
      if (!event) {
        return res.status(404).json({ error: 'Not found' });
      }

      let content: unknown;
      try {
        content = deps.openContent(event);
      } catch (error) {
        /** A failed open is a key or tamper problem, never a 404. */
        deps.logger?.error('[adminTelemetry] reveal failed:', error);
        return res.status(500).json({ error: 'Failed to open telemetry record' });
      }

      await deps.audit({
        action: 'data_access.telemetry_revealed',
        targetId: id,
      });

      return res.status(200).json({ id, summary: summarizeTelemetryEvent(event), content });
    } catch (error) {
      deps.logger?.error('[adminTelemetry] reveal error:', error);
      return res.status(500).json({ error: 'Failed to read telemetry record' });
    }
  }

  return { listTelemetry, revealTelemetry };
}
