import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { buildRequestAuditContext, isPlainObject, resolveCaller } from './shared';

export interface SsoProviderStatus {
  id: 'google' | 'github' | 'discord' | 'facebook' | 'apple' | 'openid' | 'saml' | 'ldap';
  enabled: boolean;
}

export interface SsoRoleMapping {
  defaultRole: string;
  mappings: Record<string, string>;
  updatedBy?: string;
  updatedAt?: string;
}

export const DEFAULT_SSO_ROLE_MAPPING: SsoRoleMapping = {
  defaultRole: 'USER',
  mappings: {},
};

export const SSO_EXTERNAL_IDP_BOUNDARY =
  'Login (OIDC/SAML/LDAP/social) is configured through server env/config; user and group provisioning is handled by SCIM. This API manages non-secret provider status and IdP-role to Baanzon-role mapping only.';

export interface SsoHandlerDeps {
  getRoleMapping: (tenantId: string | undefined) => Promise<SsoRoleMapping | null>;
  setRoleMapping: (
    tenantId: string | undefined,
    mapping: SsoRoleMapping,
  ) => Promise<SsoRoleMapping>;
  checkRoleExists?: (name: string) => Promise<boolean>;
  env?: NodeJS.ProcessEnv;
  audit?: (entry: {
    action: 'enterprise.sso_role_mapping_updated';
    actorId: string;
    actorName: string;
    tenantId?: string;
    target: { type: string; id?: string; name?: string };
    metadata?: Record<string, string | number | boolean | null>;
    context?: Record<string, string | undefined>;
  }) => Promise<void> | void;
  logger?: { error: (...args: unknown[]) => void; warn: (...args: unknown[]) => void };
}

const hasEnv = (env: NodeJS.ProcessEnv, key: string): boolean => Boolean(env[key]?.trim());

function providerStatuses(env: NodeJS.ProcessEnv): SsoProviderStatus[] {
  const openidEnabled =
    hasEnv(env, 'OPENID_CLIENT_ID') &&
    (hasEnv(env, 'OPENID_USE_PKCE') || hasEnv(env, 'OPENID_CLIENT_SECRET')) &&
    hasEnv(env, 'OPENID_ISSUER') &&
    hasEnv(env, 'OPENID_SESSION_SECRET');
  const samlEnabled =
    hasEnv(env, 'SAML_ENTRY_POINT') &&
    hasEnv(env, 'SAML_ISSUER') &&
    hasEnv(env, 'SAML_CERT') &&
    hasEnv(env, 'SAML_SESSION_SECRET');
  return [
    {
      id: 'google',
      enabled: hasEnv(env, 'GOOGLE_CLIENT_ID') && hasEnv(env, 'GOOGLE_CLIENT_SECRET'),
    },
    {
      id: 'github',
      enabled: hasEnv(env, 'GITHUB_CLIENT_ID') && hasEnv(env, 'GITHUB_CLIENT_SECRET'),
    },
    {
      id: 'discord',
      enabled: hasEnv(env, 'DISCORD_CLIENT_ID') && hasEnv(env, 'DISCORD_CLIENT_SECRET'),
    },
    {
      id: 'facebook',
      enabled: hasEnv(env, 'FACEBOOK_CLIENT_ID') && hasEnv(env, 'FACEBOOK_CLIENT_SECRET'),
    },
    {
      id: 'apple',
      enabled:
        hasEnv(env, 'APPLE_CLIENT_ID') &&
        hasEnv(env, 'APPLE_TEAM_ID') &&
        hasEnv(env, 'APPLE_KEY_ID') &&
        hasEnv(env, 'APPLE_PRIVATE_KEY_PATH'),
    },
    { id: 'openid', enabled: openidEnabled },
    { id: 'saml', enabled: !openidEnabled && samlEnabled },
    { id: 'ldap', enabled: hasEnv(env, 'LDAP_URL') && hasEnv(env, 'LDAP_USER_SEARCH_BASE') },
  ];
}

