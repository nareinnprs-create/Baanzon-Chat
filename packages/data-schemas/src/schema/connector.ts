import { Schema } from 'mongoose';
import {
  CONNECTOR_PROVIDER_IDS,
  CONNECTOR_CONNECTION_STATUSES,
  MAX_CONNECTOR_ACCOUNT_EMAIL_LENGTH,
  MAX_CONNECTOR_ACCOUNT_LABEL_LENGTH,
  MAX_CONNECTOR_ERROR_LENGTH,
  type IConnectorDocument,
} from '~/types/connector';

const connectorSchema: Schema<IConnectorDocument> = new Schema<IConnectorDocument>(
  {
    user: {
      type: String,
      required: true,
      index: true,
    },
    provider: {
      type: String,
      enum: CONNECTOR_PROVIDER_IDS,
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: CONNECTOR_CONNECTION_STATUSES,
      default: 'connected',
    },
    encryptedAccessToken: {
      type: String,
      select: false,
      default: null,
    },
    encryptedRefreshToken: {
      type: String,
      select: false,
      default: null,
    },
    tokenType: {
      type: String,
      default: 'Bearer',
    },
    scopes: {
      type: [String],
      default: [],
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    accountLabel: {
      type: String,
      default: null,
      maxlength: MAX_CONNECTOR_ACCOUNT_LABEL_LENGTH,
    },
    accountEmail: {
      type: String,
      default: null,
      maxlength: MAX_CONNECTOR_ACCOUNT_EMAIL_LENGTH,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
    lastUsedAt: {
      type: Date,
      default: null,
    },
    lastError: {
      type: String,
      default: null,
      maxlength: MAX_CONNECTOR_ERROR_LENGTH,
    },
    connectedAt: {
      type: Date,
      default: Date.now,
    },
    tenantId: {
      type: String,
      index: true,
    },
  },
  { timestamps: true },
);

connectorSchema.index({ user: 1, provider: 1 }, { unique: true });
connectorSchema.index({ user: 1, updatedAt: -1 });

export default connectorSchema;
