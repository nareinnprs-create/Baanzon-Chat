import { normalizeEnvValue } from '../../security/env';

export interface McpCatalogTrustPolicy {
  /** When false, legacy behavior is preserved and all remote catalog installs are allowed. */
  enforce: boolean;
  /** Lowercase hostnames; `*.example.com` matches subdomains only. Empty means deny all remote. */
  allowedRemoteHosts: string[];
}

export type McpRemoteTrustDecision =
  | { allowed: true }
  | {
      allowed: false;
      reason:
        | 'missing_url'
        | 'invalid_url'
        | 'insecure_url'
        | 'credentials_in_url'
        | 'host_not_allowed';
    };

const ENFORCE_VALUES = new Set(['enforce', 'strict', 'true', '1', 'on', 'enabled']);
const REMOTE_TRANSPORTS = new Set(['streamable-http', 'sse', 'websocket', 'http', 'https']);
const HOSTNAME_PATTERN =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

function normalizeHost(value: string): string | null {
  const trimmed = value.trim().toLowerCase().replace(/\.$/, '');
  if (!trimmed) {
    return null;
  }
  if (trimmed.startsWith('*.')) {
    const base = trimmed.slice(2);
    return HOSTNAME_PATTERN.test(base) ? `*.${base}` : null;
  }
  return HOSTNAME_PATTERN.test(trimmed) ? trimmed : null;
}

export function normalizeAllowedRemoteHosts(hosts: readonly string[]): string[] {
  const normalized = new Set<string>();
  for (const host of hosts) {
    const value = normalizeHost(host);
    if (value) {
      normalized.add(value);
    }
  }
  return [...normalized];
}

/**
 * Resolves the catalog remote trust policy. Disabled unless explicitly enforced.
 * When enforced and `MCP_CATALOG_ALLOWED_REMOTE_HOSTS` is unset, the built-in
 * catalog's remote hosts are the allowlist; setting it to an empty string denies
 * every remote install (fail closed).
 */
export function resolveMcpCatalogTrustPolicy(
  env: NodeJS.ProcessEnv = process.env,
  defaultAllowedHosts: readonly string[] = [],
): McpCatalogTrustPolicy {
  const configuredPolicy = normalizeEnvValue(env.MCP_CATALOG_REMOTE_TRUST_POLICY);
  const enforce =
    configuredPolicy === ''
      ? normalizeEnvValue(env.NODE_ENV) === 'production'
      : ENFORCE_VALUES.has(configuredPolicy);
  const configured = env.MCP_CATALOG_ALLOWED_REMOTE_HOSTS;
  const hosts = configured === undefined ? defaultAllowedHosts : configured.split(',');
  return { enforce, allowedRemoteHosts: normalizeAllowedRemoteHosts(hosts) };
}

export function isRemoteMcpConfig(config: unknown): boolean {
  if (config == null || typeof config !== 'object' || Array.isArray(config)) {
    return false;
  }
  const record = config as Record<string, unknown>;
  if (typeof record.url === 'string' && record.url.trim() !== '') {
    return true;
  }
  const transport = String(record.type ?? record.transport ?? '')
    .trim()
    .toLowerCase();
  return REMOTE_TRANSPORTS.has(transport);
}

function hostAllowed(hostname: string, allowed: readonly string[]): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return allowed.some((entry) => {
    if (entry.startsWith('*.')) {
      const suffix = entry.slice(1); // ".example.com"
      return host.endsWith(suffix) && host.length > suffix.length;
    }
    return host === entry;
  });
}

export function evaluateRemoteMcpConfig(
  config: unknown,
  policy: McpCatalogTrustPolicy,
): McpRemoteTrustDecision {
  if (!policy.enforce) {
    return { allowed: true };
  }
  if (!isRemoteMcpConfig(config)) {
    return { allowed: true };
  }
  const record = config as Record<string, unknown>;
  const rawUrl = typeof record.url === 'string' ? record.url.trim() : '';
  if (!rawUrl) {
    return { allowed: false, reason: 'missing_url' };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { allowed: false, reason: 'invalid_url' };
  }
  if (parsed.protocol !== 'https:') {
    return { allowed: false, reason: 'insecure_url' };
  }
  if (parsed.username || parsed.password) {
    return { allowed: false, reason: 'credentials_in_url' };
  }
  if (!hostAllowed(parsed.hostname, policy.allowedRemoteHosts)) {
    return { allowed: false, reason: 'host_not_allowed' };
  }
  return { allowed: true };
}
