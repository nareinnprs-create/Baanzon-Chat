import { APP_URL } from './config';

export type DevicePlatform = 'android' | 'ios';

export interface DeviceSyncInput {
  token: string;
  deviceId: string;
  rowId: string | null;
  platform: DevicePlatform;
  os: string;
  deviceName: string;
  appVersion: string;
  userAgent: string;
}

export type DeviceSyncStatus = 'ok' | 'skipped' | 'unauthorized' | 'failed';

export interface DeviceSyncResult {
  status: DeviceSyncStatus;
  rowId: string | null;
}

/** Matches the web client's heartbeat: a returning session does not write on every foreground. */
const HEARTBEAT_MS = 12 * 60 * 60 * 1000;
let lastPingAt = 0;

function isUnauthorized(status: number): boolean {
  return status === 401 || status === 403;
}

/**
 * Registers this install as one of the user's devices, or patches its existing
 * row. The row id is kept by the WebView bridge (`baanzon.mobileDeviceRowId`),
 * so a cold start updates the same row instead of creating another one.
 */
export async function syncDevice(input: DeviceSyncInput): Promise<DeviceSyncResult> {
  const { token, deviceId, rowId } = input;
  if (!token || !deviceId) {
    return { status: 'failed', rowId };
  }
  if (rowId && Date.now() - lastPingAt < HEARTBEAT_MS) {
    return { status: 'skipped', rowId };
  }

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
  const payload = {
    deviceName: input.deviceName,
    platform: input.platform,
    os: input.os,
    browser: 'Baanzon Chat Mobile',
    appVersion: input.appVersion,
    userAgent: input.userAgent,
    lastSeenAt: new Date().toISOString(),
  };

  try {
    if (rowId) {
      const patched = await fetch(`${APP_URL}/api/devices/${encodeURIComponent(rowId)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(payload),
      });
      if (patched.ok) {
        lastPingAt = Date.now();
        return { status: 'ok', rowId };
      }
      if (isUnauthorized(patched.status)) {
        return { status: 'unauthorized', rowId };
      }
      if (patched.status !== 404) {
        return { status: 'failed', rowId };
      }
    }

    const created = await fetch(`${APP_URL}/api/devices`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...payload, deviceId }),
    });
    if (isUnauthorized(created.status)) {
      return { status: 'unauthorized', rowId };
    }
    if (!created.ok) {
      return { status: 'failed', rowId };
    }
    const row = (await created.json().catch(() => null)) as { id?: unknown } | null;
    lastPingAt = Date.now();
    return {
      status: 'ok',
      rowId: typeof row?.id === 'string' && row.id ? row.id : rowId,
    };
  } catch {
    return { status: 'failed', rowId };
  }
}
