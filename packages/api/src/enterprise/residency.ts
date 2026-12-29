/* eslint-disable no-nested-ternary */
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { buildRequestAuditContext, isPlainObject, resolveCaller } from './shared';

export type DataResidencyScope = 'workspace' | 'user';

export interface DataResidencyConstraint {
  region: string;
  storageRegion?: string | null;
  allowedProviders?: string[];
}

export interface DataResidencyPolicy {
  id: string;
  tenantId?: string;
  scope: DataResidencyScope;
  targetId: string;
  enabled: boolean;
  residency: DataResidencyConstraint;
  updatedBy?: string;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface UpsertDataResidencyInput {
  scope: DataResidencyScope;
  targetId: string;
  enabled: boolean;
  residency: DataResidencyConstraint;
  updatedBy: string;
}

/** Operator-supplied facts about where this deployment actually runs. */
export interface DataResidencyDeployment {
  region?: string | null;
  storageRegion?: string | null;
  providerRegions?: Record<string, string>;
}

export interface ResidencyCheck {
  dimension: 'deployment' | 'storage' | 'provider';
  required: string;
  actual: string | null;
  satisfied: boolean;
}

export interface ResidencyEvaluation {
  satisfied: boolean;
  code: 'ok' | 'residency_unavailable';
  region: string;
  checks: ResidencyCheck[];
  unavailable: string[];
}

const REGION_RE = /^[A-Z0-9][A-Z0-9_-]{0,31}$/;
const PROVIDER_RE = /^[a-z0-9._-]{1,40}$/;

export function normalizeRegionCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toUpperCase();
  return REGION_RE.test(normalized) ? normalized : null;
}

export function normalizeResidencyConstraint(
  input: unknown,
): { ok: true; value: DataResidencyConstraint } | { ok: false; error: string } {
  if (!isPlainObject(input)) return { ok: false, error: 'residency must be an object' };
  const region = normalizeRegionCode(input.region);
  if (!region) {
    return {
      ok: false,
      error: 'residency.region must be 1-32 characters (letters, digits, _ or -)',
    };
  }
  let storageRegion: string | null = null;
  if (
    input.storageRegion !== undefined &&
    input.storageRegion !== null &&
    input.storageRegion !== ''
  ) {
    const normalized = normalizeRegionCode(input.storageRegion);
    if (!normalized) {
      return { ok: false, error: 'residency.storageRegion is invalid' };
    }
    storageRegion = normalized;
  }
  let allowedProviders: string[] | undefined;
  if (input.allowedProviders !== undefined) {
    if (!Array.isArray(input.allowedProviders)) {
      return { ok: false, error: 'residency.allowedProviders must be an array' };
    }
    const seen = new Set<string>();
    const providers: string[] = [];
    for (const raw of input.allowedProviders) {
      if (typeof raw !== 'string') {
        return { ok: false, error: 'residency.allowedProviders must contain strings' };
      }
      const provider = raw.trim().toLowerCase();
      if (!PROVIDER_RE.test(provider)) {
        return { ok: false, error: `Invalid provider name: ${raw}` };
      }
      if (!seen.has(provider)) {
        seen.add(provider);
        providers.push(provider);
      }
    }
    if (providers.length > 50) {
      return { ok: false, error: 'residency.allowedProviders allows at most 50 providers' };
    }
    allowedProviders = providers;
  }
  return {
    ok: true,
    value: {
      region,
      ...(storageRegion ? { storageRegion } : {}),
      ...(allowedProviders ? { allowedProviders } : {}),
    },
  };
}

/**
 * Compares a residency constraint with the deployment's actual region,
 * storage region and provider regions. Anything missing or mismatched yields
 * `residency_unavailable`; there is no implicit "assume it is fine".
 */
