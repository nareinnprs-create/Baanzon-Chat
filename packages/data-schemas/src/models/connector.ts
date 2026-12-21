import { Model } from 'mongoose';
import type { IConnectorDocument } from '~/types/connector';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';
import connectorSchema from '~/schema/connector';

export function createConnectorModel(
  mongoose: typeof import('mongoose'),
): Model<IConnectorDocument> {
  applyTenantIsolation(connectorSchema);
  return (
    mongoose.models.Connector ||
    mongoose.model<IConnectorDocument>('Connector', connectorSchema, 'connectors')
  );
}
