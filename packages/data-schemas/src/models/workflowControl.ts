import { Model } from 'mongoose';
import type { IWorkflowControlDocument } from '~/types/workflowControl';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';
import workflowControlSchema from '~/schema/workflowControl';

export function createWorkflowControlModel(
  mongoose: typeof import('mongoose'),
): Model<IWorkflowControlDocument> {
  applyTenantIsolation(workflowControlSchema);
  return (
    mongoose.models.WorkflowControl ||
    mongoose.model<IWorkflowControlDocument>(
      'WorkflowControl',
      workflowControlSchema,
      'workflow_controls',
    )
  );
}
