import mongoose, { Schema } from 'mongoose';
import { ISession } from '~/types';

const sessionSchema: Schema<ISession> = new Schema({
  refreshTokenHash: {
    type: String,
    required: true,
  },
  expiration: {
    type: Date,
    required: true,
    expires: 0,
  },
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
  },
  tenantId: {
    type: String,
    index: true,
  },
  /** Session age and last activity; without these a session row carried no
   *  timestamp at all, so no report could tell a new device from a returning one. */
  createdAt: {
    type: Date,
    default: Date.now,
    immutable: true,
  },
  lastSeenAt: {
    type: Date,
    default: Date.now,
  },
});

sessionSchema.index({ user: 1, refreshTokenHash: 1 }, { unique: true });
/** Activity and retention queries scan by recency. */
sessionSchema.index({ lastSeenAt: -1 });

export default sessionSchema;
