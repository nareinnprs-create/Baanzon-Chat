import { Schema } from 'mongoose';
import type { IOAuthClientDocument } from '~/types/oauthClient';

const oauthClientSchema: Schema<IOAuthClientDocument> = new Schema<IOAuthClientDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    clientId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    secretHash: {
      type: String,
      required: true,
      select: false,
    },
    secretPrefix: {
      type: String,
      required: true,
    },
    scopes: {
      type: [String],
      default: [],
    },
    redirectUris: {
      type: [String],
      default: [],
    },
    revokedAt: {
      type: Date,
    },
    lastUsedAt: {
      type: Date,
    },
    tenantId: {
      type: String,
      index: true,
    },
  },
  { timestamps: true },
);

oauthClientSchema.index({ userId: 1, createdAt: -1 });

export default oauthClientSchema;