export function evaluateDataResidency(
  constraint: DataResidencyConstraint,
  deployment: DataResidencyDeployment,
): ResidencyEvaluation {
  const region = normalizeRegionCode(constraint.region) ?? constraint.region;
  const checks: ResidencyCheck[] = [];
  const deploymentRegion = normalizeRegionCode(deployment.region ?? '');
  checks.push({
    dimension: 'deployment',
    required: region,
    actual: deploymentRegion,
    satisfied: deploymentRegion != null && deploymentRegion === region,
  });
  if (constraint.storageRegion) {
    const requiredStorage =
      normalizeRegionCode(constraint.storageRegion) ?? constraint.storageRegion;
    const actualStorage = normalizeRegionCode(deployment.storageRegion ?? '');
    checks.push({
      dimension: 'storage',
      required: requiredStorage,
      actual: actualStorage,
      satisfied: actualStorage != null && actualStorage === requiredStorage,
    });
  }
  for (const provider of constraint.allowedProviders ?? []) {
    const actual = normalizeRegionCode(deployment.providerRegions?.[provider] ?? '');
    checks.push({
      dimension: 'provider',
      required: `${provider}@${region}`,
      actual: actual ? `${provider}@${actual}` : null,
      satisfied: actual != null && actual === region,
    });
  }
  const unavailable = checks
    .filter((check) => !check.satisfied)
    .map((check) => `${check.dimension}:${check.required}`);
  const satisfied = unavailable.length === 0;
  return {
    satisfied,
    code: satisfied ? 'ok' : 'residency_unavailable',
    region,
    checks,
    unavailable,
  };
}

/**
 * Picks a provider that is allowed by the policy and actually configured in
 * the required region; callers must treat `residency_unavailable` as a hard
 * stop rather than falling back to an out-of-region provider.
 */
export function selectProviderForResidency(
  constraint: DataResidencyConstraint,
  deployment: DataResidencyDeployment,
  requestedProvider?: string,
): { ok: true; provider: string } | { ok: false; code: 'residency_unavailable'; reason: string } {
  const region = normalizeRegionCode(constraint.region);
  if (!region) {
    return { ok: false, code: 'residency_unavailable', reason: 'invalid_region' };
  }
  const allowed = constraint.allowedProviders ?? [];
  const providerRegions = deployment.providerRegions ?? {};
  const requested = requestedProvider?.trim().toLowerCase();
  if (requested && allowed.length > 0 && !allowed.includes(requested)) {
    return {
      ok: false,
      code: 'residency_unavailable',
      reason: `provider_not_allowed:${requested}`,
    };
  }
  const candidates = requested
    ? [requested]
    : allowed.length > 0
      ? allowed
      : Object.keys(providerRegions);
  for (const provider of candidates) {
    if (normalizeRegionCode(providerRegions[provider] ?? '') === region) {
      return { ok: true, provider };
    }
  }
  return {
    ok: false,
    code: 'residency_unavailable',
    reason: requested ? `provider_region_unavailable:${requested}` : 'no_provider_in_region',
  };
}

function parseProviderRegions(raw: string | undefined): Record<string, string> | undefined {
  if (!raw || !raw.trim()) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isPlainObject(parsed)) return undefined;
    const out: Record<string, string> = {};
    for (const [provider, value] of Object.entries(parsed)) {
      const key = provider.trim().toLowerCase();
      const region = normalizeRegionCode(value);
      if (key && region) out[key] = region;
    }
    return out;
  } catch {
    return undefined;
  }
}

/**
 * Reads deployment facts from env (`DEPLOYMENT_REGION`/`BAANZON_REGION`,
 * `STORAGE_REGION`, `PROVIDER_REGIONS` JSON) and the parsed config's
 * `cloudfront.storageRegion`. Missing values stay null so evaluation reports
 * `residency_unavailable` instead of guessing.
 */
export function resolveResidencyDeployment(
  config?: Record<string, unknown> | null,
  env: Record<string, string | undefined> = process.env,
): DataResidencyDeployment {
  const cloudfront = isPlainObject(config?.cloudfront) ? config.cloudfront : undefined;
  const region = normalizeRegionCode(env.DEPLOYMENT_REGION || env.BAANZON_REGION || '');
  const storageRegion = normalizeRegionCode(
    env.STORAGE_REGION ||
      (typeof cloudfront?.storageRegion === 'string' ? cloudfront.storageRegion : '') ||
      '',
  );
  const providerRegions = parseProviderRegions(env.PROVIDER_REGIONS);
  return {
    region,
    storageRegion,
    ...(providerRegions ? { providerRegions } : {}),
  };
}

export function resolveEffectiveResidencyPolicy(
  policies: DataResidencyPolicy[],
  context: { userId?: string; tenantId?: string },
): DataResidencyPolicy | undefined {
  const enabled = policies.filter((policy) => policy.enabled !== false);
  return (
    (context.userId
      ? enabled.find((policy) => policy.scope === 'user' && policy.targetId === context.userId)
      : undefined) ??
    (context.tenantId
      ? enabled.find(
          (policy) => policy.scope === 'workspace' && policy.targetId === context.tenantId,
        )
      : undefined)
  );
}

