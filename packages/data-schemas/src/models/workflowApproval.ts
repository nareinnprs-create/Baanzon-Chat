import { Model } from 'mongoose';
import type { IWorkflowApprovalAuditDocument } from '~/types/workflowApproval';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';
import workflowApprovalSchema from '~/schema/workflowApproval';

export function createWorkflowApprovalAuditModel(
  mongoose: typeof import('mongoose'),
): Model<IWorkflowApprovalAuditDocument> {
  applyTenantIsolation(workflowApprovalSchema);
  return (
    mongoose.models.WorkflowApprovalAudit ||
    mongoose.model<IWorkflowApprovalAuditDocument>(
      'WorkflowApprovalAudit',
      workflowApprovalSchema,
      'workflow_approval_audits',
    )
  );
}
