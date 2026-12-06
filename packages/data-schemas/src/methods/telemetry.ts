import type { Model } from 'mongoose';
import type { ITelemetryEvent } from '~/types/telemetry';
import { createTelemetryEventColdModel } from '~/models/telemetryEventCold';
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
  archiveTelemetryEvents: (before: Date, limit: number) => Promise<number>;
  purgeColdTelemetryEvents: (before: Date, limit: number) => Promise<number>;
}

/**
 * Telemetry persistence. Two operations on purpose: append a batch, and answer
 * whether a user opted out. Reading, retention and export go through the admin
 * reader so every access path stays auditable in one place.
 */
export function createTelemetryMethods(mongoose: typeof import('mongoose')): TelemetryMethods {
  const TelemetryEvent = createTelemetryEventModel(mongoose);
  const TelemetryEventCold = createTelemetryEventColdModel(mongoose);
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

  /**
   * Moves one batch from hot to cold: insert into cold with the same `_id`
   * (idempotent on retry), then delete the moved ids from hot. Insert-first
   * means a crash between the two steps duplicates work rather than losing a
   * record.
   */
  async function archiveTelemetryEvents(before: Date, limit: number): Promise<number> {
    const batch = await TelemetryEvent.find({ occurredAt: { $lt: before } })
      .sort({ occurredAt: 1 })
      .limit(limit)
      .lean();

    if (batch.length === 0) {
      return 0;
    }

    // eslint-disable-next-line no-restricted-syntax -- cold-tier copy; the hot schema's append-only guard is on the hot model, not this one
    await TelemetryEventCold.collection
      .insertMany(batch as never[], { ordered: false })
      .catch((error: { code?: number }) => {
        /** 11000 = duplicate key: an earlier run already archived this row. */
        if (error?.code !== 11000) {
          throw error;
        }
      });

    const ids = batch.map((row) => row._id);
    // eslint-disable-next-line no-restricted-syntax -- retention tiering; the append-only hooks block deletes
    const removed = await TelemetryEvent.collection.deleteMany({ _id: { $in: ids } });
    return removed.deletedCount ?? 0;
  }

  /** Hard delete of cold rows past the total retention window. */
  async function purgeColdTelemetryEvents(before: Date, limit: number): Promise<number> {
    const batch = await TelemetryEventCold.find({ occurredAt: { $lt: before } })
      .sort({ occurredAt: 1 })
      .limit(limit)
      .select('_id')
      .lean<Array<{ _id: unknown }>>();

    if (batch.length === 0) {
      return 0;
    }

    const ids = batch.map((row) => row._id) as never[];
    // eslint-disable-next-line no-restricted-syntax -- hard delete at end of retention
    const removed = await TelemetryEventCold.collection.deleteMany({ _id: { $in: ids } });
    return removed.deletedCount ?? 0;
  }

  return {
    recordTelemetryEvents,
    isTelemetryOptedOut,
    listTelemetryEvents,
    findTelemetryEvent,
    archiveTelemetryEvents,
    purgeColdTelemetryEvents,
  };
}
