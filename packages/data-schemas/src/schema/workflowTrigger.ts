import { Schema } from 'mongoose';
import type { IWorkflowTriggerDocument } from '~/types/workflowTrigger';

const workflowTriggerSchema: Schema<IWorkflowTriggerDocument> =
  new Schema<IWorkflowTriggerDocument>(
    {
      workflowId: {
        type: Schema.Types.ObjectId,
        ref: 'Workflow',
        required: true,
        index: true,
      },
      createdBy: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true,
      },
      name: {
        type: String,
        trim: true,
        maxlength: 200,
      },
      type: {
        type: String,
        enum: ['once', 'interval', 'cron', 'webhook'],
        required: true,
      },
      enabled: {
        type: Boolean,
        default: true,
        required: true,
      },
      at: {
        type: Date,
      },
      everyMs: {
        type: Number,
      },
      anchor: {
        type: Date,
      },
      expression: {
        type: String,
        trim: true,
        maxlength: 200,
      },
      timezone: {
        type: String,
        trim: true,
        maxlength: 100,
      },
      webhookTokenHash: {
        type: String,
      },
      lastRunAt: {
        type: Date,
      },
      lastRunId: {
        type: String,
      },
      nextRunAt: {
        type: Date,
        default: undefined,
      },
      lastError: {
        type: String,
      },
      tenantId: {
        type: String,
        index: true,
      },
    },
    { timestamps: true },
  );

workflowTriggerSchema.index({ workflowId: 1, createdAt: -1, _id: -1 });
workflowTriggerSchema.index({ createdBy: 1, createdAt: -1, _id: -1 });
/** The scheduler scans enabled triggers whose next fire instant is due. */
workflowTriggerSchema.index({ enabled: 1, nextRunAt: 1 });

export default workflowTriggerSchema;
