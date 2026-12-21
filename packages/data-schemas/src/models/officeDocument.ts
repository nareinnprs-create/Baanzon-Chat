import { Model } from 'mongoose';
import type { IOfficeDocumentDocument } from '~/types/officeDocument';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';
import officeDocumentSchema from '~/schema/officeDocument';

export function createOfficeDocumentModel(
  mongoose: typeof import('mongoose'),
): Model<IOfficeDocumentDocument> {
  applyTenantIsolation(officeDocumentSchema);
  return (
    mongoose.models.OfficeDocument ||
    mongoose.model<IOfficeDocumentDocument>('OfficeDocument', officeDocumentSchema)
  );
}
