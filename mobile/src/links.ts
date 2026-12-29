import { APP_ORIGIN, APP_SCHEME, APP_URL } from './config';

const SCHEME_PREFIX = `${APP_SCHEME}://`;
const ORIGIN_PREFIX = APP_ORIGIN.toLowerCase();
/** Whitespace, control characters and backslashes change how OSes and browsers split a URL. */
const UNSAFE_URL_CHARS = /[\u0000-\u0020\u007f\\]/;

export function isWebUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

export function isHandledScheme(url: string): boolean {
  return /^(mailto|tel):/i.test(url);
}

export function isInlineLoadableUrl(url: string): boolean {
  // Cleartext web navigations are never loaded in the app WebView; https only.
  return (
    /^https:\/\//i.test(url) ||
    url.startsWith('about:') ||
    url.startsWith('blob:') ||
    url.startsWith('data:')
  );
}

function isAppOriginUrl(url: string): boolean {
  if (UNSAFE_URL_CHARS.test(url)) {
    return false;
  }
  const lower = url.toLowerCase();
  return (
    lower === ORIGIN_PREFIX ||
    lower.startsWith(`${ORIGIN_PREFIX}/`) ||
    lower.startsWith(`${ORIGIN_PREFIX}?`) ||
    lower.startsWith(`${ORIGIN_PREFIX}#`)
  );
}

/** Maps a `baanzonchat://…` link onto the web app; returns null for anything else. */
export function mapAppLink(raw: string): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const url = raw.trim();
  if (!url || UNSAFE_URL_CHARS.test(url)) {
    return null;
  }
  if (url.slice(0, SCHEME_PREFIX.length).toLowerCase() !== SCHEME_PREFIX) {
    return null;
  }
  const rest = url.slice(SCHEME_PREFIX.length);
  if (rest === '' || rest === '/') {
    return `${APP_URL}/`;
  }
  if (rest.startsWith('//')) {
    return null;
  }
  const path = rest.startsWith('/') ? rest : `/${rest}`;
  const pathname = path.split(/[?#]/, 1)[0];
  if (pathname.split('/').includes('..')) {
    return null;
  }
  const mapped = `${APP_URL}${path}`;
  return isAppOriginUrl(mapped) ? mapped : null;
}

/** Resolves an OS-delivered URL to an in-app web URL, or null when it is not ours. */
export function resolveDeepLink(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const url = raw.trim();
  if (!url) {
    return null;
  }
  if (url.slice(0, SCHEME_PREFIX.length).toLowerCase() === SCHEME_PREFIX) {
    return mapAppLink(url);
  }
  if (!isWebUrl(url) || !isAppOriginUrl(url)) {
    return null;
  }
  const rest = url.replace(/^https?:\/\/[^/?#]*/i, '');
  if (rest.startsWith('/') || rest.startsWith('?') || rest.startsWith('#')) {
    return `${APP_URL}${rest}`;
  }
  return `${APP_URL}/${rest}`;
}
