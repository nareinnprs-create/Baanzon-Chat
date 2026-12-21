import { APP_ORIGIN } from './config';

export interface BridgePushSubscription {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export type BridgeMessage =
  | { type: 'ready'; deviceId: string; rowId: string | null; userAgent?: string }
  | { type: 'token'; token: string | null; reason?: string }
  | { type: 'push-support'; supported: boolean; permission: string }
  | {
      type: 'push-subscription';
      ok: boolean;
      subscription?: BridgePushSubscription;
      error?: string;
    };

export type BridgeCommand = 'refreshToken' | 'probePush' | 'subscribePush' | 'setRowId';

/** Builds a script for WebView.injectJavaScript; the trailing `true;` silences iOS warnings. */
export function bridgeCall(command: BridgeCommand, args: unknown[] = []): string {
  const serialized = args.map((arg) => JSON.stringify(arg)).join(', ');
  return `window.__baanzonBridge && window.__baanzonBridge.${command}(${serialized}); true;`;
}

export function parseBridgeMessage(raw: unknown): BridgeMessage | null {
  if (typeof raw !== 'string' || !raw) {
    return null;
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') {
    return null;
  }
  const message = data as Record<string, unknown>;
  switch (message.type) {
    case 'ready':
      if (typeof message.deviceId !== 'string' || !message.deviceId) {
        return null;
      }
      return {
        type: 'ready',
        deviceId: message.deviceId,
        rowId: typeof message.rowId === 'string' && message.rowId ? message.rowId : null,
        userAgent:
          typeof message.userAgent === 'string' && message.userAgent
            ? message.userAgent
            : undefined,
      };
    case 'token': {
      const reason = typeof message.reason === 'string' ? message.reason : undefined;
      if (message.token === null || message.token === undefined) {
        return { type: 'token', token: null, reason };
      }
      if (typeof message.token !== 'string' || !message.token) {
        return null;
      }
      return { type: 'token', token: message.token, reason };
    }
    case 'push-support':
      return {
        type: 'push-support',
        supported: message.supported === true,
        permission: typeof message.permission === 'string' ? message.permission : 'default',
      };
    case 'push-subscription': {
      if (message.ok !== true) {
        return {
          type: 'push-subscription',
          ok: false,
          error: typeof message.error === 'string' ? message.error : 'Push subscription failed',
        };
      }
      const subscription = message.subscription as Record<string, unknown> | undefined;
      const keys = subscription?.keys as Record<string, unknown> | undefined;
      if (
        !subscription ||
        typeof subscription.endpoint !== 'string' ||
        !subscription.endpoint ||
        !keys ||
        typeof keys.p256dh !== 'string' ||
        !keys.p256dh ||
        typeof keys.auth !== 'string' ||
        !keys.auth
      ) {
        return { type: 'push-subscription', ok: false, error: 'Invalid push subscription' };
      }
      return {
        type: 'push-subscription',
        ok: true,
        subscription: {
          endpoint: subscription.endpoint,
          keys: { p256dh: keys.p256dh, auth: keys.auth },
        },
      };
    }
    default:
      return null;
  }
}

/** True when the token is missing, unreadable, or within two minutes of expiry. */
export function tokenNeedsRefresh(token: string | null, skewMs = 2 * 60 * 1000): boolean {
  if (!token) {
    return true;
  }
  const encoded = token.split('.')[1];
  if (!encoded || typeof atob !== 'function') {
    return false;
  }
  try {
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload = JSON.parse(atob(padded)) as { exp?: unknown };
    if (typeof payload.exp !== 'number') {
      return false;
    }
    return payload.exp * 1000 - skewMs <= Date.now();
  } catch {
    return false;
  }
}

/**
 * Runs inside the WebView (stringified into BRIDGE_SCRIPT), so it must stay
 * self-contained: no references to module scope, and ES5-style syntax only.
 */
function installBridge(appOrigin: string): void {
  var w = window as any;
  if (!w.location || w.location.origin !== appOrigin) {
    return;
  }
  if (w.__baanzonBridge && typeof w.__baanzonBridge.reannounce === 'function') {
    w.__baanzonBridge.reannounce();
    return;
  }

  var DEVICE_KEY = 'baanzon.deviceId';
  var ROW_KEY = 'baanzon.mobileDeviceRowId';
  var lastToken: string | null = null;
  var inflightRefresh: Promise<string | null> | null = null;

  function post(message: any): void {
    try {
      if (w.ReactNativeWebView && typeof w.ReactNativeWebView.postMessage === 'function') {
        w.ReactNativeWebView.postMessage(JSON.stringify(message));
      }
    } catch (e) {}
  }

  function read(key: string): string | null {
    try {
      return w.localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }

  function write(key: string, value: string): void {
    try {
      w.localStorage.setItem(key, value);
    } catch (e) {}
  }

  function ensureDeviceId(): string {
    var existing = read(DEVICE_KEY);
    if (existing) {
      return existing;
    }
    var created = null;
    try {
      if (w.crypto && typeof w.crypto.randomUUID === 'function') {
        created = w.crypto.randomUUID();
      }
    } catch (e) {}
    if (!created) {
      created =
        Date.now() +
        '-' +
        Math.random().toString(36).slice(2) +
        Math.random().toString(36).slice(2);
    }
    write(DEVICE_KEY, created);
    return created;
  }

  function bearerToken(value: any): string | null {
    if (typeof value !== 'string') {
      return null;
    }
    var match = /^Bearer\s+(\S+)$/i.exec(value.trim());
    return match ? match[1] : null;
  }

  function rememberToken(token: any): void {
    if (typeof token !== 'string' || token.length === 0 || token === lastToken) {
      return;
    }
    lastToken = token;
    post({ type: 'token', token: token });
  }

  // Sniff the Authorization header on outgoing requests: the web app keeps its
  // access token in memory, so this is the one place it is visible.
  try {
    var XHR = w.XMLHttpRequest;
    if (XHR && XHR.prototype && XHR.prototype.setRequestHeader) {
      var originalSetHeader = XHR.prototype.setRequestHeader;
      XHR.prototype.setRequestHeader = function (name: any, value: any) {
        try {
          if (typeof name === 'string' && name.toLowerCase() === 'authorization') {
            var headerToken = bearerToken(value);
            if (headerToken) {
              rememberToken(headerToken);
            }
          }
        } catch (e) {}
        return originalSetHeader.apply(this, arguments);
      };
    }
  } catch (e) {}

  try {
    if (typeof w.fetch === 'function') {
      var originalFetch = w.fetch;
      w.fetch = function (input: any, init: any) {
        try {
          var headers = init && init.headers;
          if (headers) {
            if (typeof headers.get === 'function') {
              rememberToken(bearerToken(headers.get('Authorization')));
            } else if (Array.isArray(headers)) {
              for (var i = 0; i < headers.length; i++) {
                if (String(headers[i][0]).toLowerCase() === 'authorization') {
                  rememberToken(bearerToken(headers[i][1]));
                }
              }
            } else if (typeof headers === 'object') {
              for (var key in headers) {
                if (
                  Object.prototype.hasOwnProperty.call(headers, key) &&
                  key.toLowerCase() === 'authorization'
                ) {
                  rememberToken(bearerToken(headers[key]));
                }
              }
            }
          }
          if (
            input &&
            typeof input === 'object' &&
            input.headers &&
            typeof input.headers.get === 'function'
          ) {
            rememberToken(bearerToken(input.headers.get('Authorization')));
          }
        } catch (e) {}
        return originalFetch.apply(w, arguments);
      };
    }
  } catch (e) {}

  w.addEventListener('tokenUpdated', function (event: any) {
    try {
      rememberToken(event && event.detail);
    } catch (e) {}
  });

  function refreshToken(reason: string): Promise<string | null> {
    if (inflightRefresh) {
      return inflightRefresh;
    }
    var pending = w
      .fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      })
      .then(function (response: any) {
        if (!response || !response.ok) {
          return null;
        }
        return response.json().catch(function () {
          return null;
        });
      })
      .then(function (data: any) {
        var token = data && typeof data.token === 'string' && data.token ? data.token : null;
        if (!token) {
          post({ type: 'token', token: null, reason: reason || 'refresh' });
          return null;
        }
        // AuthContext listens for this and swaps the axios Authorization header.
        try {
          w.dispatchEvent(new CustomEvent('tokenUpdated', { detail: token }));
        } catch (e) {}
        rememberToken(token);
        return token;
      })
      .catch(function () {
        post({ type: 'token', token: null, reason: reason || 'refresh' });
        return null;
      })
      .then(function (token: string | null) {
        inflightRefresh = null;
        return token;
      });
    inflightRefresh = pending;
    return pending;
  }

