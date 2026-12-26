import { apiBaseUrl, request } from 'librechat-data-provider';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export interface EnterpriseScimToken {
  id: string;
  name: string;
  tokenPrefix: string;
  tenantId?: string;
  createdBy?: string;
  createdAt?: string;
  lastUsedAt?: string;
  revokedAt?: string;
  expiresAt?: string;
}

export interface EnterpriseScimStatus {
  enabled: boolean;
  staticTokenConfigured: boolean;
  scimBasePath: string;
  tokenCount: number;
  tokens: EnterpriseScimToken[];
}

export interface EnterpriseAuditEntry {
  id: string;
  schemaVersion: number;
  category: string;
  action: string;
  outcome: string;
  severity: string;
  actor: { type: string; id?: string; name: string };
  target: { type: string; id?: string; name?: string };
  metadata?: Record<string, string | number | boolean | null>;
  context?: { ip?: string; requestId?: string; userAgent?: string };
  tenantId?: string;
  integrity: { seq: number; hash: string; prevHash: string };
  timestamp: string;
}

export interface EnterpriseAuditPage {
  entries: EnterpriseAuditEntry[];
  total: number;
  nextCursor: number | null;
}

export interface EnterpriseAuditFilters {
  actor?: string;
  action?: string;
  resourceType?: string;
  resource?: string;
  category?: string;
  outcome?: string;
  severity?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export interface EnterpriseAuditRetention {
  chainKey: string;
  totalEntries: number;
  oldestEntryAt?: string;
  newestEntryAt?: string;
  defaultAuditDays?: number;
  policies: Array<{
    id: string;
    scope: 'workspace' | 'user';
    targetId: string;
    auditDays: number | null;
    enabled: boolean;
  }>;
}

export interface EnterpriseRetentionPolicy {
  id: string;
  tenantId?: string;
  scope: 'workspace' | 'user';
  targetId: string;
  conversationDays: number | null;
  uploadDays: number | null;
  auditDays: number | null;
  enabled: boolean;
  updatedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface EnterpriseRetentionReport {
  dryRun: boolean;
  scope: 'workspace' | 'user';
  targetId: string;
  cutoffs: { conversations?: string; uploads?: string; audit?: string };
  counts: { conversations: number; messages: number; files: number; auditEntries: number };
  auditCheckpoint?: { throughSeq: number; prevHash: string };
}

export interface EnterpriseRetentionDefaults {
  conversationDays?: number;
  uploadDays?: number;
  auditDays?: number;
}

export interface EnterpriseDomain {
  id: string;
  domain: string;
  verificationToken: string;
  status: 'pending' | 'verified';
  verifiedAt?: string;
  lastCheckedAt?: string;
  lastError?: string;
  createdAt?: string;
  updatedAt?: string;
  dns: { recordName: string; value: string };
}

export interface EnterpriseComplianceExport {
  id: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  scope: 'user' | 'workspace';
  targetId: string;
  include: string[];
  counts?: Record<string, number>;
  error?: string;
  filename?: string;
  sizeBytes?: number;
  expiresAt?: string;
  completedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

const baseUrl = () => `${apiBaseUrl()}/api/admin/enterprise`;

function buildQuery(params: Record<string, unknown>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    query.set(key, String(value));
  }
  const suffix = query.toString();
  return suffix ? `?${suffix}` : '';
}

async function fetchBlob(url: string): Promise<Blob> {
  const response = await request.authenticatedFetch(url, { method: 'GET' });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body?.error) message = body.error;
    } catch {
      // ignore non-json error bodies
    }
    throw new Error(message);
  }
  return response.blob();
}

/* SCIM tokens */
export function getScimStatus(): Promise<EnterpriseScimStatus> {
  return request.get(`${baseUrl()}/scim/status`);
}

