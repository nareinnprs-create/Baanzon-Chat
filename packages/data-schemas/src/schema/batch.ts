import { Schema, Types } from 'mongoose';

export type BatchStatus =
  | 'validating'
  | 'in_progress'
  | 'finalizing'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'expired';

export type BatchRequestStatus = 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled';

export interface IBatchRequest {
  custom_id: string;
  method: string;
  url: string;
  body: Record<string, unknown>;
  status: BatchRequestStatus;
  response?: {
    status_code: number;
    body: Record<string, unknown>;
  };
  error?: Record<string, unknown> | null;
  startedAt?: Date;
  completedAt?: Date;
}

export interface IBatch {
  _id?: Types.ObjectId;
  userId: Types.ObjectId;
  tenantId?: string;
  endpoint: string;
  inputFileId?: string;
  outputFileId?: string;
  completionWindow: string;
  status: BatchStatus;
  requests: IBatchRequest[];
  requestCounts: {
    total: number;
    completed: number;
    failed: number;
  };
  metadata?: Record<string, string>;
  error?: string;
  startedAt?: Date;
  completedAt?: Date;
  cancelledAt?: Date;
  expiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const batchRequestSchema = new Schema<IBatchRequest>(
  {
    custom_id: { type: String, required: true },
    method: { type: String, default: 'POST' },
    url: { type: String, default: '/v1/chat/completions' },
    body: { type: Schema.Types.Mixed, required: true },
    status: {
      type: String,
      enum: ['pending', 'in_progress', 'completed', 'failed', 'cancelled'],
      default: 'pending',
    },
    response: { type: Schema.Types.Mixed },
    error: { type: Schema.Types.Mixed },
    startedAt: { type: Date },
    completedAt: { type: Date },
  },
  { _id: false },
);

const batchSchema: Schema<IBatch> = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tenantId: { type: String, index: true },
    endpoint: { type: String, default: '/v1/chat/completions' },
    inputFileId: { type: String },
    outputFileId: { type: String },
    completionWindow: { type: String, default: '24h' },
    status: {
      type: String,
      enum: [
        'validating',
        'in_progress',
        'finalizing',
        'completed',
        'failed',
        'cancelled',
        'expired',
      ],
      default: 'validating',
      index: true,
    },
    requests: { type: [batchRequestSchema], default: [] },
    requestCounts: {
      total: { type: Number, default: 0 },
      completed: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
    },
    metadata: { type: Schema.Types.Mixed },
    error: { type: String },
    startedAt: { type: Date },
    completedAt: { type: Date },
    cancelledAt: { type: Date },
    expiresAt: { type: Date },
  },
  { timestamps: true },
);

batchSchema.index({ userId: 1, createdAt: -1 });
batchSchema.index({ status: 1, createdAt: 1 });

export { batchSchema };
export default batchSchema;