  function supportsPush(): boolean {
    try {
      return (
        typeof w.PushManager !== 'undefined' &&
        typeof w.Notification !== 'undefined' &&
        'serviceWorker' in w.navigator &&
        !!w.navigator.serviceWorker
      );
    } catch (e) {
      return false;
    }
  }

  function probePush(): void {
    var permission = 'default';
    try {
      if (typeof w.Notification !== 'undefined' && w.Notification.permission) {
        permission = w.Notification.permission;
      }
    } catch (e) {}
    post({ type: 'push-support', supported: supportsPush(), permission: permission });
  }

  function urlBase64ToUint8Array(base64String: string): Uint8Array {
    var padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    var raw = w.atob(base64);
    var output = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) {
      output[i] = raw.charCodeAt(i);
    }
    return output;
  }

  function subscribePush(publicKey: string): void {
    if (!supportsPush()) {
      post({
        type: 'push-subscription',
        ok: false,
        error: 'Push is not supported in this WebView',
      });
      return;
    }
    if (typeof publicKey !== 'string' || !publicKey) {
      post({ type: 'push-subscription', ok: false, error: 'Missing push public key' });
      return;
    }
    var registration: any = null;
    w.navigator.serviceWorker
      .register('/sw.js')
      .then(function (registered: any) {
        registration = registered;
        return w.navigator.serviceWorker.ready;
      })
      .then(function () {
        return w.Notification.requestPermission();
      })
      .then(function (permission: string) {
        if (permission !== 'granted') {
          throw new Error('Notification permission denied');
        }
        return registration.pushManager.getSubscription();
      })
      .then(function (existing: any) {
        if (existing) {
          return existing;
        }
        return registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
      })
      .then(function (subscription: any) {
        var json = subscription && subscription.toJSON ? subscription.toJSON() : subscription;
        var keys = (json && json.keys) || {};
        if (!json || !json.endpoint || !keys.p256dh || !keys.auth) {
          throw new Error('Invalid push subscription');
        }
        post({
          type: 'push-subscription',
          ok: true,
          subscription: {
            endpoint: json.endpoint,
            keys: { p256dh: keys.p256dh, auth: keys.auth },
          },
        });
      })
      .catch(function (error: any) {
        post({
          type: 'push-subscription',
          ok: false,
          error: String((error && error.message) || error || 'Push subscription failed'),
        });
      });
  }

  function reannounce(): void {
    var message: any = {
      type: 'ready',
      deviceId: ensureDeviceId(),
      rowId: read(ROW_KEY),
    };
    try {
      if (w.navigator && w.navigator.userAgent) {
        message.userAgent = w.navigator.userAgent;
      }
    } catch (e) {}
    post(message);
    if (lastToken) {
      post({ type: 'token', token: lastToken });
    }
  }

  w.__baanzonBridge = {
    getDeviceId: ensureDeviceId,
    getRowId: function () {
      return read(ROW_KEY);
    },
    setRowId: function (rowId: any) {
      if (typeof rowId === 'string' && rowId) {
        write(ROW_KEY, rowId);
      }
    },
    refreshToken: refreshToken,
    probePush: probePush,
    subscribePush: subscribePush,
    reannounce: reannounce,
  };
  reannounce();
}

/** Injected before content loads so the token listener sees the first refresh/login. */
export const BRIDGE_SCRIPT = `(${installBridge.toString()})(${JSON.stringify(APP_ORIGIN)}); true;`;
