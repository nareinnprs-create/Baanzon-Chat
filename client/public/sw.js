/* Standalone/dev service worker. Production builds emit the Workbox-generated
 * sw.js, which imports the same sw-push.js helper for push and offline
 * navigation fallback. */
importScripts('sw-push.js');
