import type { Document, Types } from 'mongoose';

/* ── SCIM tokens ────────────────────────────────────────────────────── */

export interface ScimToken {
  id: string;
  name: string;
  tokenPrefix: string;
  tenantId?: string;
  createdBy?: string;
  createdAt?: Date;
  lastUsedAt?: Date;
  revokedAt?: Date;
  expiresAt?: Date;
}

export interface ScimTokenRecord extends ScimToken {
  tokenHash: string;
}

export interface IScimToken extends Omit<ScimTokenRecord, 'id'>, Document {
  _id: Types.ObjectId;
}

export interface CreateScimTokenInput {
  name: string;
  tokenHash: string;
  tokenPrefix: string;
  tenantId?: string;
  createdBy?: string;
  expiresAt?: Date;
}

export interface ScimFilter {
  attribute: string;
  operator: 'eq' | 'co';
  value: string;
}

export interface ScimListOptions {
  filter?: ScimFilter;
  startIndex: number;
  count: number;
}

export interface ScimUserRecord {
  id: string;
  externalId?: string;
  userName: string;
  email?: string;
  username?: string;
  name?: string;
  role?: string;
  provider?: string;
  active: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ScimUserInput {
  userName: string;
  externalId?: string;
  email?: string;
  name?: string;
  username?: string;
  role?: string;
  active?: boolean;
}

export interface ScimGroupRecord {
  id: string;
  externalId?: string;
  displayName: string;
  description?: string;
  memberIds: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface ScimGroupInput {
  displayName: string;
  externalId?: string;
  description?: string;
  memberIds?: string[];
}

/* ── Retention policies ─────────────────────────────────────────────── */

export type RetentionScope = 'workspace' | 'user';

export interface RetentionPolicy {
  id: string;
  tenantId?: string;
  scope: RetentionScope;
  targetId: string;
  conversationDays: number | null;
  uploadDays: number | null;
  auditDays: number | null;
  /** Optional extended-retention windows (absent on older policy documents). */
  memoryDays?: number | null;
  artifactDays?: number | null;
  workflowDays?: number | null;
  indiaRecordDays?: number | null;
  enabled: boolean;
  updatedBy?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IRetentionPolicy extends Omit<RetentionPolicy, 'id'>, Document {
  _id: Types.ObjectId;
}

export interface CreateRetentionPolicyInput {
  scope: RetentionScope;
  targetId: string;
  conversationDays?: number | null;
  uploadDays?: number | null;
  auditDays?: number | null;
  memoryDays?: number | null;
  artifactDays?: number | null;
  workflowDays?: number | null;
  indiaRecordDays?: number | null;
  enabled?: boolean;
  updatedBy?: string;
  tenantId?: string;
}

export interface UpdateRetentionPolicyInput {
  conversationDays?: number | null;
  uploadDays?: number | null;
  auditDays?: number | null;
  memoryDays?: number | null;
  artifactDays?: number | null;
  workflowDays?: number | null;
  indiaRecordDays?: number | null;
  enabled?: boolean;
  updatedBy?: string;
}

export interface RunRetentionPurgeInput {
  scope: RetentionScope;
  targetId: string;
  conversationDays?: number | null;
  uploadDays?: number | null;
  auditDays?: number | null;
  memoryDays?: number | null;
  artifactDays?: number | null;
  workflowDays?: number | null;
  indiaRecordDays?: number | null;
  dryRun?: boolean;
  now?: Date;
  /**
   * Optional Meili cleanup hook: receives purged conversation IDs and returns
   * how many search documents were removed. Supplied by the API layer because
   * the search client lives outside data-schemas.
   */
  meiliDelete?: (conversationIds: string[]) => Promise<number>;
}

export interface RetentionPurgeReport {
  dryRun: boolean;
  scope: RetentionScope;
  targetId: string;
  cutoffs: {
    conversations?: string;
    uploads?: string;
    audit?: string;
    memories?: string;
    artifacts?: string;
    workflows?: string;
    indiaRecords?: string;
  };
  counts: {
    conversations: number;
    messages: number;
    files: number;
    auditEntries: number;
    memories: number;
    artifacts: number;
    workflows: number;
    indiaRecords: number;
    meiliDocuments: number;
  };
  auditCheckpoint?: {
    throughSeq: number;
    prevHash: string;
  };
}

/* ── Domain verification ────────────────────────────────────────────── */

export type DomainVerificationStatus = 'pending' | 'verified';

export interface DomainVerification {
  id: string;
  tenantId?: string;
  domain: string;
  verificationToken: string;
  status: DomainVerificationStatus;
  verifiedAt?: Date;
  lastCheckedAt?: Date;
  lastError?: string;
  createdBy?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IDomainVerification extends Omit<DomainVerification, 'id'>, Document {
  _id: Types.ObjectId;
}

export interface CreateDomainVerificationInput {
  domain: string;
  verificationToken: string;
  tenantId?: string;
  createdBy?: string;
}

export interface SetDomainVerificationResultInput {
  verified: boolean;
  checkedAt?: Date;
  error?: string;
}

/* ── Compliance exports ─────────────────────────────────────────────── */

export type ComplianceExportStatus = 'pending' | 'processing' | 'completed' | 'failed';
export type ComplianceExportScope = 'user' | 'workspace';
export type ComplianceExportSection = 'conversations' | 'files' | 'audit' | 'settings';

export const COMPLIANCE_EXPORT_SECTIONS: readonly ComplianceExportSection[] = [
  'conversations',
  'files',
  'audit',
  'settings',
];

export interface ComplianceExport {
  id: string;
  tenantId?: string;
  requestedBy?: string;
  status: ComplianceExportStatus;
  scope: ComplianceExportScope;
  targetId: string;
  include: ComplianceExportSection[];
  counts?: Record<string, number>;
  error?: string;
  filename?: string;
  sizeBytes?: number;
  expiresAt?: Date;
  completedAt?: Date;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IComplianceExport extends Omit<ComplianceExport, 'id'>, Document {
  _id: Types.ObjectId;
  data?: Buffer;
}

export interface CreateComplianceExportInput {
  tenantId?: string;
  requestedBy?: string;
  scope: ComplianceExportScope;
  targetId: string;
  include?: ComplianceExportSection[];
}

export interface ComplianceExportCollectedData {
  generatedAt: string;
  scope: ComplianceExportScope;
  targetId: string;
  users: Array<Record<string, unknown>>;
  conversations: Array<Record<string, unknown>>;
  messages: Array<Record<string, unknown>>;
  files: Array<Record<string, unknown>>;
  audit: Array<Record<string, unknown>>;
  settings: Record<string, unknown>;
}

export interface ComplianceExportDataOptions {
  tenantId?: string;
  scope: ComplianceExportScope;
  targetId: string;
  include?: ComplianceExportSection[];
  maxAuditRows?: number;
}

/* ── Enterprise audit filters ───────────────────────────────────────── */

export interface EnterpriseAuditFilters {
  search?: string;
  category?: string[];
  action?: string[];
  outcome?: string[];
  severity?: string[];
  actorType?: string;
  actorId?: string;
  actorQuery?: string;
  targetType?: string;
  targetId?: string;
  targetQuery?: string;
  capability?: string;
  from?: Date;
  to?: Date;
  offset?: number;
  limit?: number;
  cursor?: number;
}

export interface EnterpriseAuditRetention {
  chainKey: string;
  totalEntries: number;
  oldestEntryAt?: string;
  newestEntryAt?: string;
  defaultAuditDays?: number;
  policies: Array<{
    id: string;
    scope: RetentionScope;
    targetId: string;
    auditDays: number | null;
    enabled: boolean;
  }>;
}

/* Enterprise policies: IP allowlist and data residency */

export type EnterprisePolicyKind = 'ip_allowlist' | 'data_residency';
export type EnterprisePolicyScope = 'workspace' | 'user';

export interface DataResidencyConstraintRecord {
  region: string;
  storageRegion?: string | null;
  allowedProviders?: string[];
}

export interface EnterprisePolicy {
  id: string;
  tenantId?: string;
  kind: EnterprisePolicyKind;
  scope: EnterprisePolicyScope;
  targetId: string;
  enabled: boolean;
  cidrs?: string[];
  residency?: DataResidencyConstraintRecord;
  updatedBy?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface IEnterprisePolicy extends Omit<EnterprisePolicy, 'id'>, Document {
  _id: Types.ObjectId;
}

export interface UpsertEnterprisePolicyInput {
  kind: EnterprisePolicyKind;
  scope: EnterprisePolicyScope;
  targetId: string;
  enabled?: boolean;
  cidrs?: string[];
  residency?: DataResidencyConstraintRecord;
  updatedBy?: string;
  tenantId?: string;
}
