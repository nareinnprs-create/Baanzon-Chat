import { apiBaseUrl } from 'librechat-data-provider';

export class AdminApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
    this.code = code;
  }
}

export function isEndpointUnavailable(error: unknown): boolean {
  return (
    error instanceof AdminApiError &&
    (error.status === 404 || error.status === 405 || error.status === 501)
  );
}

async function adminRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init.body != null ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (response.status === 204) {
    return undefined as T;
  }
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) {
    const body = data as { error?: string; message?: string; code?: string } | null;
    throw new AdminApiError(
      body?.error ?? body?.message ?? `Request failed (${response.status})`,
      response.status,
      body?.code,
    );
  }
  return data as T;
}

/* Capability grants (role principal is the only backend-supported type today) */

export interface AdminGrant {
  _id?: string;
  id?: string;
  principalType: string;
  principalId: string;
  capability: string;
  tenantId?: string;
  grantedBy?: string;
  grantedAt?: string;
}

export async function listRoleGrants(role: string): Promise<AdminGrant[]> {
  const data = await adminRequest<{ grants?: AdminGrant[] }>(
    `/api/admin/grants/ROLE/${encodeURIComponent(role)}`,
  );
  return data.grants ?? [];
}

export async function assignRoleGrant(role: string, capability: string): Promise<AdminGrant> {
  const data = await adminRequest<{ grant: AdminGrant }>('/api/admin/grants', {
    method: 'POST',
    body: JSON.stringify({ principalType: 'ROLE', principalId: role, capability }),
  });
  return data.grant;
}

export async function revokeRoleGrant(role: string, capability: string): Promise<void> {
  await adminRequest(
    `/api/admin/grants/ROLE/${encodeURIComponent(role)}/${encodeURIComponent(capability)}`,
    { method: 'DELETE' },
  );
}

/* Roles */

export async function updateAdminRole(
  name: string,
  patch: { name?: string; description?: string },
): Promise<{ name: string; description?: string }> {
  const data = await adminRequest<{ role: { name: string; description?: string } }>(
    `/api/admin/roles/${encodeURIComponent(name)}`,
    { method: 'PATCH', body: JSON.stringify(patch) },
  );
  return data.role;
}

export async function createAdminRole(payload: {
  name: string;
  description?: string;
}): Promise<{ name: string; description?: string }> {
  const data = await adminRequest<{ role: { name: string; description?: string } }>(
    '/api/admin/roles',
    { method: 'POST', body: JSON.stringify(payload) },
  );
  return data.role;
}

export async function deleteAdminRole(name: string): Promise<void> {
  await adminRequest(`/api/admin/roles/${encodeURIComponent(name)}`, { method: 'DELETE' });
}

export async function addRoleMember(role: string, userId: string): Promise<void> {
  await adminRequest(`/api/admin/roles/${encodeURIComponent(role)}/members`, {
    method: 'POST',
    body: JSON.stringify({ userId }),
  });
}

