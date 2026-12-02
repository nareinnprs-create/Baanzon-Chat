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

  return { recordTelemetryEvents, isTelemetryOptedOut };
}
