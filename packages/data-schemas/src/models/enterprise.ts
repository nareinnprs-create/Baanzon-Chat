import type { Model } from 'mongoose';
import type {
  IComplianceExport,
  IDomainVerification,
  IEnterprisePolicy,
  IRetentionPolicy,
  IScimToken,
} from '~/types/enterprise';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';
import domainVerificationSchema from '~/schema/domainVerification';
import complianceExportSchema from '~/schema/complianceExport';
import enterprisePolicySchema from '~/schema/enterprisePolicy';
import retentionPolicySchema from '~/schema/retentionPolicy';
import scimTokenSchema from '~/schema/scimToken';

/**
 * Registers the enterprise collections when the app's model factory has not
 * already done so. Keeping this lazy lets the methods work in tests and in
 * deployments that have not yet added the models to `createModels`.
 */
export function ensureEnterpriseModels(mongoose: typeof import('mongoose')): {
  ScimToken: Model<IScimToken>;
  RetentionPolicy: Model<IRetentionPolicy>;
  DomainVerification: Model<IDomainVerification>;
  ComplianceExport: Model<IComplianceExport>;
  EnterprisePolicy: Model<IEnterprisePolicy>;
} {
  if (!mongoose.models.ScimToken) {
    applyTenantIsolation(scimTokenSchema);
    mongoose.model<IScimToken>('ScimToken', scimTokenSchema);
  }
  if (!mongoose.models.RetentionPolicy) {
    applyTenantIsolation(retentionPolicySchema);
    mongoose.model<IRetentionPolicy>('RetentionPolicy', retentionPolicySchema);
  }
  if (!mongoose.models.DomainVerification) {
    applyTenantIsolation(domainVerificationSchema);
    mongoose.model<IDomainVerification>('DomainVerification', domainVerificationSchema);
  }
  if (!mongoose.models.ComplianceExport) {
    applyTenantIsolation(complianceExportSchema);
    mongoose.model<IComplianceExport>('ComplianceExport', complianceExportSchema);
  }
  if (!mongoose.models.EnterprisePolicy) {
    applyTenantIsolation(enterprisePolicySchema);
    mongoose.model<IEnterprisePolicy>('EnterprisePolicy', enterprisePolicySchema);
  }
  return {
    ScimToken: mongoose.models.ScimToken as Model<IScimToken>,
    RetentionPolicy: mongoose.models.RetentionPolicy as Model<IRetentionPolicy>,
    DomainVerification: mongoose.models.DomainVerification as Model<IDomainVerification>,
    ComplianceExport: mongoose.models.ComplianceExport as Model<IComplianceExport>,
    EnterprisePolicy: mongoose.models.EnterprisePolicy as Model<IEnterprisePolicy>,
  };
}
