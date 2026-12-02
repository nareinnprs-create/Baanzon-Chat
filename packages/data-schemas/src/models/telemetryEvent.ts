import type { Model } from 'mongoose';
import type { ITelemetryEvent } from '~/types/telemetry';
import telemetryEventSchema from '~/schema/telemetryEvent';

/**
 * Telemetry is not tenant-isolated: it is a platform-level record keyed by
 * `userId`, and the admin reader is the only consumer that queries across users.
 */
export function createTelemetryEventModel(
  mongoose: typeof import('mongoose'),
): Model<ITelemetryEvent> {
  return (
    mongoose.models.TelemetryEvent ||
    mongoose.model<ITelemetryEvent>('TelemetryEvent', telemetryEventSchema)
  );
}
