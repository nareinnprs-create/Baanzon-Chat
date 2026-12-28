import { Schema } from 'mongoose';
import type { IWorkflowControlDocument } from '~/types/workflowControl';

const workflowControlSchema: Schema<IWorkflowControlDocument> =
  new Schema<IWorkflowControlDocument>(
    {
      user: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true,
      },
      runId: {
        type: String,
        required: true,
        index: true,
      },
      state: {
        type: String,
        enum: [
          'queued',
          'running',
          'paused',
          'awaiting_approval',
          'completed',
          'failed',
          'cancelled',
        ],
        required: true,
      },
      ownerId: {
        type: String,
      },
      updatedAt: {
        type: String,
        required: true,
      },
      requestedAction: {
        type: Schema.Types.Mixed,
        default: undefined,
      },
      pendingApproval: {
        type: Schema.Types.Mixed,
        default: undefined,
      },
      checkpoint: {
        type: Schema.Types.Mixed,
        default: undefined,
      },
      tenantId: {
        type: String,
        index: true,
      },
      createdAt: {
        type: Date,
        default: Date.now,
      },
    },
    { timestamps: false },
  );

/** One control record per owner-scoped run within a tenant. */
workflowControlSchema.index({ runId: 1, user: 1, tenantId: 1 }, { unique: true });
/** Recovery scans records with a pending action oldest first. */
workflowControlSchema.index({ requestedAction: 1, updatedAt: 1 });
workflowControlSchema.index({ user: 1, state: 1, updatedAt: -1 });

export default workflowControlSchema;
