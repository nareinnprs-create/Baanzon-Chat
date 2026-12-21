import dns from 'node:dns';
import net from 'node:net';
import type { BrowserAgentSettings } from './config';
import type { BrowserAction } from './types';
import { BrowserPolicyError } from './errors';

export type BrowserPolicyCode =
  | 'invalid_url'
  | 'protocol_not_allowed'
  | 'credentials_not_allowed'
  | 'origin_not_allowed'
  | 'private_network_blocked'
  | 'dns_failed';

export type UrlPolicyResult =
  | { allowed: true; url: string }
  | { allowed: false; code: BrowserPolicyCode; error: string };

export interface DnsAddress {
  address: string;
  family?: number;
}

export interface PolicyDeps {
  lookup?: (hostname: string) => Promise<DnsAddress[]>;
}

async function defaultLookup(hostname: string): Promise<DnsAddress[]> {
  return await dns.promises.lookup(hostname, { all: true, verbatim: true });
}

function parseIPv4(ip: string): number[] | null {
  if (net.isIPv4(ip) === false) {
    return null;
  }
  const parts = ip.split('.').map((part) => Number(part));
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return null;
  }
  return parts;
}

function parseIPv6(raw: string): number[] | null {
  let ip = raw.toLowerCase();
  const zone = ip.indexOf('%');
  if (zone >= 0) {
    ip = ip.slice(0, zone);
  }
  if (ip.startsWith('[') && ip.endsWith(']')) {
    ip = ip.slice(1, -1);
  }
  if (ip.includes('.')) {
    const lastColon = ip.lastIndexOf(':');
    if (lastColon < 0) {
      return null;
    }
    const v4 = parseIPv4(ip.slice(lastColon + 1));
    if (!v4) {
      return null;
    }
    const high = ((v4[0] << 8) | v4[1]).toString(16);
    const low = ((v4[2] << 8) | v4[3]).toString(16);
    ip = `${ip.slice(0, lastColon + 1)}${high}:${low}`;
  }
  const halves = ip.split('::');
  if (halves.length > 2) {
    return null;
  }
  const parseGroups = (part: string): number[] | null => {
    if (part === '') {
      return [];
    }
    const groups: number[] = [];
    for (const group of part.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(group)) {
        return null;
      }
      groups.push(parseInt(group, 16));
    }
    return groups;
  };
  const head = parseGroups(halves[0]);
  if (!head) {
    return null;
  }
  if (halves.length === 1) {
    return head.length === 8 ? head : null;
  }
  const tail = parseGroups(halves[1]);
  if (!tail) {
    return null;
  }
  const missing = 8 - head.length - tail.length;
  if (missing < 1) {
    return null;
  }
  return [...head, ...new Array<number>(missing).fill(0), ...tail];
}

export function isPrivateIPv4(ip: string): boolean {
  const octets = parseIPv4(ip);
  if (!octets) {
    return false;
  }
  const [a, b, c] = octets;
  if (a === 0) {
    return true;
  }
  if (a === 10) {
    return true;
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return true;
  }
  if (a === 127) {
    return true;
  }
  if (a === 169 && b === 254) {
    return true;
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return true;
  }
  if (a === 192 && b === 0 && (c === 0 || c === 2)) {
    return true;
  }
  if (a === 192 && b === 88 && c === 99) {
    return true;
  }
  if (a === 192 && b === 168) {
    return true;
  }
  if (a === 198 && (b === 18 || b === 19)) {
    return true;
  }
  if (a === 198 && b === 51 && c === 100) {
    return true;
  }
  if (a === 203 && b === 0 && c === 113) {
    return true;
  }
  if (a >= 224) {
    return true;
  }
  return false;
}

export function isPrivateIPv6(raw: string): boolean {
  const groups = parseIPv6(raw);
  if (!groups) {
    return false;
  }
  const ipv4FromGroups = (high: number, low: number): string =>
    `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;

  if (groups.every((group) => group === 0)) {
    return true;
  }
  if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) {
    return true;
  }
  if ((groups[0] & 0xfe00) === 0xfc00) {
    return true;
  }
  if ((groups[0] & 0xffc0) === 0xfe80) {
    return true;
  }
  if ((groups[0] & 0xff00) === 0xff00) {
    return true;
  }
  if (groups[0] === 0x2001 && groups[1] === 0x0db8) {
    return true;
  }
  if (groups[0] === 0x0100 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0) {
    return true;
  }
  /** IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible (::a.b.c.d) addresses. */
  if (groups.slice(0, 5).every((group) => group === 0)) {
    if (groups[5] === 0xffff || (groups[5] === 0 && (groups[6] !== 0 || groups[7] !== 0))) {
      return isPrivateIPv4(ipv4FromGroups(groups[6], groups[7]));
    }
  }
  /** NAT64 well-known prefix 64:ff9b::/96 embeds an IPv4 address. */
  if (
    groups[0] === 0x0064 &&
    groups[1] === 0xff9b &&
    groups.slice(2, 6).every((group) => group === 0)
  ) {
    return isPrivateIPv4(ipv4FromGroups(groups[6], groups[7]));
  }
  /** 6to4 2002::/16 embeds an IPv4 address in groups 1-2. */
  if (groups[0] === 0x2002) {
    return isPrivateIPv4(ipv4FromGroups(groups[1], groups[2]));
  }
  return false;
}

export function isPrivateIp(raw: string): boolean {
  const ip = raw.trim();
  if (net.isIPv4(ip)) {
    return isPrivateIPv4(ip);
  }
  if (net.isIPv6(ip) || ip.includes(':')) {
    return isPrivateIPv6(ip);
  }
  return false;
}

interface ParsedOriginPattern {
  protocol: string;
  host: string;
  port: string;
  wildcard: boolean;
}

function normalizePort(protocol: string, port: string): string {
  if ((protocol === 'https:' && port === '443') || (protocol === 'http:' && port === '80')) {
    return '';
  }
  return port;
}

function parseOriginPattern(pattern: string): ParsedOriginPattern | null {
  let raw = pattern.trim().toLowerCase();
  if (!raw) {
    return null;
  }
  if (!raw.includes('://')) {
    raw = `https://${raw}`;
  }
  const schemeEnd = raw.indexOf('://');
  const protocol = raw.slice(0, schemeEnd + 1);
  if (protocol !== 'http:' && protocol !== 'https:') {
    return null;
  }
  let rest = raw.slice(schemeEnd + 3);
  const slash = rest.indexOf('/');
  if (slash >= 0) {
    rest = rest.slice(0, slash);
  }
  if (!rest || rest.includes('@')) {
    return null;
  }
  let host = rest;
  let port = '';
  if (rest.startsWith('[')) {
    const close = rest.indexOf(']');
    if (close < 0) {
      return null;
    }
    host = rest.slice(0, close + 1);
    if (rest[close + 1] === ':') {
      port = rest.slice(close + 2);
    }
  } else {
    const colon = rest.lastIndexOf(':');
    if (colon >= 0) {
      host = rest.slice(0, colon);
      port = rest.slice(colon + 1);
    }
  }
  if (!host) {
    return null;
  }
  if (host.startsWith('*.')) {
    return { protocol, host: host.slice(2), port: normalizePort(protocol, port), wildcard: true };
  }
  if (host.includes('*')) {
    return null;
  }
  return { protocol, host, port: normalizePort(protocol, port), wildcard: false };
}