export type ResidencyRoutingResult =
  | { ok: true }
  | {
      ok: false;
      code: 'residency_unavailable';
      reason: string;
      evaluation?: ResidencyEvaluation;
    };

/**
 * Gate an outbound model/connector provider call against the effective
 * residency policy. No effective policy allows the call; a policy that cannot
 * be satisfied or whose allowed providers/regions do not cover the provider
 * fails closed with `residency_unavailable`.
 */
export function evaluateResidencyRouting(input: {
  policy?: DataResidencyPolicy | null;
  deployment: DataResidencyDeployment;
  provider?: string | null;
}): ResidencyRoutingResult {
  const policy = input.policy;
  if (!policy || policy.enabled === false) {
    return { ok: true };
  }
  const evaluation = evaluateDataResidency(policy.residency, input.deployment);
  if (!evaluation.satisfied) {
    return {
      ok: false,
      code: 'residency_unavailable',
      reason: `deployment:${evaluation.unavailable.join(',')}`,
      evaluation,
    };
  }
  const provider = input.provider?.trim().toLowerCase();
  if (provider) {
    const selection = selectProviderForResidency(policy.residency, input.deployment, provider);
    if (!selection.ok) {
      return {
        ok: false,
        code: 'residency_unavailable',
        reason: selection.reason,
        evaluation,
      };
    }
  }
  return { ok: true };
}

export interface ResidencyEvaluatorDeps {
  listPolicies: (tenantId?: string) => Promise<DataResidencyPolicy[]>;
  getDeployment: () => DataResidencyDeployment;
  getProvider?: () => string | undefined;
}

export type ResidencyEvaluator = (context: {
  userId?: string;
  tenantId?: string;
  provider?: string;
}) => Promise<ResidencyRoutingResult>;

/** Builds a reusable resolver+gate over injected policy/deployment providers. */
export function createResidencyEvaluator(deps: ResidencyEvaluatorDeps): ResidencyEvaluator {
  return async (context) => {
    let policies: DataResidencyPolicy[];
    try {
      policies = await deps.listPolicies(context.tenantId);
    } catch {
      return {
        ok: false,
        code: 'residency_unavailable',
        reason: 'policy_lookup_failed',
      };
    }
    const policy = resolveEffectiveResidencyPolicy(policies ?? [], {
      userId: context.userId,
      tenantId: context.tenantId,
    });
    if (!policy) {
      return { ok: true };
    }
    return evaluateResidencyRouting({
      policy,
      deployment: deps.getDeployment(),
      provider: context.provider ?? deps.getProvider?.(),
    });
  };
}

export interface DataResidencyAuditEntry {
  action:
    | 'enterprise.data_residency_updated'
    | 'enterprise.data_residency_deleted'
    | 'enterprise.data_residency_rejected';
  outcome?: 'success' | 'failure';
  actorId?: string;
  actorName?: string;
  tenantId?: string;
  target: { type: string; id?: string; name?: string };
  metadata?: Record<string, string | number | boolean | null>;
  context?: Record<string, string | undefined>;
}

export interface DataResidencyHandlerDeps {
  listPolicies: (tenantId: string | undefined) => Promise<DataResidencyPolicy[]>;
  upsertPolicy: (
    tenantId: string | undefined,
    input: UpsertDataResidencyInput,
  ) => Promise<DataResidencyPolicy>;
  deletePolicy: (tenantId: string | undefined, id: string) => Promise<DataResidencyPolicy | null>;
  getDeployment: (req: ServerRequest) => DataResidencyDeployment;
  audit?: (entry: DataResidencyAuditEntry) => Promise<void> | void;
  logger?: { error: (...args: unknown[]) => void; warn: (...args: unknown[]) => void };
}

function parseScope(value: unknown): DataResidencyScope | undefined {
  return value === 'workspace' || value === 'user' ? value : undefined;
}

