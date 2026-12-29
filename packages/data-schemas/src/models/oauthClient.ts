import type { Model } from 'mongoose';
import type { IOAuthClientDocument } from '~/types/oauthClient';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';
import oauthClientSchema from '~/schema/oauthClient';

export function createOAuthClientModel(
  mongoose: typeof import('mongoose'),
): Model<IOAuthClientDocument> {
  applyTenantIsolation(oauthClientSchema);
  return (
    mongoose.models.OAuthClient ||
    mongoose.model<IOAuthClientDocument>('OAuthClient', oauthClientSchema, 'oauthclients')
  );
}
