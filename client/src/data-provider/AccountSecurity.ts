import { getTokenHeader } from 'librechat-data-provider';
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import type { TUser } from 'librechat-data-provider';

export type UserSession = {
  id: string;
  createdAt?: string;
  lastSeenAt?: string;
  expiresAt?: string;
  tenantId?: string;
};

export type UserDevice = {
  id: string;
  userId?: string;
  deviceId?: string;
  deviceName?: string;
  platform?: string;
  os?: string;
  browser?: string;
  appVersion?: string;
  ipAddress?: string;
  userAgent?: string;
  lastSeenAt?: string;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
};

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const authorization = getTokenHeader();
  if (authorization && !headers.has('Authorization')) {
    headers.set('Authorization', authorization);
  }
  const response = await fetch(url, { credentials: 'include', ...init, headers });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = (await response.json()) as { error?: string; message?: string };
      message = body?.error ?? body?.message ?? message;
    } catch {
      /* non-JSON error body */
    }
    throw new Error(message);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export async function listUserSessions(): Promise<UserSession[]> {
  const data = await requestJson<{ sessions?: UserSession[] }>('/api/user/sessions');
  return data.sessions ?? [];
}

export async function revokeUserSession(id: string): Promise<void> {
  await requestJson(`/api/user/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function revokeAllUserSessions(): Promise<number> {
  const data = await requestJson<{ revoked?: number }>('/api/user/sessions', { method: 'DELETE' });
  return data.revoked ?? 0;
}

export async function listUserDevices(): Promise<UserDevice[]> {
  const data = await requestJson<{ devices?: UserDevice[] }>('/api/devices');
  return data.devices ?? [];
}

export async function revokeUserDevice(id: string): Promise<void> {
  await requestJson(`/api/devices/${encodeURIComponent(id)}/revoke`, { method: 'POST' });
}

export async function getLoginAlertPreference(): Promise<boolean> {
  const data = await requestJson<{ loginAlerts?: boolean }>('/api/user/security/login-alerts');
  return data.loginAlerts !== false;
}

export async function setLoginAlertPreference(loginAlerts: boolean): Promise<boolean> {
  const data = await requestJson<{ loginAlerts?: boolean }>('/api/user/security/login-alerts', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ loginAlerts }),
  });
  return data.loginAlerts !== false;
}

export type PasskeyStatus = {
  available: boolean;
  enabled: boolean;
  reason?: string;
  requiredDependency?: string;
  browserDependency?: string;
};

export async function getPasskeyStatus(): Promise<PasskeyStatus> {
  const data = await requestJson<PasskeyStatus>('/api/auth/passkeys/status');
  return {
    available: data?.available === true,
    enabled: data?.enabled === true,
    reason: data?.reason,
    requiredDependency: data?.requiredDependency,
    browserDependency: data?.browserDependency,
  };
}

export async function getPasskeyRegistrationOptions(): Promise<PublicKeyCredentialCreationOptionsJSON> {
  return requestJson<PublicKeyCredentialCreationOptionsJSON>(
    '/api/auth/passkeys/register/options',
    { method: 'POST' },
  );
}

export async function verifyPasskeyRegistration(
  credential: RegistrationResponseJSON,
): Promise<{ verified: boolean; credentialId?: string }> {
  return requestJson<{ verified: boolean; credentialId?: string }>(
    '/api/auth/passkeys/register/verify',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ credential }),
    },
  );
}

export async function getPasskeyLoginOptions(
  email?: string,
): Promise<PublicKeyCredentialRequestOptionsJSON> {
  return requestJson<PublicKeyCredentialRequestOptionsJSON>('/api/auth/passkeys/login/options', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(email ? { email } : {}),
  });
}

export async function verifyPasskeyLogin(
  credential: AuthenticationResponseJSON,
): Promise<{ token?: string; user?: TUser }> {
  return requestJson<{ token?: string; user?: TUser }>('/api/auth/passkeys/login/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential }),
  });
}
