/**
 * Enterprise IP allowlist guard. Runs after JWT authentication (chained from
 * requireJwtAuth) so per-user and per-tenant policies can be resolved.
 *
 * Configuration:
 *   ENTERPRISE_IP_ALLOWLIST          comma-separated IP/CIDR list, always enforced
 *   ENTERPRISE_IP_ALLOWLIST_ENABLED  "true" enables DB-backed user/workspace policies
 *
 * Behaviour: no applicable rule -> allow. Once a user, workspace or global rule
 * applies, an unparseable IP, invalid CIDR, empty list or non-matching IP is
 * denied (403) and audited. A DB lookup failure under enforcement is 503.
 *
 * Policy cache is per process with a 30s TTL. Admin mutations call
 * resetIpAllowlistCache() for the handling process only; other replicas pick up
 * changes on TTL expiry (or restart), so keep TTL short / reset all processes
 * if strict immediate revocation across replicas is required.
 */
const POLICY_CACHE_TTL_MS = 30 * 1000;

const cache = new Map();

function resetIpAllowlistCache() {
  cache.clear();
}

function parseGlobalEntries(value) {
  if (typeof value !== 'string') return [];
  return value
    .split(/[\s,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function defaultLogger() {
  try {
    return require('@librechat/data-schemas').logger;
  } catch {
    return { error: () => undefined, warn: () => undefined, debug: () => undefined };
  }
}

function createIpAllowlistMiddleware(deps = {}) {
  const env = deps.env ?? process.env;
  const logger = deps.logger ?? defaultLogger();
  const cacheTtlMs = deps.cacheTtlMs ?? POLICY_CACHE_TTL_MS;

  function api() {
    if (typeof deps.api === 'function') return deps.api();
    return deps.api ?? require('@librechat/api');
  }

  async function loadPoliciesWithCache(userId, tenantId, loader) {
    const key = `${tenantId || ''}:${userId || ''}`;
    const now = Date.now();
    const hit = cache.get(key);
    if (hit && hit.expiresAt > now) {
      return hit.policies;
    }
    const policies = await loader({ userId, tenantId });
    cache.set(key, { policies, expiresAt: now + cacheTtlMs });
    return policies;
  }

  async function defaultLoadPolicies({ tenantId }) {
    const db = require('~/models');
    if (typeof db.listEnterprisePolicies !== 'function') {
      return [];
    }
    return db.listEnterprisePolicies('ip_allowlist', tenantId);
  }

  function defaultAudit(req, user, verdict, ip) {
    try {
      const db = require('~/models');
      if (typeof db.recordAuditEntry !== 'function') return;
      const userId = user?.id ?? user?._id?.toString?.();
      const requestId = req.headers?.['x-request-id'] ?? req.headers?.['x-correlation-id'];
      void Promise.resolve(
        db.recordAuditEntry({
          action: 'enterprise.ip_allowlist_denied',
          outcome: 'failure',
          actor: {
            type: 'user',
            ...(userId ? { id: String(userId) } : {}),
            name: user?.name || user?.email || user?.username || 'unknown',
          },
          target: { type: 'route', id: req.originalUrl || req.path || '' },
          metadata: {
            ip: ip || null,
            source: verdict.source ?? 'unknown',
            policyId: verdict.policyId ?? null,
            reason: verdict.reason ?? null,
          },
          context: {
            ip: ip || undefined,
            userAgent: req.headers?.['user-agent'],
            requestId: typeof requestId === 'string' ? requestId : undefined,
          },
          tenantId: user?.tenantId,
        }),
      ).catch((err) => logger.warn('[enterprise] ip allowlist deny audit failed', err));
    } catch (err) {
      logger.warn('[enterprise] ip allowlist deny audit failed', err);
    }
  }

  async function middleware(req, res, next) {
    const globalEntries = parseGlobalEntries(env.ENTERPRISE_IP_ALLOWLIST);
    const dbEnabled = env.ENTERPRISE_IP_ALLOWLIST_ENABLED === 'true';
    if (globalEntries.length === 0 && !dbEnabled) {
      return next();
    }
    let evaluate;
    let extractIp;
    try {
      const mod = api();
      evaluate = deps.evaluate ?? mod.evaluateIpAllowlist;
      extractIp = deps.extractIp ?? mod.extractRequestIp;
    } catch (err) {
      logger.error('[enterprise] ip allowlist module unavailable', err);
      return res.status(503).json({
        error: 'IP allowlist unavailable',
        code: 'ip_allowlist_unavailable',
      });
    }
    if (typeof evaluate !== 'function' || typeof extractIp !== 'function') {
      return res.status(503).json({
        error: 'IP allowlist unavailable',
        code: 'ip_allowlist_unavailable',
      });
    }
    const user = req.user;
    const userId = user ? (user.id ?? user._id?.toString?.()) : undefined;
    const tenantId = user?.tenantId;
    let policies = [];
    if (dbEnabled && user) {
      try {
        const loader = deps.loadPolicies ?? defaultLoadPolicies;
        policies = await loadPoliciesWithCache(userId, tenantId, loader);
      } catch (err) {
        logger.error('[enterprise] ip allowlist policy lookup failed', err);
        return res.status(503).json({
          error: 'IP allowlist unavailable',
          code: 'ip_allowlist_unavailable',
        });
      }
    }
    const ip = extractIp(req);
    const verdict = evaluate({
      ip,
      userId: userId == null ? undefined : String(userId),
      tenantId,
      globalEntries,
      policies,
    });
    if (verdict.allowed) {
      return next();
    }
    const audit = deps.audit === undefined ? defaultAudit : deps.audit;
    if (typeof audit === 'function') {
      try {
        const result = audit({ req, user, verdict, ip });
        if (result && typeof result.then === 'function') {
          result.catch((err) => logger.warn('[enterprise] ip allowlist deny audit failed', err));
        }
      } catch (err) {
        logger.warn('[enterprise] ip allowlist deny audit failed', err);
      }
    }
    return res.status(403).json({
      error: 'IP address is not allowed',
      code: verdict.code || 'ip_not_allowed',
    });
  }

  middleware.resetCache = resetIpAllowlistCache;
  return middleware;
}

const defaultMiddleware = createIpAllowlistMiddleware();

// loadPoliciesWithCache takes the loader from deps via closure only in the
// default instance; the factory uses deps.loadPolicies ?? defaultLoadPolicies.
function checkIpAllowlist(req, res, next) {
  return defaultMiddleware(req, res, next);
}

module.exports = checkIpAllowlist;
module.exports.createIpAllowlistMiddleware = createIpAllowlistMiddleware;
module.exports.resetIpAllowlistCache = resetIpAllowlistCache;
module.exports.parseGlobalEntries = parseGlobalEntries;
