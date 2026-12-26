import { logger } from '@librechat/data-schemas';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { resolveCaller } from '../enterprise/shared';

export interface AdminConfigStatus {
  registrationEnabled: boolean | null;
  emailLoginEnabled: boolean | null;
  upiConfigured: boolean;
  indiaEnforcementEnabled: boolean;
  enterpriseScimEnabled: boolean;
  enterpriseRetentionConfigured: boolean;
  langfuseConfigured: boolean;
  searchConfigured: boolean;
}

export interface AdminStatusDeps {
  pingDatabase: () => Promise<boolean>;
  getConfig?: (req: ServerRequest) => Promise<unknown> | unknown;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
  version?: string;
  uptimeSeconds?: () => number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function boolFlag(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value !== 'string') return false;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

function optionalBool(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

/**
 * Whitelisted, secret-free summary of runtime configuration for the admin
 * status panel. Never echoes keys, tokens, URLs or raw config values.
 */
export function summarizeAdminConfigStatus(
  config: unknown,
  env: NodeJS.ProcessEnv = process.env,
): AdminConfigStatus {
  const raw = isRecord(config) ? config : {};
  const root = isRecord(raw.config) ? raw.config : raw;
  const registration = isRecord(root.registration) ? root.registration : {};
  const india = isRecord(root.india) ? root.india : {};
  const enforcement = isRecord(india.enforcement) ? india.enforcement : {};
  const enterprise = isRecord(root.enterprise) ? root.enterprise : {};
  const scim = isRecord(enterprise.scim) ? enterprise.scim : {};
  const retention = isRecord(enterprise.retention) ? enterprise.retention : {};
  const envEnabled =
    env.INDIA_ENFORCEMENT_ENABLED != null ? boolFlag(env.INDIA_ENFORCEMENT_ENABLED) : undefined;
  return {
    registrationEnabled: optionalBool(registration.registrationEnabled),
    emailLoginEnabled: optionalBool(registration.emailLoginEnabled),
    upiConfigured: Boolean(env.UPI_VPA?.trim() && env.UPI_PROVIDER?.trim()),
    indiaEnforcementEnabled: envEnabled ?? boolFlag(enforcement.enabled),
    enterpriseScimEnabled: scim.enabled !== false,
    enterpriseRetentionConfigured: Object.keys(retention).length > 0,
    langfuseConfigured: Boolean(env.LANGFUSE_PUBLIC_KEY?.trim() && env.LANGFUSE_SECRET_KEY?.trim()),
    searchConfigured: Boolean(env.MEILI_HOST?.trim()),
  };
}

export function createAdminStatusHandlers(deps: AdminStatusDeps) {
  const env = deps.env ?? process.env;
  const now = deps.now ?? (() => new Date());
  const uptimeSeconds = deps.uptimeSeconds ?? (() => Math.round(process.uptime()));

  async function getStatus(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      let databaseOk = false;
      try {
        databaseOk = Boolean(await deps.pingDatabase());
      } catch (err) {
        logger.warn('[adminStatus] database ping failed:', err);
        databaseOk = false;
      }
      let config: unknown;
      if (deps.getConfig) {
        try {
          config = await deps.getConfig(req);
        } catch (err) {
          logger.warn('[adminStatus] config read failed:', err);
        }
      }
      return res.status(200).json({
        status: databaseOk ? 'ok' : 'degraded',
        time: now().toISOString(),
        uptimeSeconds: uptimeSeconds(),
        version: deps.version ?? null,
        environment: env.NODE_ENV || 'development',
        dependencies: { database: databaseOk ? 'ok' : 'down' },
        config: summarizeAdminConfigStatus(config, env),
      });
    } catch (err) {
      logger.error('[adminStatus] status error:', err);
      return res.status(500).json({ error: 'Failed to load system status' });
    }
  }

  return { getStatus };
}
