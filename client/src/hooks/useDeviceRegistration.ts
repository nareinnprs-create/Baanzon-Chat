import { useEffect } from 'react';
import { useAuthToken } from '~/hooks/AuthContext';

/**
 * Registers this browser as one of the user's devices and keeps its heartbeat
 * fresh, so the device registry and every "when was this user last active"
 * report have a row to read. One row per browser: the row id is remembered and
 * patched on later visits; a new row is only created when that id is gone.
 */

const ROW_KEY = 'baanzon.deviceRowId';
const ID_KEY = 'baanzon.deviceId';
/** A heartbeat is a write per visit; a returning tab does not need a second one. */
const HEARTBEAT_MS = 12 * 60 * 60 * 1000;

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /** Private mode: the registration still works, it just repeats next visit. */
  }
}

function stableId(): string {
  const existing = read(ID_KEY);
  if (existing) {
    return existing;
  }
  const created =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  write(ID_KEY, created);
  return created;
}

/** Browser and OS families from the UA string; the registry only needs a label. */
function fingerprint(): { platform: 'web'; os?: string; browser?: string } {
  const ua = navigator.userAgent;
  let os: string | undefined;
  if (/Android/i.test(ua)) {
    os = 'Android';
  } else if (/iPhone|iPad|iPod/i.test(ua)) {
    os = 'iOS';
  } else if (/Windows/i.test(ua)) {
    os = 'Windows';
  } else if (/Mac OS X/i.test(ua)) {
    os = 'macOS';
  } else if (/Linux/i.test(ua)) {
    os = 'Linux';
  }

  let browser: string | undefined;
  if (/Edg\//i.test(ua)) {
    browser = 'Edge';
  } else if (/OPR\//i.test(ua)) {
    browser = 'Opera';
  } else if (/Firefox\//i.test(ua)) {
    browser = 'Firefox';
  } else if (/Chrome\//i.test(ua)) {
    browser = 'Chrome';
  } else if (/Safari\//i.test(ua)) {
    browser = 'Safari';
  }

  return { platform: 'web', os, browser };
}

async function register(token: string) {
  const rowId = read(ROW_KEY);
  const last = Number(read('baanzon.devicePingAt') ?? 0);
  if (rowId && Date.now() - last < HEARTBEAT_MS) {
    return;
  }

  const body = {
    ...fingerprint(),
    deviceId: stableId(),
    userAgent: navigator.userAgent,
    lastSeenAt: new Date().toISOString(),
  };

  /** The API authenticates by Bearer token, not by the refresh cookie. */
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  if (rowId) {
    const patched = await fetch(`/api/devices/${rowId}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(body),
    });
    if (patched.ok) {
      write('baanzon.devicePingAt', String(Date.now()));
      return;
    }
    if (patched.status !== 404) {
      return;
    }
  }

  const created = await fetch('/api/devices', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (created.ok) {
    const row = (await created.json()) as { id?: string };
    if (row?.id) {
      write(ROW_KEY, row.id);
      write('baanzon.devicePingAt', String(Date.now()));
    }
  }
}

export default function useDeviceRegistration(isAuthenticated: boolean) {
  const token = useAuthToken();
  useEffect(() => {
    if (!isAuthenticated || !token) {
      return;
    }
    /** Registration must never delay first paint or surface an error to the user. */
    void register(token).catch(() => undefined);
  }, [isAuthenticated, token]);
}
