import { Schema } from 'mongoose';
import type { IComplianceExport } from '~/types/enterprise';
import { COMPLIANCE_EXPORT_SECTIONS } from '~/types/enterprise';

const complianceExportSchema: Schema<IComplianceExport> = new Schema<IComplianceExport>(
  {
    tenantId: { type: String, index: true },
    requestedBy: { type: String },
    status: {
      type: String,
      enum: ['pending', 'processing', 'completed', 'failed'],
      default: 'pending',
      required: true,
    },
    scope: { type: String, enum: ['user', 'workspace'], required: true },
    targetId: { type: String, required: true, trim: true, maxlength: 128 },
    include: {
      type: [{ type: String, enum: [...COMPLIANCE_EXPORT_SECTIONS] }],
      default: [...COMPLIANCE_EXPORT_SECTIONS],
    },
    counts: { type: Schema.Types.Mixed },
    error: { type: String, maxlength: 1000 },
    filename: { type: String, maxlength: 256 },
    sizeBytes: { type: Number },
    data: { type: Buffer, select: false },
    expiresAt: { type: Date },
    completedAt: { type: Date },
  },
  { timestamps: true },
);

complianceExportSchema.index({ tenantId: 1, createdAt: -1 });
complianceExportSchema.index({ status: 1, expiresAt: 1 });

export default complianceExportSchema;
