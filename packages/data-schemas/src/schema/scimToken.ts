import { Schema } from 'mongoose';
import type { IScimToken } from '~/types/enterprise';

const scimTokenSchema: Schema<IScimToken> = new Schema<IScimToken>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    tokenHash: { type: String, required: true, unique: true, index: true },
    tokenPrefix: { type: String, required: true, maxlength: 24 },
    tenantId: { type: String, index: true },
    createdBy: { type: String },
    lastUsedAt: { type: Date },
    revokedAt: { type: Date },
    expiresAt: { type: Date },
  },
  { timestamps: true },
);

scimTokenSchema.index({ tenantId: 1, createdAt: -1 });

export default scimTokenSchema;
