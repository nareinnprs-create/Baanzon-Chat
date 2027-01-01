import { Schema } from 'mongoose';
import type { IDeepResearchRunDocument } from '~/types/deepResearchRun';

const deepResearchRunSchema: Schema<IDeepResearchRunDocument> =
  new Schema<IDeepResearchRunDocument>(
    {
      user: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true,
      },
      topic: {
        type: String,
        required: true,
        trim: true,
        maxlength: 500,
      },
      templateId: {
        type: String,
        trim: true,
        maxlength: 40,
      },
      scope: {
        type: Schema.Types.Mixed,
        default: undefined,
      },
      status: {
        type: String,
        required: true,
        trim: true,
        maxlength: 40,
        default: 'saved',
      },
      plan: {
        type: Schema.Types.Mixed,
        default: undefined,
      },
      report: {
        type: Schema.Types.Mixed,
        default: undefined,
      },
      stepCursor: {
        type: Schema.Types.Mixed,
        default: undefined,
      },
    },
    { timestamps: true, minimize: false },
  );

deepResearchRunSchema.index({ user: 1, updatedAt: -1, _id: -1 });

export default deepResearchRunSchema;
