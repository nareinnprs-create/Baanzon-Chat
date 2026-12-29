import { Model } from 'mongoose';
import type { IBillingWebhookEventDocument } from '~/schema/billingWebhookEvent';
import billingWebhookEventSchema from '~/schema/billingWebhookEvent';

export function createBillingWebhookEventModel(
  mongoose: typeof import('mongoose'),
): Model<IBillingWebhookEventDocument> {
  return (
    mongoose.models.BillingWebhookEvent ||
    mongoose.model<IBillingWebhookEventDocument>(
      'BillingWebhookEvent',
      billingWebhookEventSchema,
      'billingwebhookevents',
    )
  );
}