function validateRoleMapping(
  input: unknown,
): { ok: true; value: SsoRoleMapping } | { ok: false; error: string } {
  if (!isPlainObject(input)) return { ok: false, error: 'Invalid role mapping payload' };
  const defaultRole =
    typeof input.defaultRole === 'string' && input.defaultRole.trim()
      ? input.defaultRole.trim()
      : 'USER';
  if (defaultRole.length > 80) return { ok: false, error: 'defaultRole is too long' };
  const mappingsInput = input.mappings ?? {};
  if (!isPlainObject(mappingsInput)) {
    return { ok: false, error: 'mappings must be an object of IdP role to Baanzon role' };
  }
  const mappings: Record<string, string> = {};
  for (const [idpRole, appRole] of Object.entries(mappingsInput)) {
    const key = idpRole.trim();
    if (!key || key.length > 120) {
      return { ok: false, error: 'IdP role keys must be 1-120 characters' };
    }
    if (typeof appRole !== 'string' || !appRole.trim() || appRole.trim().length > 80) {
      return { ok: false, error: `Invalid Baanzon role for IdP role "${key}"` };
    }
    mappings[key] = appRole.trim();
  }
  return { ok: true, value: { defaultRole, mappings } };
}

export function createSsoHandlers(deps: SsoHandlerDeps) {
  const env = deps.env ?? process.env;
  const logger = deps.logger ?? { error: () => undefined, warn: () => undefined };

  async function getSso(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const stored = await deps.getRoleMapping(caller.tenantId);
      const roleMapping = stored ?? { ...DEFAULT_SSO_ROLE_MAPPING };
      return res.status(200).json({
        providers: providerStatuses(env),
        roleMapping,
        externalIdpBoundary: SSO_EXTERNAL_IDP_BOUNDARY,
      });
    } catch (err) {
      logger.error('[enterprise] get SSO config error', err);
      return res.status(500).json({ error: 'Failed to load SSO configuration' });
    }
  }

  async function getRoleMapping(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const stored = await deps.getRoleMapping(caller.tenantId);
      return res.status(200).json({ roleMapping: stored ?? { ...DEFAULT_SSO_ROLE_MAPPING } });
    } catch (err) {
      logger.error('[enterprise] get SSO role mapping error', err);
      return res.status(500).json({ error: 'Failed to load SSO role mapping' });
    }
  }

  async function setRoleMappingHandler(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const parsed = validateRoleMapping(req.body);
      if (!parsed.ok) return res.status(400).json({ error: parsed.error });
      if (deps.checkRoleExists) {
        const roles = new Set([parsed.value.defaultRole, ...Object.values(parsed.value.mappings)]);
        for (const role of roles) {
          if (!(await deps.checkRoleExists(role))) {
            return res.status(400).json({ error: `Role not found: ${role}` });
          }
        }
      }
      const saved = await deps.setRoleMapping(caller.tenantId, parsed.value);
      if (deps.audit) {
        try {
          await deps.audit({
            action: 'enterprise.sso_role_mapping_updated',
            actorId: caller.userId,
            actorName: caller.name,
            tenantId: caller.tenantId,
            target: { type: 'sso_role_mapping', name: 'role-mapping' },
            metadata: {
              defaultRole: saved.defaultRole,
              mappingCount: Object.keys(saved.mappings).length,
            },
            context: buildRequestAuditContext(req),
          });
        } catch (err) {
          logger.warn('[enterprise] SSO audit failed', err);
        }
      }
      return res.status(200).json({ roleMapping: saved });
    } catch (err) {
      logger.error('[enterprise] set SSO role mapping error', err);
      return res.status(500).json({ error: 'Failed to save SSO role mapping' });
    }
  }

  return { getSso, getRoleMapping, setRoleMapping: setRoleMappingHandler };
}
