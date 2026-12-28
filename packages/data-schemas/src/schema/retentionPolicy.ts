import { Schema } from 'mongoose';
import type { IRetentionPolicy } from '~/types/enterprise';

const retentionPolicySchema: Schema<IRetentionPolicy> = new Schema<IRetentionPolicy>(
  {
    tenantId: { type: String, index: true },
    scope: { type: String, enum: ['workspace', 'user'], required: true },
    targetId: { type: String, required: true, trim: true, maxlength: 128 },
    conversationDays: { type: Number, min: 1, max: 3650, default: null },
    uploadDays: { type: Number, min: 1, max: 3650, default: null },
    auditDays: { type: Number, min: 1, max: 3650, default: null },
    memoryDays: { type: Number, min: 1, max: 3650, default: null },
    artifactDays: { type: Number, min: 1, max: 3650, default: null },
    workflowDays: { type: Number, min: 1, max: 3650, default: null },
    indiaRecordDays: { type: Number, min: 1, max: 3650, default: null },
    enabled: { type: Boolean, default: true, required: true },
    updatedBy: { type: String },
  },
  { timestamps: true },
);

retentionPolicySchema.index({ tenantId: 1, scope: 1, targetId: 1 }, { unique: true });
retentionPolicySchema.index({ tenantId: 1, enabled: 1 });

export default retentionPolicySchema;
