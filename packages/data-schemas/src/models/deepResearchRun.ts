import { Model } from 'mongoose';
import type { IDeepResearchRunDocument } from '~/types/deepResearchRun';
import deepResearchRunSchema from '~/schema/deepResearchRun';

export function createDeepResearchRunModel(
  mongoose: typeof import('mongoose'),
): Model<IDeepResearchRunDocument> {
  return (
    mongoose.models.DeepResearchRun ||
    mongoose.model<IDeepResearchRunDocument>(
      'DeepResearchRun',
      deepResearchRunSchema,
      'deep_research_runs',
    )
  );
}
