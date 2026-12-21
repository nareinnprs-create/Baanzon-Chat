import { Model } from 'mongoose';
import type {
  ITaskDocument,
  IDailyBriefDocument,
  IDailyBriefPreferenceDocument,
} from '~/types/task';
import taskSchema, { dailyBriefSchema, dailyBriefPreferenceSchema } from '~/schema/task';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';

export function createTaskModel(mongoose: typeof import('mongoose')): Model<ITaskDocument> {
  applyTenantIsolation(taskSchema);
  return mongoose.models.Task || mongoose.model<ITaskDocument>('Task', taskSchema, 'tasks');
}

export function createDailyBriefModel(
  mongoose: typeof import('mongoose'),
): Model<IDailyBriefDocument> {
  applyTenantIsolation(dailyBriefSchema);
  return (
    mongoose.models.DailyBrief ||
    mongoose.model<IDailyBriefDocument>('DailyBrief', dailyBriefSchema, 'dailybriefs')
  );
}

export function createDailyBriefPreferenceModel(
  mongoose: typeof import('mongoose'),
): Model<IDailyBriefPreferenceDocument> {
  applyTenantIsolation(dailyBriefPreferenceSchema);
  return (
    mongoose.models.DailyBriefPreference ||
    mongoose.model<IDailyBriefPreferenceDocument>(
      'DailyBriefPreference',
      dailyBriefPreferenceSchema,
      'dailybriefpreferences',
    )
  );
}
