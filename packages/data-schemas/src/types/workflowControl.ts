import type { Document, Types } from 'mongoose';

export type WorkflowControlState =
  | 'queued'
  | 'running'
  | 'paused'
  | 'awaiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type WorkflowControlAction = 'pause' | 'resume' | 'cancel' | 'approve' | 'reject';

export interface IWorkflowControlRequestedAction {
  action: WorkflowControlAction;
  reason?: string;
  at: string;
}

export interface IWorkflowControlPendingApproval {
  stepId: string;
  prompt?: string;
  requestedAt: string;
  workflowId?: string;
  stepInput?: Record<string, unknown>;
  runMetadata?: Record<string, unknown>;
  variables?: Record<string, unknown>;
}

export interface IWorkflowControlCheckpoint {
  steps?: Record<string, unknown>;
  variables?: Record<string, unknown>;
  nextStepId?: string;
  updatedAt?: string;
}

/**
 * Durable per-run control record (Mongo-backed `WorkflowControlDurableStore`).
 * Outlives the live process so a replacement replica can recover a checkpoint
 * and apply a control request recorded while the owner was gone.
 */
export interface IWorkflowControl {
  _id?: Types.ObjectId;
  user: Types.ObjectId;
  runId: string;
  state: WorkflowControlState;
  ownerId?: string;
  /** ISO timestamp of the last control write. */
  updatedAt: string;
  requestedAction?: IWorkflowControlRequestedAction;
  pendingApproval?: IWorkflowControlPendingApproval;
  checkpoint?: IWorkflowControlCheckpoint;
  tenantId?: string;
  createdAt?: Date;
}

export interface IWorkflowControlDocument
  extends Omit<IWorkflowControl, '_id' | 'updatedAt'>,
    Document {
  updatedAt: string;
}

export interface SaveWorkflowControlRecordInput {
  userId: string;
  runId: string;
  state: WorkflowControlState;
  ownerId?: string | null;
  updatedAt?: string;
  requestedAction?: IWorkflowControlRequestedAction | null;
  pendingApproval?: IWorkflowControlPendingApproval | null;
  checkpoint?: IWorkflowControlCheckpoint | null;
}

export interface ListWorkflowControlRecordsOptions {
  pendingActionOnly?: boolean;
  pendingApprovalOnly?: boolean;
  /** Records that may need recovery: pending action, awaiting approval, or pending approval. */
  recoverableOnly?: boolean;
  states?: WorkflowControlState[];
  limit?: number;
}
