import { Schema } from 'mongoose';
import type { IBrowserRunDocument } from '~/types/browserRun';
import { BROWSER_RUN_STATUSES } from '~/types/browserRun';

const browserRunSchema: Schema<IBrowserRunDocument> = new Schema<IBrowserRunDocument>(
  {
    userId: {
      type: String,
      required: true,
      index: true,
    },
    goal: {
      type: String,
      required: true,
    },
    startUrl: {
      type: String,
      default: null,
    },
    status: {
      type: String,
      enum: BROWSER_RUN_STATUSES,
      default: 'pending_approval',
      required: true,
    },
    /** Plan steps, per-step audit logs, results and screenshot paths as JSON. */
    steps: {
      type: Schema.Types.Mixed,
      default: [],
    },
    approvals: {
      type: Schema.Types.Mixed,
      default: [],
    },
    results: {
      type: Schema.Types.Mixed,
      default: null,
    },
    error: {
      type: String,
      default: null,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    finishedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

/** Runs are listed per user, newest first. */
browserRunSchema.index({ userId: 1, createdAt: -1, _id: -1 });
browserRunSchema.index({ userId: 1, status: 1, createdAt: -1 });

export default browserRunSchema;
