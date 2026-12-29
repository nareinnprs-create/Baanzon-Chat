const express = require('express');
const {
  createConnectorService,
  createConnectorHandlers,
  createDurableConnectorSyncStore,
  createResidencyEvaluator,
  resolveResidencyDeployment,
} = require('@librechat/api');
const { requireJwtAuth } = require('~/server/middleware');
const methods = require('~/models');

const router = express.Router();
const syncStore =
  typeof createDurableConnectorSyncStore === 'function' &&
  typeof methods.createIndiaRecord === 'function' &&
  typeof methods.listIndiaRecords === 'function'
    ? createDurableConnectorSyncStore(methods)
    : undefined;
const residencyEvaluator = createResidencyEvaluator({
  listPolicies: (tenantId) =>
    typeof methods.listEnterprisePolicies === 'function'
      ? methods.listEnterprisePolicies('data_residency', tenantId)
      : Promise.resolve([]),
  getDeployment: () => resolveResidencyDeployment(undefined, process.env),
});
const service = createConnectorService({
  store: methods,
  env: process.env,
  ...(syncStore ? { syncStore } : {}),
  residencyCheck: async ({ userId, provider }) => {
    let tenantId;
    try {
      const user =
        typeof methods.findUser === 'function' ? await methods.findUser({ _id: userId }) : null;
      tenantId = user?.tenantId;
    } catch {
      return { ok: false, code: 'residency_unavailable', reason: 'tenant_lookup_failed' };
    }
    return residencyEvaluator({ userId, tenantId, provider });
  },
});
const handlers = createConnectorHandlers({ service });

// Provider redirects land here without a bearer token; the signed OAuth state
// binds the callback to the user who started the flow.
router.get('/:provider/oauth/callback', handlers.callback);

router.use(requireJwtAuth);

router.get('/', handlers.list);
router.get('/status', handlers.listStatuses);
router.get('/sync/jobs', handlers.listSyncJobs);
router.get('/sync/logs', handlers.listSyncLogs);
router.get('/:provider', handlers.getProvider);
router.get('/:provider/status', handlers.getProviderStatus);
router.get('/:provider/sync/jobs', handlers.listSyncJobs);
router.get('/:provider/sync/logs', handlers.listSyncLogs);
router.post('/:provider/sync', handlers.startSync);
router.post('/:provider/oauth/start', handlers.startOAuth);
router.post('/:provider/disconnect', handlers.disconnect);
router.get('/:provider/tools', handlers.getTools);
router.post('/:provider/tools/:operation', handlers.executeTool);

module.exports = router;