export function createDataResidencyHandlers(deps: DataResidencyHandlerDeps) {
  const logger = deps.logger ?? { error: () => undefined, warn: () => undefined };

  async function emitAudit(
    req: ServerRequest,
    caller: { userId: string; name: string; tenantId?: string },
    entry: Omit<DataResidencyAuditEntry, 'actorId' | 'actorName' | 'tenantId' | 'context'>,
  ) {
    if (!deps.audit) return;
    try {
      await deps.audit({
        ...entry,
        actorId: caller.userId,
        actorName: caller.name,
        tenantId: caller.tenantId,
        context: buildRequestAuditContext(req),
      });
    } catch (err) {
      logger.warn('[enterprise] data residency audit failed', err);
    }
  }

  async function listPolicies(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const deployment = deps.getDeployment(req) ?? {};
      const policies = await deps.listPolicies(caller.tenantId);
      return res.status(200).json({
        policies: policies.map((policy) => ({
          ...policy,
          enforcement: evaluateDataResidency(policy.residency, deployment),
        })),
        deployment,
      });
    } catch (err) {
      logger.error('[enterprise] list data residency error', err);
      return res.status(500).json({ error: 'Failed to list data residency policies' });
    }
  }

  async function upsertPolicy(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const body = req.body;
      if (!isPlainObject(body)) return res.status(400).json({ error: 'Invalid request body' });
      const scope = parseScope(body.scope);
      if (!scope) return res.status(400).json({ error: 'scope must be "workspace" or "user"' });
      const targetId = typeof body.targetId === 'string' ? body.targetId.trim() : '';
      if (!targetId) return res.status(400).json({ error: 'targetId is required' });
      if (targetId.length > 128) return res.status(400).json({ error: 'targetId is too long' });
      if (body.enabled !== undefined && typeof body.enabled !== 'boolean') {
        return res.status(400).json({ error: 'enabled must be a boolean' });
      }
      const constraint = normalizeResidencyConstraint(body.residency);
      if (!constraint.ok) return res.status(400).json({ error: constraint.error });
      const deployment = deps.getDeployment(req) ?? {};
      const evaluation = evaluateDataResidency(constraint.value, deployment);
      if (!evaluation.satisfied) {
        await emitAudit(req, caller, {
          action: 'enterprise.data_residency_rejected',
          outcome: 'failure',
          target: { type: 'data_residency_policy', name: `${scope}:${targetId}` },
          metadata: {
            region: constraint.value.region,
            unavailable: evaluation.unavailable.join(', '),
          },
        });
        return res.status(409).json({
          error: 'residency_unavailable',
          code: 'residency_unavailable',
          enforcement: evaluation,
        });
      }
      const policy = await deps.upsertPolicy(caller.tenantId, {
        scope,
        targetId,
        enabled: body.enabled !== false,
        residency: constraint.value,
        updatedBy: caller.userId,
      });
      await emitAudit(req, caller, {
        action: 'enterprise.data_residency_updated',
        target: { type: 'data_residency_policy', id: policy.id, name: `${scope}:${targetId}` },
        metadata: {
          scope,
          targetId,
          region: constraint.value.region,
          storageRegion: constraint.value.storageRegion ?? null,
          enabled: policy.enabled,
        },
      });
      return res.status(200).json({ policy, enforcement: evaluation });
    } catch (err) {
      if (err instanceof Error && /must be|required|duplicate/i.test(err.message)) {
        return res.status(400).json({ error: err.message });
      }
      logger.error('[enterprise] upsert data residency error', err);
      return res.status(500).json({ error: 'Failed to save data residency policy' });
    }
  }

  async function deletePolicy(req: ServerRequest, res: Response) {
    try {
      const caller = resolveCaller(req);
      if (!caller) return res.status(401).json({ error: 'Authentication required' });
      const { id } = req.params as { id?: string };
      if (!id) return res.status(400).json({ error: 'Policy id is required' });
      const policy = await deps.deletePolicy(caller.tenantId, id);
      if (!policy) return res.status(404).json({ error: 'Data residency policy not found' });
      await emitAudit(req, caller, {
        action: 'enterprise.data_residency_deleted',
        target: {
          type: 'data_residency_policy',
          id: policy.id,
          name: `${policy.scope}:${policy.targetId}`,
        },
      });
      return res.status(200).json({ policy });
    } catch (err) {
      logger.error('[enterprise] delete data residency error', err);
      return res.status(500).json({ error: 'Failed to delete data residency policy' });
    }
  }

  return { listPolicies, upsertPolicy, deletePolicy };
}
