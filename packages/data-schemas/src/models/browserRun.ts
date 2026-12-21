import { Model } from 'mongoose';
import type { IBrowserRunDocument } from '~/types/browserRun';
import browserRunSchema from '~/schema/browserRun';

export function createBrowserRunModel(
  mongoose: typeof import('mongoose'),
): Model<IBrowserRunDocument> {
  return (
    mongoose.models.BrowserRun ||
    mongoose.model<IBrowserRunDocument>('BrowserRun', browserRunSchema, 'browser_runs')
  );
}
