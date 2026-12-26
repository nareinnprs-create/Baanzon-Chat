import type { Document, Types } from 'mongoose';

export type WorkflowApprovalDecisionRecord = 'requested' | 'approved' | 'rejected' | 'timed_out';

/** Durable audit row for one workflow approval gate request/decision. */
export interface IWorkflowApprovalAudit {
  _id?: Types.ObjectId;
  user: Types.ObjectId;
  runId: string;
  workflowId?: Types.ObjectId;
  stepId: string;
  decision: WorkflowApprovalDecisionRecord;
  reason?: string;
  prompt?: string;
  at: Date;
  tenantId?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IWorkflowApprovalAuditDocument
  extends Omit<IWorkflowApprovalAudit, '_id'>,
    Document {}

export interface RecordWorkflowApprovalAuditInput {
  user: string;
  runId: string;
  workflowId?: string;
  stepId: string;
  decision: WorkflowApprovalDecisionRecord;
  reason?: string;
  prompt?: string;
  at?: string | Date;
}
