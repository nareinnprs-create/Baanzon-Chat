import { Schema } from 'mongoose';
import type { ITelemetryEvent } from '~/types/telemetry';

/**
 * Append-only telemetry. The dimensions Insights and Pricing aggregate on are
 * plaintext and indexed; everything that could contain a prompt or a response
 * is sealed by the writer (`packages/api/src/telemetry`) before it reaches here,
 * so this schema never sees readable conversation content.
 *
 * There is no `updatedAt`: a record is written once and never revised. Retention
 * is enforced by the purge job rather than a TTL index, because the schedule is
 * 90 days hot + 1 year cold and a TTL cannot express a two-tier lifecycle.
 */
const sealedSchema = new Schema(
  {
    wrappedKey: { type: String, required: true, immutable: true },
    keyIv: { type: String, required: true, immutable: true },
    keyTag: { type: String, required: true, immutable: true },
    iv: { type: String, required: true, immutable: true },
    tag: { type: String, required: true, immutable: true },
    ciphertext: { type: String, required: true, immutable: true },
  },
  { _id: false },
);

const telemetryEventSchema: Schema<ITelemetryEvent> = new Schema<ITelemetryEvent>({
  schemaVersion: { type: Number, required: true, immutable: true },
  occurredAt: { type: Date, required: true, immutable: true },
  userId: { type: String, required: true, immutable: true },
  sessionId: { type: String, required: false, immutable: true },
  conversationId: { type: String, required: false, immutable: true },
  module: { type: String, required: true, immutable: true },
  action: { type: String, required: true, immutable: true },
  outcome: { type: String, required: true, immutable: true },
  model: { type: String, required: false, immutable: true },
  lane: { type: String, required: false, immutable: true },
  tier: { type: String, required: false, immutable: true },
  locale: { type: String, required: false, immutable: true },
  clientVersion: { type: String, required: false, immutable: true },
  deviceClass: { type: String, required: false, immutable: true },
  latencyMs: { type: Number, required: false, immutable: true },
  tokensIn: { type: Number, required: false, immutable: true },
  tokensOut: { type: Number, required: false, immutable: true },
  costUnits: { type: Number, required: false, immutable: true },
  errorCode: { type: String, required: false, immutable: true },
  payload: { type: sealedSchema, required: true, immutable: true },
  createdAt: { type: Date, required: true, immutable: true },
});

const APPEND_ONLY_MESSAGE = 'TelemetryEvent is append-only';

telemetryEventSchema.pre(
  ['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne'],
  function (next) {
    next(new Error(APPEND_ONLY_MESSAGE));
  },
);
telemetryEventSchema.pre(['deleteOne', 'deleteMany', 'findOneAndDelete'], function (next) {
  next(new Error(APPEND_ONLY_MESSAGE));
});
telemetryEventSchema.pre('insertMany', function (next) {
  next(new Error(APPEND_ONLY_MESSAGE));
});
telemetryEventSchema.pre('save', function (next) {
  if (!this.isNew) {
    next(new Error(APPEND_ONLY_MESSAGE));
    return;
  }
  next();
});

/** Insights: a user's activity over a window, newest first. */
telemetryEventSchema.index({ userId: 1, occurredAt: -1 });
/** Module funnels and error rates. */
telemetryEventSchema.index({ module: 1, outcome: 1, occurredAt: -1 });
/** Pricing aggregation by day. */
telemetryEventSchema.index({ occurredAt: -1, module: 1 });
/** Retention purge scans by age only. */
telemetryEventSchema.index({ occurredAt: 1 });

export default telemetryEventSchema;
