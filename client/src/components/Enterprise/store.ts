import { atom } from 'jotai';
import type { EnterpriseAuditFilters } from '~/data-provider/Enterprise';

export type EnterpriseTab =
  | 'scim'
  | 'audit'
  | 'retention'
  | 'domains'
  | 'compliance'
  | 'usage'
  | 'status'
  | 'ip-allowlist'
  | 'residency';

export const enterpriseTabAtom = atom<EnterpriseTab>('scim');

export const defaultAuditFilters: EnterpriseAuditFilters = {
  actor: '',
  action: '',
  resourceType: '',
  resource: '',
  from: '',
  to: '',
  limit: 25,
  offset: 0,
};

export const auditFiltersAtom = atom<EnterpriseAuditFilters>(defaultAuditFilters);
