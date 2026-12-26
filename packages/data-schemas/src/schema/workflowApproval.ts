import { Schema } from 'mongoose';
import type { IWorkflowApprovalAuditDocument } from '~/types/workflowApproval';

const workflowApprovalSchema: Schema<IWorkflowApprovalAuditDocument> =
  new Schema<IWorkflowApprovalAuditDocument>(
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
      workflowId: {
        type: Schema.Types.ObjectId,
        ref: 'Workflow',
        index: true,
      },
      stepId: {
        type: String,
        required: true,
      },
      decision: {
        type: String,
        enum: ['requested', 'approved', 'rejected', 'timed_out'],
        required: true,
      },
      reason: {
        type: String,
      },
      prompt: {
        type: String,
      },
      at: {
        type: Date,
        default: Date.now,
        required: true,
      },
      tenantId: {
        type: String,
        index: true,
      },
    },
    { timestamps: true },
  );

workflowApprovalSchema.index({ runId: 1, user: 1, at: 1, _id: 1 });
workflowApprovalSchema.index({ user: 1, createdAt: -1, _id: -1 });

export default workflowApprovalSchema;
