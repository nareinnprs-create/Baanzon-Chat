import { APP_URL } from './config';
import type { BridgePushSubscription } from './bridge';

export interface PushConfig {
  enabled: boolean;
  publicKey: string | null;
}

export type PushSubscribeStatus = 'ok' | 'unauthorized' | 'failed';

export async function fetchPushConfig(token: string): Promise<PushConfig> {
  if (!token) {
    return { enabled: false, publicKey: null };
  }
  try {
    const response = await fetch(`${APP_URL}/api/push`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      return { enabled: false, publicKey: null };
    }
    const data = (await response.json().catch(() => null)) as {
      enabled?: unknown;
      publicKey?: unknown;
    } | null;
    if (data?.enabled !== true || typeof data.publicKey !== 'string' || !data.publicKey) {
      return { enabled: false, publicKey: null };
    }
    return { enabled: true, publicKey: data.publicKey };
  } catch {
    return { enabled: false, publicKey: null };
  }
}

export async function registerPushSubscription(
  token: string,
  subscription: BridgePushSubscription,
  userAgent: string,
): Promise<PushSubscribeStatus> {
  if (!token) {
    return 'unauthorized';
  }
  if (!subscription.endpoint || !subscription.keys.p256dh || !subscription.keys.auth) {
    return 'failed';
  }
  try {
    const response = await fetch(`${APP_URL}/api/push/subscribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        endpoint: subscription.endpoint,
        keys: subscription.keys,
        userAgent: userAgent.slice(0, 400),
      }),
    });
    if (response.ok) {
      return 'ok';
    }
    return response.status === 401 || response.status === 403 ? 'unauthorized' : 'failed';
  } catch {
    return 'failed';
  }
}