export function createScimToken(payload: {
  name: string;
}): Promise<{ token: string; scimToken: EnterpriseScimToken }> {
  return request.post(`${baseUrl()}/scim/tokens`, payload);
}

export function revokeScimToken(id: string): Promise<{ scimToken: EnterpriseScimToken }> {
  return request.delete(`${baseUrl()}/scim/tokens/${encodeURIComponent(id)}`);
}

export function useScimStatusQuery(enabled = true) {
  return useQuery<EnterpriseScimStatus>(['enterprise', 'scim', 'status'], () => getScimStatus(), {
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export function useCreateScimTokenMutation() {
  const queryClient = useQueryClient();
  return useMutation<{ token: string; scimToken: EnterpriseScimToken }, Error, { name: string }>(
    ['enterprise', 'scim', 'create'],
    (payload) => createScimToken(payload),
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['enterprise', 'scim', 'status']);
      },
    },
  );
}

export function useRevokeScimTokenMutation() {
  const queryClient = useQueryClient();
  return useMutation<{ scimToken: EnterpriseScimToken }, Error, string>(
    ['enterprise', 'scim', 'revoke'],
    (id) => revokeScimToken(id),
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['enterprise', 'scim', 'status']);
      },
    },
  );
}

/* Audit log */
export function getEnterpriseAuditLog(
  filters: EnterpriseAuditFilters,
): Promise<EnterpriseAuditPage> {
  return request.get(`${baseUrl()}/audit${buildQuery({ ...filters })}`);
}

export function getEnterpriseAuditRetention(): Promise<{ retention: EnterpriseAuditRetention }> {
  return request.get(`${baseUrl()}/audit/retention`);
}

export function downloadEnterpriseAuditExport(
  format: 'csv' | 'json',
  filters: EnterpriseAuditFilters,
): Promise<Blob> {
  return fetchBlob(`${baseUrl()}/audit/export.${format}${buildQuery({ ...filters })}`);
}

export function useEnterpriseAuditQuery(filters: EnterpriseAuditFilters, enabled = true) {
  return useQuery<EnterpriseAuditPage>(
    ['enterprise', 'audit', filters],
    () => getEnterpriseAuditLog(filters),
    {
      enabled,
      retry: false,
      refetchOnWindowFocus: false,
      keepPreviousData: true,
    },
  );
}

export function useEnterpriseAuditRetentionQuery(enabled = true) {
  return useQuery<{ retention: EnterpriseAuditRetention }>(
    ['enterprise', 'audit', 'retention'],
    () => getEnterpriseAuditRetention(),
    { enabled, retry: false, refetchOnWindowFocus: false },
  );
}

/* Retention policies */
export function listRetentionPolicies(): Promise<{
  policies: EnterpriseRetentionPolicy[];
  defaults: EnterpriseRetentionDefaults;
}> {
  return request.get(`${baseUrl()}/retention`);
}

export interface RetentionPolicyPayload {
  scope: 'workspace' | 'user';
  targetId: string;
  conversationDays: number | null;
  uploadDays: number | null;
  auditDays: number | null;
  enabled: boolean;
}

export function createRetentionPolicy(
  payload: RetentionPolicyPayload,
): Promise<{ policy: EnterpriseRetentionPolicy }> {
  return request.post(`${baseUrl()}/retention`, payload);
}

export function updateRetentionPolicy(
  id: string,
  patch: Partial<RetentionPolicyPayload>,
): Promise<{ policy: EnterpriseRetentionPolicy }> {
  return request.patch(`${baseUrl()}/retention/${encodeURIComponent(id)}`, patch);
}

export function deleteRetentionPolicy(id: string): Promise<{ policy: EnterpriseRetentionPolicy }> {
  return request.delete(`${baseUrl()}/retention/${encodeURIComponent(id)}`);
}

export function runRetentionPolicy(
  id: string,
  dryRun: boolean,
): Promise<{ report: EnterpriseRetentionReport }> {
  return request.post(`${baseUrl()}/retention/${encodeURIComponent(id)}/run`, { dryRun });
}

