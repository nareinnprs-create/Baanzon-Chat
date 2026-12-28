import { Schema } from 'mongoose';
import type { IEnterprisePolicy } from '~/types/enterprise';

const enterprisePolicySchema: Schema<IEnterprisePolicy> = new Schema<IEnterprisePolicy>(
  {
    tenantId: { type: String, index: true },
    kind: { type: String, enum: ['ip_allowlist', 'data_residency'], required: true },
    scope: { type: String, enum: ['workspace', 'user'], required: true },
    targetId: { type: String, required: true, trim: true, maxlength: 128 },
    enabled: { type: Boolean, default: true, required: true },
    cidrs: { type: [String], default: undefined },
    residency: {
      type: {
        region: { type: String, required: true, trim: true, maxlength: 32 },
        storageRegion: { type: String, default: null, trim: true, maxlength: 64 },
        allowedProviders: { type: [String], default: undefined },
      },
      default: undefined,
    },
    updatedBy: { type: String },
  },
  { timestamps: true },
);

enterprisePolicySchema.index(
  { tenantId: 1, kind: 1, scope: 1, targetId: 1 },
  { unique: true },
);
enterprisePolicySchema.index({ tenantId: 1, kind: 1, enabled: 1 });

export default enterprisePolicySchema;
