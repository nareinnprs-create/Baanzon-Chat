import { APP_URL } from './config';
import type { DevicePlatform } from './devices';

export type NativePushProvider = 'fcm' | 'apns' | 'expo';

export interface NativePushToken {
  provider: NativePushProvider;
  token: string;
}

/**
 * Structural subset of `expo-notifications` used here. The package is optional:
 * when it is not installed (or not linked into the native build) the adapter
 * reports `unavailable` and the WebView Web Push path keeps working unchanged.
 */
export interface ExpoNotificationsModule {
  getPermissionsAsync?: () => Promise<{ status?: string; granted?: boolean }>;
  requestPermissionsAsync?: () => Promise<{ status?: string; granted?: boolean }>;
  getDevicePushTokenAsync?: () => Promise<{ type?: string; data?: unknown }>;
  getExpoPushTokenAsync?: (options?: { projectId?: string }) => Promise<{ data?: unknown }>;
}

export type NativePushStatus =
  | 'ok'
  | 'unavailable'
  | 'denied'
  | 'unsupported'
  | 'unauthorized'
  | 'failed';

interface ExpoNativeModules {
  ExpoPushTokenManager?: {
    getDevicePushTokenAsync?: () => Promise<unknown>;
  };
  ExpoNotificationPermissionsModule?: {
    getPermissionsAsync?: () => Promise<{ status?: string; granted?: boolean }>;
    requestPermissionsAsync?: (
      request?: unknown,
    ) => Promise<{ status?: string; granted?: boolean }>;
  };
}

/**
 * Detects the native modules that `expo-notifications` links when it is
 * installed and built into the app (`ExpoPushTokenManager` and
 * `ExpoNotificationPermissionsModule`). No `require('expo-notifications')` is
 * emitted, so Metro bundles this app unchanged without the optional package;
 * installing `expo-notifications` + its config plugin and rebuilding makes the
 * modules appear on `globalThis.expo.modules` and this adapter picks them up.
 */
export function loadNotificationsModule(
  platform: DevicePlatform = 'android',
): ExpoNotificationsModule | null {
  try {
    const modules = (globalThis as { expo?: { modules?: ExpoNativeModules } }).expo?.modules;
    const tokenManager = modules?.ExpoPushTokenManager;
    const permissions = modules?.ExpoNotificationPermissionsModule;
    if (
      typeof tokenManager?.getDevicePushTokenAsync !== 'function' ||
      typeof permissions?.getPermissionsAsync !== 'function'
    ) {
      return null;
    }
    return {
      getPermissionsAsync: () => permissions.getPermissionsAsync!(),
      requestPermissionsAsync: () =>
        permissions.requestPermissionsAsync
          ? permissions.requestPermissionsAsync(
              platform === 'ios'
                ? { allowAlert: true, allowBadge: true, allowSound: true }
                : undefined,
            )
          : Promise.resolve({ status: 'denied', granted: false }),
      getDevicePushTokenAsync: async () => ({
        type: platform,
        data: await tokenManager.getDevicePushTokenAsync!(),
      }),
    };
  } catch {
    return null;
  }
}

function isGranted(permission: { status?: string; granted?: boolean } | null | undefined): boolean {
  return permission?.granted === true || permission?.status === 'granted';
}

export async function getNativePushToken(
  notifications: ExpoNotificationsModule,
  platform: DevicePlatform,
  projectId?: string,
): Promise<NativePushToken | null | 'denied'> {
  try {
    let permission = await notifications.getPermissionsAsync?.();
    if (!isGranted(permission)) {
      permission = await notifications.requestPermissionsAsync?.();
    }
    if (!isGranted(permission)) {
      return 'denied';
    }
    if (typeof notifications.getDevicePushTokenAsync === 'function') {
      try {
        const deviceToken = await notifications.getDevicePushTokenAsync();
        if (typeof deviceToken?.data === 'string' && deviceToken.data) {
          return {
            provider: deviceToken.type === 'ios' || platform === 'ios' ? 'apns' : 'fcm',
            token: deviceToken.data,
          };
        }
      } catch {
        // Fall through to Expo push tokens when the native FCM/APNs token is unavailable.
      }
    }
    if (projectId && typeof notifications.getExpoPushTokenAsync === 'function') {
      const expoToken = await notifications.getExpoPushTokenAsync({ projectId });
      if (typeof expoToken?.data === 'string' && expoToken.data) {
        return { provider: 'expo', token: expoToken.data };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export interface RegisterNativePushInput {
  token: string;
  rowId: string;
  platform: DevicePlatform;
  pushToken: string;
  provider: NativePushProvider;
  appVersion: string;
  userAgent: string;
}

/**
 * Stores the native push token on the user's existing device row (`PATCH
 * /api/devices/:id`). The response must echo `pushProvider`; an older server
 * that drops the fields is reported as `unsupported` instead of pretending the
 * token was saved.
 */
export async function registerNativePushToken(
  input: RegisterNativePushInput,
): Promise<NativePushStatus> {
  if (!input.token) {
    return 'unauthorized';
  }
  if (!input.rowId || !input.pushToken || !input.provider) {
    return 'failed';
  }
  try {
    const response = await fetch(
      `${APP_URL}/api/devices/${encodeURIComponent(input.rowId)}`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${input.token}`,
        },
        body: JSON.stringify({
          platform: input.platform,
          browser: 'Baanzon Chat Mobile',
          appVersion: input.appVersion,
          userAgent: input.userAgent,
          pushToken: input.pushToken,
          pushProvider: input.provider,
        }),
      },
    );
    if (response.status === 401 || response.status === 403) {
      return 'unauthorized';
    }
    if (!response.ok) {
      return 'failed';
    }
    const body = (await response.json().catch(() => null)) as { pushProvider?: unknown } | null;
    return body?.pushProvider === input.provider ? 'ok' : 'unsupported';
  } catch {
    return 'failed';
  }
}

export interface NativePushSyncInput
  extends Omit<RegisterNativePushInput, 'pushToken' | 'provider' | 'rowId'> {
  rowId: string | null;
  projectId?: string;
  /** Test seam; production passes nothing and the module is detected at runtime. */
  notifications?: ExpoNotificationsModule | null;
}

export async function syncNativePush(
  input: NativePushSyncInput,
): Promise<{ status: NativePushStatus; provider?: NativePushProvider }> {
  if (!input.token) {
    return { status: 'unauthorized' };
  }
  if (!input.rowId) {
    return { status: 'failed' };
  }
  const notifications =
    input.notifications === undefined
      ? loadNotificationsModule(input.platform)
      : input.notifications;
  if (!notifications) {
    return { status: 'unavailable' };
  }
  const nativeToken = await getNativePushToken(notifications, input.platform, input.projectId);
  if (nativeToken === 'denied') {
    return { status: 'denied' };
  }
  if (!nativeToken) {
    return { status: 'unsupported' };
  }
  const status = await registerNativePushToken({
    token: input.token,
    rowId: input.rowId,
    platform: input.platform,
    pushToken: nativeToken.token,
    provider: nativeToken.provider,
    appVersion: input.appVersion,
    userAgent: input.userAgent,
  });
  return { status, provider: nativeToken.provider };
}
