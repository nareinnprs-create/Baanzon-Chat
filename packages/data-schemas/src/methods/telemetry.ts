import type { Model } from 'mongoose';
import type { ITelemetryEvent } from '~/types/telemetry';
import { createTelemetryEventModel } from '~/models/telemetryEvent';

/** Only the one field the opt-out check needs. */
interface OptOutProjection {
  _id: unknown;
  telemetryOptOut?: boolean;
}

export interface TelemetryMethods {
  recordTelemetryEvents: (events: ITelemetryEvent[]) => Promise<void>;
  isTelemetryOptedOut: (userId: string) => Promise<boolean>;
  listTelemetryEvents: (query: {
    userId?: string;
    module?: string;
    outcome?: string;
    from?: Date;
    to?: Date;
    limit: number;
    offset: number;
  }) => Promise<{ events: Array<ITelemetryEvent & { _id?: unknown }>; hasMore: boolean }>;
  findTelemetryEvent: (id: string) => Promise<(ITelemetryEvent & { _id?: unknown }) | null>;
}

/**
 * Telemetry persistence. Two operations on purpose: append a batch, and answer
 * whether a user opted out. Reading, retention and export go through the admin
 * reader so every access path stays auditable in one place.
 */
export function createTelemetryMethods(mongoose: typeof import('mongoose')): TelemetryMethods {
  const TelemetryEvent = createTelemetryEventModel(mongoose);
  /** Reuses the model the app already registered rather than building a second. */
  const User = mongoose.models.User as Model<OptOutProjection>;

  async function recordTelemetryEvents(events: ITelemetryEvent[]): Promise<void> {
    if (events.length === 0) {
      return;
    }
    /**
     * The schema blocks `insertMany` to keep records append-only, so this writes
     * through the driver collection - the same escape hatch the audit retention
     * purge uses. Telemetry is platform-scoped (no tenantId), so the tenant guard
     * the rule protects has nothing to scope here.
     */
    // eslint-disable-next-line no-restricted-syntax -- append-only telemetry; model-level insertMany is blocked by design
    await TelemetryEvent.collection.insertMany(events as never[], { ordered: false });
  }

  /** True when the user switched telemetry off in Settings > Privacy. */
  async function isTelemetryOptedOut(userId: string): Promise<boolean> {
    if (!userId || !User) {
      return true;
    }
    const user = await User.findById(userId, { telemetryOptOut: 1 }).lean();
    return user?.telemetryOptOut === true;
  }

  /** Newest-first page for the admin reader. Never decrypts. */
  async function listTelemetryEvents(query: {
    userId?: string;
    module?: string;
    outcome?: string;
    from?: Date;
    to?: Date;
    limit: number;
    offset: number;
  }): Promise<{ events: Array<ITelemetryEvent & { _id?: unknown }>; hasMore: boolean }> {
    const filter: Record<string, unknown> = {};
    if (query.userId) filter.userId = query.userId;
    if (query.module) filter.module = query.module;
    if (query.outcome) filter.outcome = query.outcome;
    if (query.from || query.to) {
      filter.occurredAt = {
        ...(query.from ? { $gte: query.from } : {}),
        ...(query.to ? { $lte: query.to } : {}),
      };
    }

    const rows = await TelemetryEvent.find(filter)
      .sort({ occurredAt: -1 })
      .skip(query.offset)
      .limit(query.limit + 1)
      .lean();

    const hasMore = rows.length > query.limit;
    return { events: (hasMore ? rows.slice(0, query.limit) : rows) as never[], hasMore };
  }

  async function findTelemetryEvent(
    id: string,
  ): Promise<(ITelemetryEvent & { _id?: unknown }) | null> {
    return (await TelemetryEvent.findById(id).lean()) as never;
  }

  return {
    recordTelemetryEvents,
    isTelemetryOptedOut,
    listTelemetryEvents,
    findTelemetryEvent,
  };
}
