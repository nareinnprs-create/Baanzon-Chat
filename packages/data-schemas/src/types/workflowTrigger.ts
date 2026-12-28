import type { Document, Types } from 'mongoose';

/** Trigger kinds that can be configured on a workflow. */
export type WorkflowTriggerType = 'once' | 'interval' | 'cron' | 'webhook';

/**
 * A persisted schedule/webhook trigger for a workflow. Scheduled triggers
 * (`once`, `interval`, `cron`) carry `nextRunAt` so the scheduler can scan due
 * rows; `webhook` triggers carry only a hashed token and fire on demand.
 */
export interface IWorkflowTrigger {
  _id?: Types.ObjectId;
  workflowId: Types.ObjectId;
  createdBy: Types.ObjectId;
  name?: string;
  type: WorkflowTriggerType;
  enabled: boolean;
  /** `once`: instant to fire at. */
  at?: Date;
  /** `interval`: period in ms. */
  everyMs?: number;
  /** `interval`: anchor instant; defaults to creation time. */
  anchor?: Date;
  /** `cron`: 5-field cron expression. */
  expression?: string;
  /** `cron`: IANA timezone. */
  timezone?: string;
  /** `webhook`: SHA-256 hex digest of the bearer token; raw token is never stored. */
  webhookTokenHash?: string;
  lastRunAt?: Date;
  lastRunId?: string;
  /** Next scheduled fire instant; null once a one-shot trigger has fired. */
  nextRunAt?: Date | null;
  lastError?: string;
  tenantId?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IWorkflowTriggerDocument extends Omit<IWorkflowTrigger, '_id'>, Document {}

export interface CreateWorkflowTriggerInput {
  workflowId: string;
  createdBy: string;
  name?: string;
  type: WorkflowTriggerType;
  enabled?: boolean;
  at?: Date | string;
  everyMs?: number;
  anchor?: Date | string;
  expression?: string;
  timezone?: string;
  webhookTokenHash?: string;
  nextRunAt?: Date | string | null;
}

export interface UpdateWorkflowTriggerInput {
  name?: string;
  enabled?: boolean;
  at?: Date | string | null;
  everyMs?: number | null;
  anchor?: Date | string | null;
  expression?: string | null;
  timezone?: string | null;
  webhookTokenHash?: string;
  nextRunAt?: Date | string | null;
}

export interface ListWorkflowTriggersOptions {
  workflowId?: string;
  limit?: number;
}

export interface ClaimWorkflowTriggerInput {
  now: Date;
  runId: string;
  /** Next fire instant after this claim; null disables a spent one-shot trigger. */
  nextRunAt: Date | null;
}
