import { apiBaseUrl } from 'librechat-data-provider';

export type IpAllowlistScope = 'workspace' | 'user';

export interface IpAllowlistPolicy {
  id: string;
  scope: IpAllowlistScope;
  targetId: string;
  cidrs: string[];
  enabled: boolean;
  updatedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface IpAllowlistResponse {
  policies: IpAllowlistPolicy[];
  global: { enabled: boolean; entries: string[] };
  enforcementEnabled: boolean;
}

export interface IpAllowlistPayload {
  scope: IpAllowlistScope;
  targetId: string;
  cidrs: string[];
  enabled: boolean;
}

export interface ResidencyConstraint {
  region: string;
  storageRegion?: string | null;
  allowedProviders?: string[];
}

export interface ResidencyCheck {
  dimension: 'deployment' | 'storage' | 'provider';
  required: string;
  actual: string | null;
  satisfied: boolean;
}

export interface ResidencyEvaluation {
  satisfied: boolean;
  code: 'ok' | 'residency_unavailable';
  region: string;
  checks: ResidencyCheck[];
  unavailable: string[];
}

export interface DataResidencyPolicy {
  id: string;
  scope: IpAllowlistScope;
  targetId: string;
  enabled: boolean;
  residency: ResidencyConstraint;
  enforcement?: ResidencyEvaluation;
  updatedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface DataResidencyDeployment {
  region?: string | null;
  storageRegion?: string | null;
  providerRegions?: Record<string, string>;
}

export interface DataResidencyResponse {
  policies: DataResidencyPolicy[];
  deployment: DataResidencyDeployment;
}

export interface DataResidencyPayload {
  scope: IpAllowlistScope;
  targetId: string;
  enabled: boolean;
  residency: ResidencyConstraint;
}

export class EnterpriseApiError extends Error {
  status: number;
  code?: string;
  enforcement?: ResidencyEvaluation;

  constructor(
    message: string,
    status: number,
    options: { code?: string; enforcement?: ResidencyEvaluation } = {},
  ) {
    super(message);
    this.name = 'EnterpriseApiError';
    this.status = status;
    this.code = options.code;
    this.enforcement = options.enforcement;
  }
}

async function enterpriseRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${apiBaseUrl()}/api/admin/enterprise${path}`, {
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
    const body = data as {
      error?: string;
      message?: string;
      code?: string;
      enforcement?: ResidencyEvaluation;
    } | null;
    throw new EnterpriseApiError(
      body?.error ?? body?.message ?? `Request failed (${response.status})`,
      response.status,
      { code: body?.code, enforcement: body?.enforcement },
    );
  }
  return data as T;
}

export function getIpAllowlist(): Promise<IpAllowlistResponse> {
  return enterpriseRequest<IpAllowlistResponse>('/ip-allowlist');
}

export function upsertIpAllowlist(
  payload: IpAllowlistPayload,
): Promise<{ policy: IpAllowlistPolicy }> {
  return enterpriseRequest('/ip-allowlist', { method: 'POST', body: JSON.stringify(payload) });
}

export function deleteIpAllowlist(id: string): Promise<{ policy: IpAllowlistPolicy }> {
  return enterpriseRequest(`/ip-allowlist/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function getDataResidency(): Promise<DataResidencyResponse> {
  return enterpriseRequest<DataResidencyResponse>('/data-residency');
}

export function upsertDataResidency(
  payload: DataResidencyPayload,
): Promise<{ policy: DataResidencyPolicy; enforcement: ResidencyEvaluation }> {
  return enterpriseRequest('/data-residency', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteDataResidency(id: string): Promise<{ policy: DataResidencyPolicy }> {
  return enterpriseRequest(`/data-residency/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
