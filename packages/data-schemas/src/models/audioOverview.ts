import { Model } from 'mongoose';
import type { IAudioOverviewDocument } from '~/types/audioOverview';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';
import audioOverviewSchema from '~/schema/audioOverview';

export function createAudioOverviewModel(
  mongoose: typeof import('mongoose'),
): Model<IAudioOverviewDocument> {
  applyTenantIsolation(audioOverviewSchema);
  return (
    mongoose.models.AudioOverview ||
    mongoose.model<IAudioOverviewDocument>('AudioOverview', audioOverviewSchema, 'audio_overviews')
  );
}
