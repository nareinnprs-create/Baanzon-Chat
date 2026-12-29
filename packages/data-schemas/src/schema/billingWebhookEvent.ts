import { Schema } from 'mongoose';
import type { Document } from 'mongoose';

/** Durable dedupe/claim row for provider webhook deliveries. */
export interface IBillingWebhookEvent {
  eventId: string;
  type?: string;
  status: 'processing' | 'processed' | 'ignored';
  processedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IBillingWebhookEventDocument extends Omit<IBillingWebhookEvent, '_id'>, Document {}

const billingWebhookEventSchema: Schema<IBillingWebhookEventDocument> =
  new Schema<IBillingWebhookEventDocument>(
    {
      eventId: { type: String, required: true },
      type: { type: String, default: '' },
      status: {
        type: String,
        enum: ['processing', 'processed', 'ignored'],
        default: 'processing',
      },
      processedAt: Date,
    },
    { timestamps: true, collection: 'billingwebhookevents' },
  );

billingWebhookEventSchema.index({ eventId: 1 }, { unique: true });
billingWebhookEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export default billingWebhookEventSchema;
