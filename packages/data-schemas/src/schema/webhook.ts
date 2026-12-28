import { Schema, Types } from 'mongoose';

export interface IWebhook {
  _id?: Types.ObjectId;
  userId: Types.ObjectId;
  tenantId?: string;
  name?: string;
  url: string;
  events: string[];
  secret: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface IWebhookDelivery {
  _id?: Types.ObjectId;
  webhookId: Types.ObjectId;
  userId: Types.ObjectId;
  tenantId?: string;
  event: string;
  eventId: string;
  /** Optional caller-supplied dedupe key; repeated deliveries with the same key reuse the row. */
  idempotencyKey?: string;
  status: 'pending' | 'delivered' | 'failed';
  attempts: number;
  responseStatus?: number;
  error?: string;
  requestBody?: Record<string, unknown>;
  responseBody?: string;
  deliveredAt?: Date;
  nextAttemptAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const webhookSchema: Schema<IWebhook> = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tenantId: { type: String, index: true },
    name: { type: String, trim: true, maxlength: 100 },
    url: { type: String, required: true, trim: true, maxlength: 2048 },
    events: { type: [String], required: true, default: [] },
    secret: { type: String, required: true },
    active: { type: Boolean, default: true, index: true },
  },
  { timestamps: true },
);

webhookSchema.index({ userId: 1, active: 1 });

const webhookDeliverySchema: Schema<IWebhookDelivery> = new Schema(
  {
    webhookId: { type: Schema.Types.ObjectId, ref: 'Webhook', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tenantId: { type: String, index: true },
    event: { type: String, required: true },
    eventId: { type: String, required: true },
    idempotencyKey: { type: String },
    status: {
      type: String,
      enum: ['pending', 'delivered', 'failed'],
      default: 'pending',
      index: true,
    },
    attempts: { type: Number, default: 0 },
    responseStatus: { type: Number },
    error: { type: String },
    requestBody: { type: Schema.Types.Mixed },
    responseBody: { type: String },
    deliveredAt: { type: Date },
    nextAttemptAt: { type: Date },
  },
  { timestamps: true },
);

webhookDeliverySchema.index({ webhookId: 1, createdAt: -1 });
/** Sparse so historical rows without a key stay valid; new deliveries dedupe on the key. */
webhookDeliverySchema.index(
  { webhookId: 1, idempotencyKey: 1 },
  { unique: true, sparse: true },
);

export { webhookSchema, webhookDeliverySchema };
export default webhookSchema;