export function useRetentionPoliciesQuery(enabled = true) {
  return useQuery<{
    policies: EnterpriseRetentionPolicy[];
    defaults: EnterpriseRetentionDefaults;
  }>(['enterprise', 'retention'], () => listRetentionPolicies(), {
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export function useCreateRetentionPolicyMutation() {
  const queryClient = useQueryClient();
  return useMutation<{ policy: EnterpriseRetentionPolicy }, Error, RetentionPolicyPayload>(
    ['enterprise', 'retention', 'create'],
    (payload) => createRetentionPolicy(payload),
    {
      onSuccess: () => queryClient.invalidateQueries(['enterprise', 'retention']),
    },
  );
}

export function useUpdateRetentionPolicyMutation() {
  const queryClient = useQueryClient();
  return useMutation<
    { policy: EnterpriseRetentionPolicy },
    Error,
    { id: string; patch: Partial<RetentionPolicyPayload> }
  >(['enterprise', 'retention', 'update'], ({ id, patch }) => updateRetentionPolicy(id, patch), {
    onSuccess: () => queryClient.invalidateQueries(['enterprise', 'retention']),
  });
}

export function useDeleteRetentionPolicyMutation() {
  const queryClient = useQueryClient();
  return useMutation<{ policy: EnterpriseRetentionPolicy }, Error, string>(
    ['enterprise', 'retention', 'delete'],
    (id) => deleteRetentionPolicy(id),
    {
      onSuccess: () => queryClient.invalidateQueries(['enterprise', 'retention']),
    },
  );
}

export function useRunRetentionPolicyMutation() {
  return useMutation<{ report: EnterpriseRetentionReport }, Error, { id: string; dryRun: boolean }>(
    ['enterprise', 'retention', 'run'],
    ({ id, dryRun }) => runRetentionPolicy(id, dryRun),
  );
}

/* Domain verification */
export function listDomains(): Promise<{ domains: EnterpriseDomain[] }> {
  return request.get(`${baseUrl()}/domains`);
}

export function addDomain(domain: string): Promise<{ domain: EnterpriseDomain }> {
  return request.post(`${baseUrl()}/domains`, { domain });
}

export function verifyDomain(id: string): Promise<{
  domain: EnterpriseDomain;
  verified: boolean;
  expected: { recordName: string; value: string };
  error?: string;
}> {
  return request.post(`${baseUrl()}/domains/${encodeURIComponent(id)}/verify`, {});
}

export function removeDomain(id: string): Promise<{ domain: EnterpriseDomain }> {
  return request.delete(`${baseUrl()}/domains/${encodeURIComponent(id)}`);
}

export function useDomainsQuery(enabled = true) {
  return useQuery<{ domains: EnterpriseDomain[] }>(['enterprise', 'domains'], () => listDomains(), {
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export function useAddDomainMutation() {
  const queryClient = useQueryClient();
  return useMutation<{ domain: EnterpriseDomain }, Error, string>(
    ['enterprise', 'domains', 'add'],
    (domain) => addDomain(domain),
    {
      onSuccess: () => queryClient.invalidateQueries(['enterprise', 'domains']),
    },
  );
}

export function useVerifyDomainMutation() {
  const queryClient = useQueryClient();
  return useMutation<
    {
      domain: EnterpriseDomain;
      verified: boolean;
      expected: { recordName: string; value: string };
      error?: string;
    },
    Error,
    string
  >(['enterprise', 'domains', 'verify'], (id) => verifyDomain(id), {
    onSuccess: () => queryClient.invalidateQueries(['enterprise', 'domains']),
  });
}

export function useRemoveDomainMutation() {
  const queryClient = useQueryClient();
  return useMutation<{ domain: EnterpriseDomain }, Error, string>(
    ['enterprise', 'domains', 'remove'],
    (id) => removeDomain(id),
    {
      onSuccess: () => queryClient.invalidateQueries(['enterprise', 'domains']),
    },
  );
}

/* Compliance exports */
export function listComplianceExports(): Promise<{ exports: EnterpriseComplianceExport[] }> {
  return request.get(`${baseUrl()}/compliance-exports`);
}

export function createComplianceExport(payload: {
  scope: 'user' | 'workspace';
  targetId: string;
  include?: string[];
}): Promise<{ export: EnterpriseComplianceExport }> {
  return request.post(`${baseUrl()}/compliance-exports`, payload);
}

export function getComplianceExport(id: string): Promise<{ export: EnterpriseComplianceExport }> {
  return request.get(`${baseUrl()}/compliance-exports/${encodeURIComponent(id)}`);
}

export function downloadComplianceExport(id: string): Promise<Blob> {
  return fetchBlob(`${baseUrl()}/compliance-exports/${encodeURIComponent(id)}/download`);
}

export function useComplianceExportsQuery(enabled = true) {
  return useQuery<{ exports: EnterpriseComplianceExport[] }>(
    ['enterprise', 'compliance'],
    () => listComplianceExports(),
    {
      enabled,
      retry: false,
      refetchOnWindowFocus: false,
      refetchInterval: (data) =>
        data?.exports?.some((item) => item.status === 'pending' || item.status === 'processing')
          ? 3000
          : false,
    },
  );
}

export function useCreateComplianceExportMutation() {
  const queryClient = useQueryClient();
  return useMutation<
    { export: EnterpriseComplianceExport },
    Error,
    { scope: 'user' | 'workspace'; targetId: string; include?: string[] }
  >(['enterprise', 'compliance', 'create'], (payload) => createComplianceExport(payload), {
    onSuccess: () => queryClient.invalidateQueries(['enterprise', 'compliance']),
  });
}

/* Usage analytics rollup */
export interface AdminUsageRow {
  key: string;
  scope: 'user' | 'organization' | 'workspace';
  unit: string | null;
  total: number;
  count: number;
  lastRecordedAt: string | null;
}

export interface AdminUsageResponse {
  usage: AdminUsageRow[];
  totalRecords: number;
  from: string | null;
  to: string | null;
}

export interface AdminUsageFilters {
  from?: string;
  to?: string;
  key?: string;
  scope?: 'user' | 'organization' | 'workspace' | '';
}

export function getAdminUsage(filters: AdminUsageFilters = {}): Promise<AdminUsageResponse> {
  return request.get(`${apiBaseUrl()}/api/admin/usage${buildQuery({ ...filters })}`);
}

export function useAdminUsageQuery(filters: AdminUsageFilters = {}, enabled = true) {
  return useQuery<AdminUsageResponse>(['admin', 'usage', filters], () => getAdminUsage(filters), {
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

/* System status */
export interface AdminStatusConfig {
  registrationEnabled: boolean | null;
  emailLoginEnabled: boolean | null;
  upiConfigured: boolean;
  indiaEnforcementEnabled: boolean;
  enterpriseScimEnabled: boolean;
  enterpriseRetentionConfigured: boolean;
  langfuseConfigured: boolean;
  searchConfigured: boolean;
}

export interface AdminStatusResponse {
  status: 'ok' | 'degraded';
  time: string;
  uptimeSeconds: number;
  version: string | null;
  environment: string;
  dependencies: { database: 'ok' | 'down' };
  config: AdminStatusConfig;
}

export function getAdminStatus(): Promise<AdminStatusResponse> {
  return request.get(`${apiBaseUrl()}/api/admin/status`);
}

export function useAdminStatusQuery(enabled = true) {
  return useQuery<AdminStatusResponse>(['admin', 'status'], () => getAdminStatus(), {
    enabled,
    retry: false,
    refetchOnWindowFocus: false,
  });
}
