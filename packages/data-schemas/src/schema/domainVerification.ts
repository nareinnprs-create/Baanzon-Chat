import { Schema } from 'mongoose';
import type { IDomainVerification } from '~/types/enterprise';

const domainVerificationSchema: Schema<IDomainVerification> = new Schema<IDomainVerification>(
  {
    tenantId: { type: String, index: true },
    domain: { type: String, required: true, trim: true, lowercase: true, maxlength: 253 },
    verificationToken: { type: String, required: true, maxlength: 128 },
    status: { type: String, enum: ['pending', 'verified'], default: 'pending', required: true },
    verifiedAt: { type: Date },
    lastCheckedAt: { type: Date },
    lastError: { type: String, maxlength: 500 },
    createdBy: { type: String },
  },
  { timestamps: true },
);

domainVerificationSchema.index({ tenantId: 1, domain: 1 }, { unique: true });
domainVerificationSchema.index({ tenantId: 1, status: 1 });

export default domainVerificationSchema;