export function isOriginAllowed(url: URL, allowedOrigins: readonly string[]): boolean {
  if (allowedOrigins.length === 0) {
    return false;
  }
  const host = url.hostname.toLowerCase();
  const port = normalizePort(url.protocol, url.port);
  for (const entry of allowedOrigins) {
    const pattern = parseOriginPattern(entry);
    if (!pattern || pattern.protocol !== url.protocol || pattern.port !== port) {
      continue;
    }
    if (pattern.wildcard) {
      if (host === pattern.host || host.endsWith(`.${pattern.host}`)) {
        return true;
      }
    } else if (host === pattern.host) {
      return true;
    }
  }
  return false;
}

function isLocalhostHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'localhost' || host.endsWith('.localhost');
}

/**
 * Validates a URL against the origin allowlist, protocol rules and the private
 * network deny policy (including DNS resolution of every returned address).
 */
export async function checkUrlPolicy(
  rawUrl: string,
  settings: BrowserAgentSettings,
  deps: PolicyDeps = {},
): Promise<UrlPolicyResult> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { allowed: false, code: 'invalid_url', error: `Invalid URL: ${rawUrl}` };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return {
      allowed: false,
      code: 'protocol_not_allowed',
      error: `Only http and https URLs are allowed (got ${url.protocol})`,
    };
  }
  if (url.username || url.password) {
    return {
      allowed: false,
      code: 'credentials_not_allowed',
      error: 'URLs with embedded credentials are not allowed',
    };
  }
  if (!isOriginAllowed(url, settings.allowedOrigins)) {
    return {
      allowed: false,
      code: 'origin_not_allowed',
      error: `Origin ${url.origin} is not in the browser agent allowlist`,
    };
  }

  const host = url.hostname.toLowerCase();
  const bareHost = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  const literalFamily = net.isIP(bareHost);
  if (literalFamily !== 0) {
    if (isPrivateIp(bareHost) && !settings.allowPrivateNetwork) {
      return {
        allowed: false,
        code: 'private_network_blocked',
        error: `Private or loopback address ${bareHost} is blocked`,
      };
    }
    return { allowed: true, url: url.toString() };
  }

  if (isLocalhostHostname(host)) {
    if (!settings.allowPrivateNetwork) {
      return {
        allowed: false,
        code: 'private_network_blocked',
        error: 'Localhost targets are blocked unless allowPrivateNetwork is enabled',
      };
    }
    return { allowed: true, url: url.toString() };
  }

  const lookup = deps.lookup ?? defaultLookup;
  let addresses: DnsAddress[];
  try {
    addresses = await lookup(host);
  } catch {
    return {
      allowed: false,
      code: 'dns_failed',
      error: `Could not resolve host ${host}`,
    };
  }
  if (!Array.isArray(addresses) || addresses.length === 0) {
    return {
      allowed: false,
      code: 'dns_failed',
      error: `Could not resolve host ${host}`,
    };
  }
  if (!settings.allowPrivateNetwork) {
    const blocked = addresses.find((entry) => isPrivateIp(entry.address));
    if (blocked) {
      return {
        allowed: false,
        code: 'private_network_blocked',
        error: `Host ${host} resolves to blocked private address ${blocked.address}`,
      };
    }
  }
  return { allowed: true, url: url.toString() };
}

/** Throws a {@link BrowserPolicyError} when an action targets a disallowed URL. */
export async function assertActionAllowed(
  action: BrowserAction,
  settings: BrowserAgentSettings,
  deps: PolicyDeps = {},
): Promise<void> {
  if (action.type === 'navigate') {
    if (!action.url) {
      throw new BrowserPolicyError('navigate requires a url', 'invalid_url');
    }
    const result = await checkUrlPolicy(action.url, settings, deps);
    if (!result.allowed) {
      throw new BrowserPolicyError(result.error, result.code);
    }
    return;
  }
  if (action.type === 'openTab' && action.url) {
    const result = await checkUrlPolicy(action.url, settings, deps);
    if (!result.allowed) {
      throw new BrowserPolicyError(result.error, result.code);
    }
  }
}
