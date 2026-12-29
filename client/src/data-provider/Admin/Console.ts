export type AdminGroup = {
  _id?: string;
  id?: string;
  name: string;
  description?: string;
  source?: string;
  memberIds?: string[];
  memberCount?: number;
};

export type AdminRole = {
  _id?: string;
  id?: string;
  name: string;
  description?: string;
};

export type AdminMember = {
  _id?: string;
  id?: string;
  name?: string;
  username?: string;
  email?: string;
  role?: string;
};

export type AdminOrganization = {
  id: string;
  name: string;
  slug?: string;
  status?: string;
  isPersonal?: boolean;
  ownerId?: string;
};

export type AdminWorkspace = {
  id: string;
  organizationId: string;
  name: string;
  slug?: string;
  description?: string;
  visibility?: string;
};

async function adminRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body != null ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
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
    const body = data as { error?: string; message?: string } | null;
    throw new Error(body?.error ?? body?.message ?? `Request failed (${response.status})`);
  }
  return data as T;
}

export async function listAdminGroups(
  params: { search?: string; limit?: number; offset?: number } = {},
) {
  const query = new URLSearchParams();
  if (params.search) query.set('search', params.search);
  if (params.limit != null) query.set('limit', String(params.limit));
  if (params.offset != null) query.set('offset', String(params.offset));
  const suffix = query.toString() ? `?${query.toString()}` : '';
  const data = await adminRequest<{ groups?: AdminGroup[]; total?: number }>(
    `/api/admin/groups${suffix}`,
  );
  return { groups: data.groups ?? [], total: data.total ?? 0 };
}

export async function createAdminGroup(payload: { name: string; description?: string }) {
  const data = await adminRequest<{ group: AdminGroup }>('/api/admin/groups', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.group;
}

export async function deleteAdminGroup(id: string) {
  await adminRequest(`/api/admin/groups/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export type AdminSsoProviderStatus = {
  id: string;
  enabled: boolean;
};

export type AdminSsoStatus = {
  emailLoginEnabled: boolean;
  socialLoginEnabled: boolean;
  registrationEnabled: boolean | null;
  providers: AdminSsoProviderStatus[];
};

export async function getAdminSsoStatus(): Promise<AdminSsoStatus> {
  const data = await adminRequest<{ sso: AdminSsoStatus }>('/api/admin/status/sso');
  return data.sso;
}

export async function listAdminRoles() {
  const data = await adminRequest<{ roles?: AdminRole[]; total?: number }>('/api/admin/roles');
  return { roles: data.roles ?? [], total: data.total ?? 0 };
}

export async function listAdminRoleMembers(name: string) {
  const data = await adminRequest<{ members?: AdminMember[]; total?: number }>(
    `/api/admin/roles/${encodeURIComponent(name)}/members`,
  );
  return { members: data.members ?? [], total: data.total ?? 0 };
}

export async function listOrganizations() {
  const data = await adminRequest<{ organizations?: AdminOrganization[] }>('/api/organizations');
  return data.organizations ?? [];
}

export async function createOrganization(payload: { name: string; slug?: string }) {
  return adminRequest<AdminOrganization>('/api/organizations', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteOrganization(id: string) {
  await adminRequest(`/api/organizations/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function listWorkspaces(organizationId: string) {
  const data = await adminRequest<{ workspaces?: AdminWorkspace[] }>(
    `/api/workspaces?organizationId=${encodeURIComponent(organizationId)}`,
  );
  return data.workspaces ?? [];
}

export async function createWorkspace(payload: {
  organizationId: string;
  name: string;
  description?: string;
}) {
  return adminRequest<AdminWorkspace>('/api/workspaces', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function deleteWorkspace(id: string) {
  await adminRequest(`/api/workspaces/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
