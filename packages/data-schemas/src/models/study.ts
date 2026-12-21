import { Model } from 'mongoose';
import type { IStudySessionDocument, IStudySetDocument } from '~/types/study';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';
import { studySessionSchema, studySetSchema } from '~/schema/study';

export function createStudySetModel(mongoose: typeof import('mongoose')): Model<IStudySetDocument> {
  applyTenantIsolation(studySetSchema);
  return (
    mongoose.models.StudySet ||
    mongoose.model<IStudySetDocument>('StudySet', studySetSchema, 'study_sets')
  );
}

export function createStudySessionModel(
  mongoose: typeof import('mongoose'),
): Model<IStudySessionDocument> {
  applyTenantIsolation(studySessionSchema);
  return (
    mongoose.models.StudySession ||
    mongoose.model<IStudySessionDocument>('StudySession', studySessionSchema, 'study_sessions')
  );
}
