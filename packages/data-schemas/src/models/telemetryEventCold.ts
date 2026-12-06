import type { Model } from 'mongoose';
import type { ITelemetryEvent } from '~/types/telemetry';
import { createTelemetryEventModel } from '~/models/telemetryEvent';
import telemetryEventSchema from '~/schema/telemetryEvent';

/**
 * Cold tier: the same record shape, one year behind. Kept as a separate
 * collection so the hot queries never scan archived rows and the purge can drop
 * whole batches without touching live data.
 */
export function createTelemetryEventColdModel(
  mongoose: typeof import('mongoose'),
): Model<ITelemetryEvent> {
  return (
    mongoose.models.TelemetryEventCold ||
    mongoose.model<ITelemetryEvent>('TelemetryEventCold', telemetryEventSchema)
  );
}

export { createTelemetryEventModel };