export async function removeRoleMember(role: string, userId: string): Promise<void> {
  await adminRequest(
    `/api/admin/roles/${encodeURIComponent(role)}/members/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  );
}

/* Organization memberships */

export interface OrgMember {
  id?: string;
  organizationId: string;
  userId: string;
  role: 'owner' | 'admin' | 'member' | 'viewer' | string;
  status: 'active' | 'invited' | 'suspended' | string;
  invitedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export async function listOrganizationMembers(organizationId: string): Promise<OrgMember[]> {
  const data = await adminRequest<{ members?: OrgMember[] }>(
    `/api/organizations/${encodeURIComponent(organizationId)}/members`,
  );
  return data.members ?? [];
}

export async function addOrganizationMember(
  organizationId: string,
  payload: { userId: string; role?: string; status?: string },
): Promise<OrgMember> {
  return adminRequest<OrgMember>(
    `/api/organizations/${encodeURIComponent(organizationId)}/members`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export async function updateOrganizationMember(
  organizationId: string,
  userId: string,
  payload: { role?: string; status?: string },
): Promise<OrgMember> {
  return adminRequest<OrgMember>(
    `/api/organizations/${encodeURIComponent(organizationId)}/members/${encodeURIComponent(userId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
  );
}

export async function removeOrganizationMember(
  organizationId: string,
  userId: string,
): Promise<void> {
  await adminRequest(
    `/api/organizations/${encodeURIComponent(organizationId)}/members/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  );
}

/* Users */

export interface AdminUserDetail {
  id?: string;
  _id?: string;
  name?: string;
  username?: string;
  email?: string;
  role?: string;
  provider?: string;
  active?: boolean;
  suspended?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export function getUserDetail(userId: string): Promise<AdminUserDetail> {
  return adminRequest<AdminUserDetail>(`/api/admin/users/${encodeURIComponent(userId)}`);
}

export async function updateUser(
  userId: string,
  patch: { role?: string; active?: boolean; banned?: boolean; status?: string },
): Promise<AdminUserDetail> {
  const data = await adminRequest<{ user?: AdminUserDetail } & AdminUserDetail>(
    `/api/admin/users/${encodeURIComponent(userId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  );
  const user = data.user ?? data;
  return {
    ...user,
    suspended: user.active != null ? !user.active : user.suspended,
  };
}

/* Organization invites & access map */

export async function inviteOrganizationMember(
  organizationId: string,
  payload: { email: string; role?: string },
): Promise<OrgMember> {
  return adminRequest<OrgMember>(
    `/api/organizations/${encodeURIComponent(organizationId)}/invites`,
    { method: 'POST', body: JSON.stringify(payload) },
  );
}

export async function acceptOrganizationInvite(organizationId: string): Promise<OrgMember> {
  return adminRequest<OrgMember>(
    `/api/organizations/${encodeURIComponent(organizationId)}/accept`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export interface OrgAccessMap {
  organizationId: string;
  role: string;
  roles: Record<
    string,
    {
      workspaceRole: string;
      seats: number;
      canManageMembers: boolean;
      canManageBilling: boolean;
      canManageOrganization: boolean;
      canCreateWorkspaces: boolean;
    }
  >;
  seatCount: number;
}

export function getOrganizationAccessMap(organizationId: string): Promise<OrgAccessMap> {
  return adminRequest<OrgAccessMap>(
    `/api/organizations/${encodeURIComponent(organizationId)}/access-map`,
  );
}

/* Enterprise SSO config & role mapping */

export interface SsoConfig {
  providers: Array<{ id: string; enabled: boolean }>;
  roleMapping: {
    defaultRole: string;
    mappings: Record<string, string>;
    updatedBy?: string;
    updatedAt?: string;
  };
  externalIdpBoundary?: string;
}

export function getSsoConfig(): Promise<SsoConfig> {
  return adminRequest<SsoConfig>('/api/admin/enterprise/sso');
}

export async function setSsoRoleMapping(payload: {
  defaultRole: string;
  mappings: Record<string, string>;
}): Promise<SsoConfig['roleMapping']> {
  const data = await adminRequest<{ roleMapping: SsoConfig['roleMapping'] }>(
    '/api/admin/enterprise/sso/role-mapping',
    { method: 'PUT', body: JSON.stringify(payload) },
  );
  return data.roleMapping;
}

export async function deleteUser(userId: string): Promise<void> {
  await adminRequest(`/api/admin/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
}

/* Admin India billing (UPI plans, subscriptions, renewals, refunds, invoices) */

export interface IndiaBillingPlan {
  id: string;
  name?: string;
  title?: string;
  priceInr?: number;
  amountInr?: number;
  period?: string;
  credits?: number;
  audience?: string;
}

export interface IndiaBillingSubscription {
  id: string;
  planId: string;
  planName?: string;
  status: string;
  nextRenewalAt?: string;
  lastRenewedAt?: string | null;
  renewalCount?: number;
  dunningAttempts?: number;
  lastFailureReason?: string | null;
}

export interface IndiaBillingTransaction {
  id?: string;
  _id?: string;
  planId?: string;
  planName?: string;
  amountInr?: number;
  status?: string;
  purpose?: string;
  createdAt?: string;
}

export interface IndiaBillingInvoice {
  id?: string;
  invoiceNumber: string;
  date: string;
  planId: string;
  planName: string;
  amountInr: number;
  grandTotalInr?: number;
  totalGstInr?: number;
  status?: string;
}

export interface IndiaRenewalRunResult {
  ok: boolean;
  processed: number;
  renewedCount: number;
  failedCount: number;
  renewed?: unknown[];
  failed?: unknown[];
}

export interface IndiaRefundResult {
  ok: boolean;
  idempotent?: boolean;
  payment?: { id?: string; status?: string };
  revokedGrantIds?: string[];
  reversedReferralIds?: string[];
  balance?: number;
}

const indiaBilling = (path: string, userId?: string) =>
  `/api/india/payments${path}${userId ? `?userId=${encodeURIComponent(userId)}` : ''}`;

export function listIndiaPlans(): Promise<{ plans: IndiaBillingPlan[] }> {
  return adminRequest(indiaBilling('/plans'));
}

export function listIndiaTransactions(
  userId?: string,
): Promise<{ transactions: IndiaBillingTransaction[] }> {
  return adminRequest(indiaBilling('/transactions', userId));
}

export function listIndiaSubscriptions(
  userId?: string,
): Promise<{ subscriptions: IndiaBillingSubscription[] }> {
  return adminRequest(indiaBilling('/subscriptions', userId));
}

export function enrollIndiaSubscription(
  planId: string,
  userId?: string,
): Promise<{ subscription: IndiaBillingSubscription }> {
  return adminRequest(indiaBilling('/subscriptions'), {
    method: 'POST',
    body: JSON.stringify({ planId, ...(userId ? { userId } : {}) }),
  });
}

export function cancelIndiaSubscription(
  id: string,
): Promise<{ subscription: IndiaBillingSubscription }> {
  return adminRequest(indiaBilling(`/subscriptions/${encodeURIComponent(id)}/cancel`), {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function runIndiaRenewals(
  maxAttempts?: number,
  userId?: string,
): Promise<IndiaRenewalRunResult> {
  return adminRequest(indiaBilling('/renewals/run'), {
    method: 'POST',
    body: JSON.stringify({
      ...(maxAttempts != null ? { maxAttempts } : {}),
      ...(userId ? { userId } : {}),
    }),
  });
}

export function refundIndiaPayment(
  paymentId: string,
  reason?: string,
  userId?: string,
): Promise<IndiaRefundResult> {
  return adminRequest(indiaBilling('/refunds'), {
    method: 'POST',
    body: JSON.stringify({
      paymentId,
      ...(reason ? { reason } : {}),
      ...(userId ? { userId } : {}),
    }),
  });
}

export function reverseIndiaGrant(
  grantId: string,
  reason?: string,
  userId?: string,
): Promise<unknown> {
  return adminRequest(indiaBilling(`/grants/${encodeURIComponent(grantId)}/reverse`), {
    method: 'POST',
    body: JSON.stringify({
      ...(reason ? { reason } : {}),
      ...(userId ? { userId } : {}),
    }),
  });
}

export function listIndiaInvoices(userId?: string): Promise<{ invoices: IndiaBillingInvoice[] }> {
  return adminRequest(indiaBilling('/subscriptions/invoices', userId));
}

/* Admin telemetry */

export interface AdminTelemetryEvent {
  id: string;
  occurredAt: string;
  userId: string;
  module: string;
  action: string;
  outcome: string;
  model?: string;
  lane?: string;
  tier?: string;
  latencyMs?: number;
  tokensIn?: number;
  tokensOut?: number;
  costUnits?: number;
  errorCode?: string;
  contentSealed: true;
}

export interface AdminTelemetryFilters {
  limit?: number;
  offset?: number;
  userId?: string;
  module?: string;
  outcome?: string;
  from?: string;
  to?: string;
}

export interface AdminTelemetryListResponse {
  events: AdminTelemetryEvent[];
  hasMore: boolean;
  limit: number;
  offset: number;
}

function telemetryQuery(filters: AdminTelemetryFilters): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === null || value === '') continue;
    query.set(key, String(value));
  }
  const suffix = query.toString();
  return suffix ? `?${suffix}` : '';
}

export function listAdminTelemetry(
  filters: AdminTelemetryFilters = {},
): Promise<AdminTelemetryListResponse> {
  return adminRequest(`/api/admin/telemetry${telemetryQuery(filters)}`);
}

export function revealAdminTelemetry(
  id: string,
): Promise<{ id: string; summary: AdminTelemetryEvent; content: unknown }> {
  return adminRequest(`/api/admin/telemetry/${encodeURIComponent(id)}/reveal`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function runAdminTelemetryRetention(): Promise<Record<string, unknown>> {
  return adminRequest('/api/admin/telemetry/retention/run', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

/* Admin skill sync */

export interface AdminSkillSyncCredential {
  provider: 'github';
  credentialKey: string;
  credentialPresent: boolean;
  tokenFingerprint?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminSkillSyncSource {
  provider: 'github';
  sourceId: string;
  tenantId?: string;
  status: 'idle' | 'running' | 'succeeded' | 'partial' | 'failed' | 'skipped';
  credentialKey?: string;
  credentialPresent: boolean;
  owner?: string;
  repo?: string;
  ref?: string;
  paths?: string[];
  startedAt?: string;
  finishedAt?: string;
  lastSuccessAt?: string;
  lastFailureAt?: string;
  errorCode?: string;
  errorMessage?: string;
  syncedSkillCount: number;
  syncedFileCount: number;
  deletedSkillCount: number;
  deletedFileCount: number;
  skippedSkillCount: number;
  skippedFileCount: number;
  updatedAt?: string;
  createdAt?: string;
}

export interface AdminSkillSyncStatus {
  enabled: boolean;
  intervalMinutes: number;
  runOnStartup: boolean;
  sources: AdminSkillSyncSource[];
  credentials: AdminSkillSyncCredential[];
  fineGrainedTokenRecommendation?: string;
}

export interface AdminSkillSyncRunResult {
  status: 'started' | 'skipped' | 'completed' | 'failed';
  message?: string;
  sources?: AdminSkillSyncSource[];
}

export function getAdminSkillSyncStatus(): Promise<AdminSkillSyncStatus> {
  return adminRequest('/api/admin/skills/sync/status');
}

export function runAdminSkillSync(): Promise<AdminSkillSyncRunResult> {
  return adminRequest('/api/admin/skills/sync/run', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function setAdminSkillSyncCredential(
  credentialKey: string,
  token: string,
): Promise<AdminSkillSyncCredential> {
  return adminRequest(`/api/admin/skills/sync/credentials/${encodeURIComponent(credentialKey)}`, {
    method: 'PUT',
    body: JSON.stringify({ token }),
  });
}

export function deleteAdminSkillSyncCredential(
  credentialKey: string,
): Promise<{ credentialKey: string; deleted: boolean }> {
  return adminRequest(`/api/admin/skills/sync/credentials/${encodeURIComponent(credentialKey)}`, {
    method: 'DELETE',
  });
}

/* Admin code environments */

export interface AdminCodeEnvironment {
  resourceId: string;
  id: string;
  name: string;
  type: 'managed' | 'attached';
  canEdit?: boolean;
  canDelete?: boolean;
}

export interface AdminCodeEnvironmentsResponse {
  environments: AdminCodeEnvironment[];
  controlPlanes?: Array<{ id: string; name: string }>;
}

export interface AdminCodeEnvironmentPairing {
  environmentId: string;
  workerId: string;
  code: string;
  expiresAt: string;
}

export interface AdminCodeEnvironmentRevocation {
  environmentId: string;
  workerId: string;
  revoked: true;
}

export function listAdminCodeEnvironments(): Promise<AdminCodeEnvironmentsResponse> {
  return adminRequest('/api/code-environments');
}

export function createAdminCodeEnvironmentPairing(
  environmentId: string,
): Promise<AdminCodeEnvironmentPairing> {
  return adminRequest(
    `/api/admin/code-environments/${encodeURIComponent(environmentId)}/pairings`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export function revokeAdminCodeEnvironmentWorker(
  environmentId: string,
): Promise<AdminCodeEnvironmentRevocation> {
  return adminRequest(`/api/admin/code-environments/${encodeURIComponent(environmentId)}/revoke`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}
