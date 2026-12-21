/**
 * Configuration helpers shared by the service worker, popup, side panel and
 * options page. Everything here is pure so it can be unit-tested in Node.
 */

export const DEFAULT_SERVER_URL = 'https://baanzonchat.opraiz.com';

export const STORAGE_KEYS = {
  serverUrl: 'serverUrl',
  apiKey: 'apiKey',
  model: 'model',
};

export const PENDING_ASK_KEY = 'pendingAsk';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function isLoopbackHost(hostname) {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase());
}

/**
 * Validates and normalizes a user-entered Baanzon server URL.
 * - Adds https:// when the scheme is omitted.
 * - Allows http:// only for loopback hosts (local development).
 * - Rejects embedded credentials, query strings and fragments.
 * - Drops trailing slashes and keeps an optional base path.
 * Throws an Error with a user-facing message when invalid.
 */
export function normalizeServerUrl(input) {
  const raw = String(input ?? '').trim();
  if (!raw) {
    return DEFAULT_SERVER_URL;
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;

  let url;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error('Enter a valid server URL, for example https://baanzonchat.opraiz.com');
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('Only http(s) server URLs are supported.');
  }
  if (url.protocol === 'http:' && !isLoopbackHost(url.hostname)) {
    throw new Error('Use https:// for remote servers (http:// is only allowed for localhost).');
  }
  if (url.username || url.password) {
    throw new Error('Server URL must not contain a username or password.');
  }
  if (url.search || url.hash) {
    throw new Error('Server URL must not contain a query string or fragment.');
  }

  const path = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${path}`;
}

/** True when the value is already a normalized, allowed server URL. */
export function isAllowedServerUrl(value) {
  try {
    return normalizeServerUrl(value) === value;
  } catch {
    return false;
  }
}

/** Joins a normalized server URL and an API path that starts with "/". */
export function buildApiUrl(serverUrl, path) {
  const base = normalizeServerUrl(serverUrl);
  const suffix = String(path ?? '');
  if (!suffix.startsWith('/')) {
    throw new Error('API path must start with "/".');
  }
  return `${base}${suffix}`;
}

/** Only http(s) links without embedded credentials may be opened as external links. */
export function isSafeExternalUrl(value) {
  try {
    const url = new URL(String(value ?? ''));
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** Short label for a server URL ("baanzonchat.opraiz.com" or "localhost:3080"). */
export function serverLabel(serverUrl) {
  try {
    return new URL(normalizeServerUrl(serverUrl)).host;
  } catch {
    return DEFAULT_SERVER_URL.replace(/^https?:\/\//, '');
  }
}
