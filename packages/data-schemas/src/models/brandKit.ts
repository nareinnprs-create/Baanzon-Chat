import { Model } from 'mongoose';
import type { IBrandKit } from '~/types/brandKit';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';
import brandKitSchema from '~/schema/brandKit';

export function createBrandKitModel(mongoose: typeof import('mongoose')): Model<IBrandKit> {
  applyTenantIsolation(brandKitSchema);
  return mongoose.models.BrandKit || mongoose.model<IBrandKit>('BrandKit', brandKitSchema);
}
