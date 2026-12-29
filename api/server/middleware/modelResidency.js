/**
 * Data-residency gate for model inference. Loads the effective user/workspace
 * policy for the request and fails closed with `residency_unavailable` when the
 * deployment/provider region does not satisfy it. Model calls all flow through
 * the configured gateway provider (`RESIDENCY_MODEL_PROVIDER`, default
 * `opraiz`); operators list that provider in the policy's allowedProviders and
 * PROVIDER_REGIONS.
 */
function createModelResidencyMiddleware(deps = {}) {
  const api = deps.api ?? require('@librechat/api');
  const evaluator =
    deps.evaluator ??
    api.createResidencyEvaluator({
      listPolicies:
        deps.listPolicies ??
        ((tenantId) => {
          const db = require('~/models');
          if (typeof db.listEnterprisePolicies !== 'function') {
            return Promise.resolve([]);
          }
          return db.listEnterprisePolicies('data_residency', tenantId);
        }),
      getDeployment:
        deps.getDeployment ?? (() => api.resolveResidencyDeployment(undefined, process.env)),
      getProvider: deps.getProvider ?? (() => process.env.RESIDENCY_MODEL_PROVIDER || 'opraiz'),
    });

  return async function checkModelResidency(req, res, next) {
    try {
      if (typeof deps.enabled === 'function' && !deps.enabled(req)) {
        return next();
      }
      const userId = req.user?.id ?? req.user?._id?.toString?.();
      const tenantId = req.user?.tenantId;
      if (!userId && !tenantId) {
        return next();
      }
      const decision = await evaluator({ userId, tenantId });
      if (!decision.ok) {
        return res.status(451).json({
          error: 'residency_unavailable',
          code: 'residency_unavailable',
          reason: decision.reason,
        });
      }
      return next();
    } catch {
      return res.status(503).json({
        error: 'residency_unavailable',
        code: 'residency_unavailable',
        reason: 'policy_lookup_failed',
      });
    }
  };
}

const checkModelResidency = createModelResidencyMiddleware();

module.exports = checkModelResidency;
module.exports.createModelResidencyMiddleware = createModelResidencyMiddleware;
