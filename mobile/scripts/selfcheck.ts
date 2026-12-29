import assert from 'node:assert/strict';
import vm from 'node:vm';
import { BRIDGE_SCRIPT, bridgeCall, parseBridgeMessage, tokenNeedsRefresh } from '../src/bridge';
import { isHandledScheme, isInlineLoadableUrl, mapAppLink, resolveDeepLink } from '../src/links';
import { fetchPushConfig, registerPushSubscription } from '../src/push';
import { syncDevice } from '../src/devices';
import { loadNotificationsModule, syncNativePush } from '../src/nativePush';
import { APP_URL } from '../src/config';
// eslint-disable-next-line @typescript-eslint/no-require-imports
// Compiled to .selfcheck/scripts/selfcheck.js, so the repo plugin lives two levels up.
const sharePlugin = require('../../plugins/withAndroidShareText');

const checks: string[] = [];
function check(name: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => {
      checks.push(name);
    });
}

type FetchCall = { url: string; init: any };
const originalFetch = globalThis.fetch;

function mockFetch(handler: (url: string, init: any) => any) {
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (input: any, init?: any) => {
    calls.push({ url: String(input), init: init ?? {} });
    return handler(String(input), init ?? {});
  }) as typeof fetch;
  return calls;
}

async function run() {
  await check('links: maps baanzonchat:// onto the app origin', () => {
    assert.equal(mapAppLink('baanzonchat://c/abc?x=1#h'), `${APP_URL}/c/abc?x=1#h`);
    assert.equal(mapAppLink('baanzonchat:///c/new'), `${APP_URL}/c/new`);
    assert.equal(mapAppLink('baanzonchat://'), `${APP_URL}/`);
    assert.equal(mapAppLink('BAANZONCHAT://voice'), `${APP_URL}/voice`);
    assert.equal(mapAppLink('baanzonchat://evil.com'), `${APP_URL}/evil.com`);
    assert.equal(
      mapAppLink('baanzonchat://share?text=hi%20there&url=https%3A%2F%2Fexample.com'),
      `${APP_URL}/share?text=hi%20there&url=https%3A%2F%2Fexample.com`,
    );
  });

  await check('links: rejects unsafe or foreign links', () => {
    assert.equal(mapAppLink('https://baanzonchat.opraiz.com/c'), null);
    assert.equal(mapAppLink('baanzonchat://..//evil.com'), null);
    assert.equal(mapAppLink('baanzonchat:////evil.com'), null);
    assert.equal(mapAppLink('baanzonchat://c/a b'), null);
    assert.equal(mapAppLink('baanzonchat://c\\evil'), null);
    assert.equal(
      resolveDeepLink('https://baanzonchat.opraiz.com/c/abc?x=1'),
      `${APP_URL}/c/abc?x=1`,
    );
    assert.equal(resolveDeepLink('https://baanzonchat.opraiz.com'), `${APP_URL}/`);
    assert.equal(resolveDeepLink('https://baanzonchat.opraiz.com.evil.com/c'), null);
    assert.equal(resolveDeepLink('https://baanzonchat.opraiz.com@evil.com/'), null);
    assert.equal(resolveDeepLink('http://baanzonchat.opraiz.com/'), null);
    assert.equal(resolveDeepLink('javascript:alert(1)'), null);
    assert.equal(resolveDeepLink(null), null);
  });

  await check('links: classifies schemes', () => {
    assert.equal(isHandledScheme('mailto:a@b.co'), true);
    assert.equal(isHandledScheme('tel:+123'), true);
    assert.equal(isHandledScheme('https://x.test'), false);
    assert.equal(isInlineLoadableUrl('https://x.test'), true);
    assert.equal(isInlineLoadableUrl('http://x.test'), false);
    assert.equal(isInlineLoadableUrl('about:blank'), true);
    assert.equal(isInlineLoadableUrl('blob:x'), true);
    assert.equal(isInlineLoadableUrl('data:text/html,x'), true);
    assert.equal(isInlineLoadableUrl('baanzonchat://c/new'), false);
    assert.equal(isInlineLoadableUrl('javascript:alert(1)'), false);
  });

  await check('bridge: parses messages and validates fields', () => {
    assert.deepEqual(
      parseBridgeMessage(
        JSON.stringify({
          type: 'ready',
          deviceId: 'd1',
          rowId: 'r1',
          userAgent: 'UA',
        }),
      ),
      { type: 'ready', deviceId: 'd1', rowId: 'r1', userAgent: 'UA' },
    );
    assert.deepEqual(parseBridgeMessage(JSON.stringify({ type: 'ready', deviceId: 'd1' })), {
      type: 'ready',
      deviceId: 'd1',
      rowId: null,
      userAgent: undefined,
    });
    assert.equal(parseBridgeMessage(JSON.stringify({ type: 'ready' })), null);
    assert.equal(parseBridgeMessage('not json'), null);
    assert.equal(parseBridgeMessage(JSON.stringify({ type: 'other' })), null);
    assert.deepEqual(parseBridgeMessage(JSON.stringify({ type: 'token', token: 't1' })), {
      type: 'token',
      token: 't1',
      reason: undefined,
    });
    assert.deepEqual(
      parseBridgeMessage(JSON.stringify({ type: 'token', token: null, reason: 'foreground' })),
      { type: 'token', token: null, reason: 'foreground' },
    );
    assert.equal(parseBridgeMessage(JSON.stringify({ type: 'token', token: 5 })), null);
    assert.deepEqual(
      parseBridgeMessage(JSON.stringify({ type: 'push-support', supported: true })),
      {
        type: 'push-support',
        supported: true,
        permission: 'default',
      },
    );
    assert.deepEqual(
      parseBridgeMessage(
        JSON.stringify({
          type: 'push-subscription',
          ok: true,
          subscription: { endpoint: 'https://push.test/1', keys: { p256dh: 'p', auth: 'a' } },
        }),
      ),
      {
        type: 'push-subscription',
        ok: true,
        subscription: { endpoint: 'https://push.test/1', keys: { p256dh: 'p', auth: 'a' } },
      },
    );
    const bad = parseBridgeMessage(
      JSON.stringify({ type: 'push-subscription', ok: true, subscription: { endpoint: 'e' } }),
    );
    assert.equal(bad?.type, 'push-subscription');
    assert.equal(bad && bad.type === 'push-subscription' ? bad.ok : null, false);
    assert.equal(
      bridgeCall('subscribePush', ['abc']),
      'window.__baanzonBridge && window.__baanzonBridge.subscribePush("abc"); true;',
    );
    assert.equal(
      bridgeCall('refreshToken', ['foreground']),
      'window.__baanzonBridge && window.__baanzonBridge.refreshToken("foreground"); true;',
    );
  });

  await check('bridge: token expiry helper', () => {
    const now = Math.floor(Date.now() / 1000);
    const jwt = (exp: number) =>
      `x.${Buffer.from(JSON.stringify({ exp })).toString('base64url')}.y`;
    assert.equal(tokenNeedsRefresh(null), true);
    assert.equal(tokenNeedsRefresh(jwt(now + 3600)), false);
    assert.equal(tokenNeedsRefresh(jwt(now + 30)), true);
    assert.equal(tokenNeedsRefresh('opaque-token'), false);
  });

  await check('devices: creates, heartbeats, recreates on 404, maps auth errors', async () => {
    const input = {
      token: 'tok',
      deviceId: 'dev-1',
      rowId: null as string | null,
      platform: 'android' as const,
      os: 'Android 35',
      deviceName: 'Baanzon Chat on Android',
      appVersion: '1.0.0',
      userAgent: 'UA',
    };
    let calls = mockFetch((_url, init) => {
      const body = JSON.parse(init.body);
      assert.equal(body.deviceId, 'dev-1');
      return { ok: true, status: 201, json: async () => ({ id: 'row-1' }) };
    });
    let result = await syncDevice(input);
    assert.deepEqual(result, { status: 'ok', rowId: 'row-1' });
    assert.equal(calls[0].url, `${APP_URL}/api/devices`);
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');

    calls = mockFetch(() => ({ ok: true, status: 200 }));
    result = await syncDevice({ ...input, rowId: 'row-1' });
    assert.deepEqual(result, { status: 'skipped', rowId: 'row-1' });
    assert.equal(calls.length, 0);

    const realNow = Date.now;
    const heartbeat = 12 * 60 * 60 * 1000;
    let offset = heartbeat;
    Date.now = () => realNow() + offset;
    try {
      calls = mockFetch(() => ({ ok: true, status: 200 }));
      result = await syncDevice({ ...input, rowId: 'row-1' });
      assert.deepEqual(result, { status: 'ok', rowId: 'row-1' });
      assert.equal(calls[0].url, `${APP_URL}/api/devices/row-1`);
      assert.equal(calls[0].init.method, 'PATCH');
      assert.equal(JSON.parse(calls[0].init.body).deviceId, undefined);

      offset += heartbeat;
      calls = mockFetch((url) =>
        url.endsWith('/api/devices/row-gone')
          ? { ok: false, status: 404 }
          : { ok: true, status: 201, json: async () => ({ id: 'row-2' }) },
      );
      result = await syncDevice({ ...input, rowId: 'row-gone' });
      assert.deepEqual(result, { status: 'ok', rowId: 'row-2' });
      assert.equal(calls.length, 2);
      assert.equal(calls[1].url, `${APP_URL}/api/devices`);

      offset += heartbeat;
      mockFetch(() => ({ ok: false, status: 401 }));
      result = await syncDevice({ ...input, rowId: 'row-1' });
      assert.deepEqual(result, { status: 'unauthorized', rowId: 'row-1' });

      offset += heartbeat;
      mockFetch(() => ({ ok: false, status: 500 }));
      result = await syncDevice({ ...input, rowId: 'row-1' });
      assert.deepEqual(result, { status: 'failed', rowId: 'row-1' });
    } finally {
      Date.now = realNow;
    }

    globalThis.fetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    result = await syncDevice({ ...input, rowId: null });
    assert.deepEqual(result, { status: 'failed', rowId: null });
  });

  await check('push: reads config and registers subscription', async () => {
    let calls = mockFetch(() => ({
      ok: true,
      status: 200,
      json: async () => ({ enabled: true, publicKey: 'vapid-key' }),
    }));
    assert.deepEqual(await fetchPushConfig('tok'), { enabled: true, publicKey: 'vapid-key' });
    assert.equal(calls[0].url, `${APP_URL}/api/push`);
    assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');

    mockFetch(() => ({ ok: true, status: 200, json: async () => ({ enabled: false }) }));
    assert.deepEqual(await fetchPushConfig('tok'), { enabled: false, publicKey: null });

    mockFetch(() => ({ ok: false, status: 404 }));
    assert.deepEqual(await fetchPushConfig('tok'), { enabled: false, publicKey: null });

    const subscription = {
      endpoint: 'https://push.test/1',
      keys: { p256dh: 'p', auth: 'a' },
    };
    calls = mockFetch(() => ({ ok: true, status: 200 }));
    assert.equal(await registerPushSubscription('tok', subscription, 'u'.repeat(500)), 'ok');
    assert.equal(calls[0].url, `${APP_URL}/api/push/subscribe`);
    const body = JSON.parse(calls[0].init.body);
    assert.equal(body.endpoint, subscription.endpoint);
    assert.deepEqual(body.keys, subscription.keys);
    assert.equal(body.userAgent.length, 400);

    mockFetch(() => ({ ok: false, status: 401 }));
    assert.equal(await registerPushSubscription('tok', subscription, 'UA'), 'unauthorized');

    mockFetch(() => ({ ok: false, status: 500 }));
    assert.equal(await registerPushSubscription('tok', subscription, 'UA'), 'failed');
  });

  await check(
    'injected bridge: origin gate, device id, token sniffing, refresh, push probe',
    async () => {
      const makeEnv = (origin: string, refreshToken: string | null = 'refreshed-token') => {
        const storage = new Map<string, string>();
        const messages: any[] = [];
        const listeners: Record<string, Array<(event: any) => void>> = {};
        const fetchCalls: FetchCall[] = [];
        const XHR: any = function () {};
        XHR.prototype.setRequestHeader = function () {};
        const navigator: any = { userAgent: 'TestWebView/1.0', serviceWorker: null };
        const win: any = {
          location: { origin },
          localStorage: {
            getItem: (key: string) => (storage.has(key) ? storage.get(key)! : null),
            setItem: (key: string, value: string) => void storage.set(key, String(value)),
            removeItem: (key: string) => void storage.delete(key),
          },
          ReactNativeWebView: { postMessage: (data: string) => messages.push(JSON.parse(data)) },
          addEventListener: (type: string, fn: (event: any) => void) => {
            (listeners[type] ||= []).push(fn);
          },
          dispatchEvent: (event: any) => {
            (listeners[event.type] ?? []).forEach((fn) => fn(event));
            return true;
          },
          navigator,
          XMLHttpRequest: XHR,
          crypto: { randomUUID: () => 'device-uuid-1' },
          fetch: (input: any, init: any) => {
            fetchCalls.push({ url: String(input), init: init ?? {} });
            if (String(input) === '/api/auth/refresh') {
              return Promise.resolve(
                refreshToken == null
                  ? { ok: false, status: 401, json: async () => null }
                  : { ok: true, status: 200, json: async () => ({ token: refreshToken }) },
              );
            }
            return Promise.resolve({ ok: true, status: 200, json: async () => ({}) });
          },
          CustomEvent: class {
            type: string;
            detail: unknown;
            constructor(type: string, init?: { detail?: unknown }) {
              this.type = type;
              this.detail = init?.detail;
            }
          },
        };
        const sandbox: any = {
          window: win,
          Date,
          Math,
          JSON,
          Object,
          Array,
          String,
          Error,
          Uint8Array,
          Promise,
          CustomEvent: win.CustomEvent,
        };
        return { win, storage, messages, listeners, fetchCalls, sandbox };
      };

      const foreign = makeEnv('https://evil.example');
      vm.runInNewContext(BRIDGE_SCRIPT, foreign.sandbox);
      assert.equal(foreign.win.__baanzonBridge, undefined);
      assert.equal(foreign.messages.length, 0);

      const env = makeEnv('https://baanzonchat.opraiz.com');
      vm.runInNewContext(BRIDGE_SCRIPT, env.sandbox);
      assert.equal(env.storage.get('baanzon.deviceId'), 'device-uuid-1');
      assert.deepEqual(env.messages[0], {
        type: 'ready',
        deviceId: 'device-uuid-1',
        rowId: null,
        userAgent: 'TestWebView/1.0',
      });

      const xhr = new env.win.XMLHttpRequest();
      xhr.setRequestHeader('Authorization', 'Bearer jwt-1');
      xhr.setRequestHeader('Authorization', 'Bearer jwt-1');
      env.win.fetch('https://baanzonchat.opraiz.com/api/user', {
        headers: new Map([['Authorization', 'Bearer jwt-2']]),
      });
      assert.deepEqual(
        env.messages.filter((m) => m.type === 'token').map((m) => m.token),
        ['jwt-1', 'jwt-2'],
      );

      let webAppToken: string | null = null;
      env.win.addEventListener('tokenUpdated', (event: any) => {
        webAppToken = event.detail;
      });
      const refreshed = await env.win.__baanzonBridge.refreshToken('foreground');
      assert.equal(refreshed, 'refreshed-token');
      assert.equal(webAppToken, 'refreshed-token');
      const refreshCall = env.fetchCalls.find((c) => c.url === '/api/auth/refresh');
      assert.equal(refreshCall?.init.credentials, 'include');
      assert.equal(refreshCall?.init.method, 'POST');
      assert.equal(env.messages.at(-1).token, 'refreshed-token');

      env.win.__baanzonBridge.probePush();
      assert.deepEqual(env.messages.at(-1), {
        type: 'push-support',
        supported: false,
        permission: 'default',
      });

      env.win.__baanzonBridge.subscribePush('vapid-key');
      assert.equal(env.messages.at(-1).type, 'push-subscription');
      assert.equal(env.messages.at(-1).ok, false);
      assert.match(env.messages.at(-1).error, /not supported/i);

      env.win.__baanzonBridge.setRowId('row-9');
      assert.equal(env.storage.get('baanzon.mobileDeviceRowId'), 'row-9');
      const bridge = env.win.__baanzonBridge;
      vm.runInNewContext(BRIDGE_SCRIPT, env.sandbox);
      assert.equal(env.win.__baanzonBridge, bridge);
      const readyAgain = env.messages.filter((m) => m.type === 'ready').at(-1);
      assert.equal(readyAgain.rowId, 'row-9');
      assert.equal(env.storage.get('baanzon.deviceId'), 'device-uuid-1');

      const failing = makeEnv('https://baanzonchat.opraiz.com', null);
      vm.runInNewContext(BRIDGE_SCRIPT, failing.sandbox);
      assert.equal(await failing.win.__baanzonBridge.refreshToken('foreground'), null);
      assert.deepEqual(failing.messages.at(-1), {
        type: 'token',
        token: null,
        reason: 'foreground',
      });
    },
  );

  await check(
    'native push: detects module, stores token on the device row, never pretends',
    async () => {
      assert.equal(loadNotificationsModule(), null);

      const base = {
        token: 'tok',
        rowId: 'row-1',
        platform: 'android' as const,
        appVersion: '1.0.0',
        userAgent: 'UA',
      };
      assert.deepEqual(await syncNativePush({ ...base, notifications: null }), {
        status: 'unavailable',
      });

      const denied = {
        getPermissionsAsync: async () => ({ status: 'denied', granted: false }),
        requestPermissionsAsync: async () => ({ status: 'denied', granted: false }),
        getDevicePushTokenAsync: async () => ({ type: 'android', data: 'never' }),
      };
      assert.equal((await syncNativePush({ ...base, notifications: denied })).status, 'denied');

      const granted = {
        getPermissionsAsync: async () => ({ status: 'granted', granted: true }),
        getDevicePushTokenAsync: async () => ({ type: 'android', data: 'fcm-token-1' }),
      };
      let calls = mockFetch(() => ({
        ok: true,
        status: 200,
        json: async () => ({ id: 'row-1', pushProvider: 'fcm' }),
      }));
      assert.deepEqual(await syncNativePush({ ...base, notifications: granted }), {
        status: 'ok',
        provider: 'fcm',
      });
      assert.equal(calls[0].url, `${APP_URL}/api/devices/row-1`);
      assert.equal(calls[0].init.method, 'PATCH');
      const body = JSON.parse(calls[0].init.body);
      assert.equal(body.pushToken, 'fcm-token-1');
      assert.equal(body.pushProvider, 'fcm');
      assert.equal(calls[0].init.headers.Authorization, 'Bearer tok');

      // Older server drops the push fields: report unsupported instead of ok.
      mockFetch(() => ({ ok: true, status: 200, json: async () => ({ id: 'row-1' }) }));
      assert.equal(
        (await syncNativePush({ ...base, notifications: granted })).status,
        'unsupported',
      );

      mockFetch(() => ({ ok: false, status: 401 }));
      assert.equal(
        (await syncNativePush({ ...base, notifications: granted })).status,
        'unauthorized',
      );

      const expoFallback = {
        getPermissionsAsync: async () => ({ status: 'granted', granted: true }),
        getDevicePushTokenAsync: async () => {
          throw new Error('no native push');
        },
        getExpoPushTokenAsync: async () => ({ data: 'ExponentPushToken[abc]' }),
      };
      calls = mockFetch(() => ({
        ok: true,
        status: 200,
        json: async () => ({ pushProvider: 'expo' }),
      }));
      assert.deepEqual(
        await syncNativePush({ ...base, projectId: 'project-1', notifications: expoFallback }),
        { status: 'ok', provider: 'expo' },
      );
      assert.equal(JSON.parse(calls[0].init.body).pushProvider, 'expo');
      assert.equal(
        (await syncNativePush({ ...base, notifications: expoFallback })).status,
        'unsupported',
      );

      // Native module detection: expo-notifications linked -> modules appear on globalThis.expo.
      const g = globalThis as { expo?: unknown };
      g.expo = {
        modules: {
          ExpoPushTokenManager: { getDevicePushTokenAsync: async () => 'apns-token-9' },
          ExpoNotificationPermissionsModule: {
            getPermissionsAsync: async () => ({ status: 'granted', granted: true }),
          },
        },
      };
      try {
        calls = mockFetch(() => ({
          ok: true,
          status: 200,
          json: async () => ({ pushProvider: 'apns' }),
        }));
        const detected = await syncNativePush({ ...base, platform: 'ios' });
        assert.deepEqual(detected, { status: 'ok', provider: 'apns' });
        assert.equal(JSON.parse(calls[0].init.body).pushToken, 'apns-token-9');
      } finally {
        delete g.expo;
      }
    },
  );

  await check('share plugin: patches MainActivity once and maps share text to /share', () => {
    const template = [
      'package com.opraiz.baanzonchat',
      '',
      'import android.os.Build',
      'import android.os.Bundle',
      '',
      'class MainActivity : ReactActivity() {',
      '  override fun onCreate(savedInstanceState: Bundle?) {',
      '    setTheme(R.style.AppTheme);',
      '    super.onCreate(null)',
      '  }',
      '}',
    ].join('\n');
    const patched = sharePlugin.applyShareTextPatches(template);
    assert.match(patched, /import android\.content\.Intent/);
    assert.match(patched, /baanzonShareTextToIntentData\(intent\)/);
    assert.match(patched, /override fun onNewIntent\(intent: Intent\)/);
    assert.match(patched, /Intent\.ACTION_SEND/);
    assert.match(patched, /Intent\.EXTRA_TEXT/);
    assert.match(patched, /baanzonchat:\/\/share\?text=/);
    assert.equal(sharePlugin.applyShareTextPatches(patched), patched);
    assert.equal(patched.match(/baanzonShareTextToIntentData\(intent\)/g)?.length, 2);
  });

  globalThis.fetch = originalFetch;
  console.log(`selfcheck passed: ${checks.length} groups`);
  for (const name of checks) {
    console.log(`  ok  ${name}`);
  }
}

run().catch((error) => {
  globalThis.fetch = originalFetch;
  console.error(error);
  process.exit(1);
});
