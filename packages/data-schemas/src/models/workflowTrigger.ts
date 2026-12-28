import { Model } from 'mongoose';
import type { IWorkflowTriggerDocument } from '~/types/workflowTrigger';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';
import workflowTriggerSchema from '~/schema/workflowTrigger';

export function createWorkflowTriggerModel(
  mongoose: typeof import('mongoose'),
): Model<IWorkflowTriggerDocument> {
  applyTenantIsolation(workflowTriggerSchema);
  return (
    mongoose.models.WorkflowTrigger ||
    mongoose.model<IWorkflowTriggerDocument>(
      'WorkflowTrigger',
      workflowTriggerSchema,
      'workflow_triggers',
    )
  );
}
