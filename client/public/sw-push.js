/* Shared service-worker helper: web push notifications and the offline
 * navigation fallback. Imported by the Workbox-generated sw.js (through
 * workbox.importScripts) and by the standalone public/sw.js.
 *
 * No model or endpoint metadata is ever present in a push payload — servers
 * send user-facing title/body/link only. */

const OFFLINE_CACHE = 'baanzon-offline-v1';
const OFFLINE_URL = new URL('offline.html', self.registration.scope).href;

const OFFLINE_FALLBACK = {
  offline: "You're offline",
  body: 'Baanzon Chat needs a connection. Check your network and try again - your conversations are safe.',
  retry: 'Try again',
};

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function offlineFallbackResponse() {
  const dict = self.__BAANZON_OFFLINE_I18N__ || {};
  let lang = 'en';
  try {
    lang = (self.navigator && self.navigator.language) || 'en';
  } catch (_err) {
    lang = 'en';
  }
  const base = String(lang).split('-')[0];
  const strings = {
    ...OFFLINE_FALLBACK,
    ...(dict.en || {}),
    ...(dict[lang] || dict[base] || {}),
  };
  const html =
    '<!doctype html><html lang="' +
    escapeHtml(lang) +
    '"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
    escapeHtml(strings.offline) +
    '</title><body style="font-family:system-ui,sans-serif;text-align:center;padding:24px"><h1>' +
    escapeHtml(strings.offline) +
    '</h1><p>' +
    escapeHtml(strings.body) +
    '</p><button type="button" onclick="location.reload()">' +
    escapeHtml(strings.retry) +
    '</button></body></html>';
  return new Response(html, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

self.addEventListener('install', (event) => {
  // Keep a copy outside Workbox's versioned precache so the navigation
  // fallback survives a precache revision bump and works in standalone mode.
  event.waitUntil(
    caches
      .open(OFFLINE_CACHE)
      .then((cache) => cache.add(OFFLINE_URL))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

/** Navigation requests only: network first, cached offline page on failure.
 *  Workbox leaves navigations alone (`navigateFallback: null`) because the
 *  server mutates index.html per request; this catch handler only runs when
 *  the network request itself fails. */
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate') {
    return;
  }
  event.respondWith(
    fetch(request).catch(() =>
      caches
        .match(OFFLINE_URL, { ignoreSearch: true })
        .then((cached) => cached || offlineFallbackResponse()),
    ),
  );
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_err) {
    payload = {};
  }
  const title = typeof payload.title === 'string' && payload.title ? payload.title : 'Baanzon Chat';
  const link = typeof payload.link === 'string' && payload.link ? payload.link : '/';
  const options = {
    body: typeof payload.body === 'string' ? payload.body : undefined,
    icon: new URL('favicon.svg', self.registration.scope).href,
    badge: new URL('favicon.svg', self.registration.scope).href,
    data: { link },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || '/';
  const scope = self.registration.scope;
  let target;
  try {
    target = new URL(link, scope);
    if (target.origin !== new URL(scope).origin) {
      target = new URL(scope);
    }
  } catch (_err) {
    target = new URL(scope);
  }
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        const url = new URL(client.url);
        if (url.pathname === target.pathname && 'focus' in client) {
          return client.focus();
        }
      }
      const existing = clientList.find((client) => 'focus' in client);
      if (existing) {
        return Promise.resolve(existing.focus()).then((focused) => {
          if ('navigate' in existing) {
            return existing.navigate(target.href).catch(() => focused);
          }
          return focused;
        });
      }
      return self.clients.openWindow(target.href);
    }),
  );
});
