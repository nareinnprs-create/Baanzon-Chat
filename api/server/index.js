require('../config/credentials');

const telemetry = require('./telemetry');
const fs = require('fs');
const path = require('path');
require('module-alias')({ base: path.resolve(__dirname, '..') });
const axios = require('axios');
const express = require('express');
const mongoose = require('mongoose');
const passport = require('passport');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const mongoSanitize = require('express-mongo-sanitize');
const { logger, runAsSystem } = require('@librechat/data-schemas');
/** C-4: fail fast on unsupported Node majors before loading the app. */
const REQUIRED_NODE_MAJOR = Number(
  /(\d+)/.exec(String(require('../../package.json').engines?.node ?? '>=24'))?.[1] ?? 24,
);
const runningNodeMajor = Number(String(process.versions.node).split('.')[0]);
if (!Number.isFinite(runningNodeMajor) || runningNodeMajor < REQUIRED_NODE_MAJOR) {
  logger.error(
    `[startup] Node.js >= ${REQUIRED_NODE_MAJOR} is required (found ${process.versions.node}); refusing to start.`,
  );
  process.exit(1);
}
const {
  isEnabled,
  issueCsp,
  apiNotFound,
  createMetrics,
  applyCspNonce,
  createCspPolicy,
  shellCacheHeaders,
  escapeHtmlAttribute,
  ErrorController,
  memoryDiagnostics,
  createSecurityHeaders,
  performStartupChecks,
  handleJsonParseError,
  GenerationJobManager,
  QUERY_DEVTOOLS_HEADER,
  createStreamServices,
  agentStartupIngressMiddleware,
  agentStartupTelemetryMiddleware,
  initializeFileStorage,
  initializeDeploymentSkills,
  initializeDeploymentPlugins,
  getDeploymentPluginSkills,
  getDeploymentPluginHookCapabilities,
  registerDeploymentPluginHooks,
  hasDeploymentPluginHooks,
  hasDeploymentPluginToolApprovalHooks,
  setPluginHookSource,
  loadToolApprovalHooks,
  registerToolApprovalHook,
  createChatFirstApprovalHook,
  CHAT_FIRST_APPROVAL_HOOK_MATCHER,
  maybeInjectQueryDevtoolsBootstrap,
  runBootMigrations,
  verifyBootMigrations,
  warnUploadScanConfig,
  preAuthTenantMiddleware,
  requestContextMiddleware,
  registerShutdownTask,
  getRemainingShutdownMs,
  configureServerTimeouts,
  setupGracefulShutdown,
  updateInterfacePermissions,
  configureMessageFilterRegexValidator,
  configureFileConfigRegexEngine,
  configureAgentEventRuntime,
  createAgentEventTerminalHandler,
  createScheduleWriteGate,
  startCodeEnvironmentLifecycleReconciler,
  waitForKeyvRedisClient,
  warnOnUnreachableDeliveryPaths,
} = require('@librechat/api');
const { connectDb, indexSync } = require('~/db');
const {
  updateAccessPermissions,
  sweepOrphanedPreviews,
  getRoleByName,
  seedDatabase,
} = require('~/models');
const initializeOAuthReconnectManager = require('./services/initializeOAuthReconnectManager');
const { capabilityContextMiddleware } = require('./middleware/roles/capabilities');
const createValidateImageRequest = require('./middleware/validateImageRequest');
const { initializeGitHubSkillSync } = require('./services/Skills/sync');
const { initializeAgentTriggerService } = require('./services/Agents/triggers');
const { resumeAgentEventDetachedAction } = require('./services/Agents/detachedActionResume');
const { initializeScheduleEngine, recordExpiredScheduleApproval } = require('./services/Schedules');
const { startWorkflowScheduler, stopWorkflowScheduler } = require('./services/Workflows/scheduler');
const { startWorkflowRecovery, stopWorkflowRecovery } = require('./services/Workflows/recovery');
const { jwtLogin, ldapLogin, passportLogin } = require('~/strategies');
const { startExpiredFileSweep } = require('./services/Files/process');
const { initializeTaskScheduler } = require('./services/Tasks');
const { checkMigrations } = require('./services/start/migration');
const optionalJwtAuth = require('./middleware/optionalJwtAuth');
const initializeMCPs = require('./services/initializeMCPs');
const { configureSubagentTaskRouting } = require('./services/Endpoints/agents/subagentThreadStore');
const configureSocialLogins = require('./socialLogins');
const createSpaFallback = require('./utils/fallback');
const { getAppConfig } = require('./services/Config');
const staticCache = require('./utils/staticCache');
const createBaanzonCors = require('./middleware/cors');
const noIndex = require('./middleware/noIndex');
const routes = require('./routes');
const { attachVoiceGateway } = require('~/server/services/Voice/voiceGateway');
const agentEventMethods = require('~/models');

/** Route admin file-config MIME patterns through a linear-time engine (ReDoS-safe) on upload. */
configureFileConfigRegexEngine();

/** Reject messageFilter PII patterns the RE2 runtime engine cannot compile, at config load. */
configureMessageFilterRegexValidator();

const { PORT, HOST, ALLOW_SOCIAL_LOGIN, DISABLE_COMPRESSION, TRUST_PROXY } = process.env ?? {};

// Allow PORT=0 to be used for automatic free port assignment
const port = isNaN(Number(PORT)) ? 3080 : Number(PORT);
const host = HOST || 'localhost';
const trusted_proxy = Number(TRUST_PROXY) || 1; /* trust first proxy by default */

/**
 * P2.5 security hardening — Content Security Policy defaults.
 *
 * A nonce-based, SPA-aware CSP already exists (packages/api `createCspPolicy`); it is
 * opt-in via `CSP_ENABLED` and defaults to report-only. We turn it ON by default here,
 * in report-only mode, so the first rollout observes violations without being able to
 * break the shell. An explicit `CSP_ENABLED` / `CSP_REPORT_ONLY` always wins; these
 * aliases only fill the gap for this deployment:
 *   - BAANZON_CSP_ENABLED:     default "true"  → "false" disables CSP entirely.
 *   - BAANZON_CSP_REPORT_ONLY: default "true"  → "false" enforces (== CSP_REPORT_ONLY=false).
 * Env defaults are set in the server entrypoint because the policy is resolved once at
 * startup; a middleware wrapper would only duplicate logic that lives in packages/api.
 * Note: while CSP is on, the SPA shell is sent `no-store` (see shellCacheHeaders).
 */
if (process.env.CSP_ENABLED === undefined) {
  process.env.CSP_ENABLED = process.env.BAANZON_CSP_ENABLED ?? 'true';
}
if (process.env.CSP_REPORT_ONLY === undefined) {
  process.env.CSP_REPORT_ONLY = process.env.BAANZON_CSP_REPORT_ONLY ?? 'true';
}

const app = express();
let serverReady = false;
/** @type {import('@librechat/api').ScheduleEngineState} */
let scheduleEngineState = 'starting';

const SERVER_NOT_READY_CODE = 'SERVER_NOT_READY';
const CHAT_START_RETRY_AFTER_SECONDS = '1';

const rejectChatStartsUntilReady = (req, res, next) => {
  if (serverReady || req.method !== 'POST' || req.path === '/abort') {
    return next();
  }

  res.set('Retry-After', CHAT_START_RETRY_AFTER_SECONDS);
  return res.status(503).json({
    code: SERVER_NOT_READY_CODE,
    error: 'Server is still starting. Please retry shortly.',
  });
};

const rejectScheduleWritesUntilReady = createScheduleWriteGate({
  getState: () => scheduleEngineState,
  retryAfterSeconds: CHAT_START_RETRY_AFTER_SECONDS,
});

const configureGenerationStreams = () => {
  const streamServices = createStreamServices();
  GenerationJobManager.configure({
    ...streamServices,
    cleanupOnComplete: !isEnabled(process.env.STREAM_KEEP_COMPLETED_JOBS),
  });
  GenerationJobManager.setApprovalExpiredHandler(recordExpiredScheduleApproval);
  GenerationJobManager.setTerminalHostActionHandler(
    createAgentEventTerminalHandler(agentEventMethods, {
      resumeDetachedAction: resumeAgentEventDetachedAction,
    }),
  );
  GenerationJobManager.initialize();
  // Stop active generations and close their SSE streams while the HTTP server drains.
  registerShutdownTask(
    'generation job manager prepare',
    () => GenerationJobManager.prepareForShutdown(),
    {
      phase: 'pre-drain',
      priority: 100,
    },
  );
  /** Spend the shutdown budget that is actually left waiting for detached generations to
   *  record their own provider drains, holding back a reserve for the tasks after this one.
   *  Abandoning an unrecorded drain fences the next generation permanently. */
  const destroyGenerationJobManager = () => {
    const remaining = getRemainingShutdownMs();
    return GenerationJobManager.destroy(
      remaining == null
        ? undefined
        : { settlementBudgetMs: Math.max(0, remaining - SHUTDOWN_TEARDOWN_RESERVE_MS) },
    );
  };
  // Tear down stream resources before shared caches and telemetry exporters shut down.
  registerShutdownTask('generation job manager', destroyGenerationJobManager, { priority: 100 });
};

/** Reserved for the shutdown tasks that run after the generation job manager. */
const SHUTDOWN_TEARDOWN_RESERVE_MS = 10_000;

const startServer = async () => {
  await waitForKeyvRedisClient();
  await configureSubagentTaskRouting();
  const { metricsMiddleware, metricsRouter } = createMetrics({
    collectAgentEventActorStorageMetrics: () =>
      runAsSystem(async () => {
        const now = new Date();
        const [receiptMetrics, reconciliationMetrics] = await Promise.all([
          agentEventMethods.getAgentEventActorReceiptStorageMetrics(now),
          agentEventMethods.getAgentEventActorReconciliationStorageMetrics(now),
        ]);
        return {
          ...receiptMetrics,
          pendingReconciliations: reconciliationMetrics.pending,
          oldestPendingAgeSeconds: reconciliationMetrics.oldestPendingAgeSeconds,
        };
      }),
  });
  if (!process.env.METRICS_SECRET) {
    logger.warn('[metrics] METRICS_SECRET is not set - /metrics will return 401 for all requests');
  }

  if (typeof Bun !== 'undefined') {
    axios.defaults.headers.common['Accept-Encoding'] = 'gzip';
  }
  await connectDb();

  logger.info('Connected to MongoDB');
  await runBootMigrations(mongoose.connection);
  const bootMigrationVerification = await verifyBootMigrations(mongoose.connection);
  if (!bootMigrationVerification.ok) {
    throw new Error(
      `Boot migration verification failed; missing ledger entries: ${bootMigrationVerification.missing.join(', ')}`,
    );
  }
  startCodeEnvironmentLifecycleReconciler({ mongoose });
  indexSync().catch((err) => {
    logger.error('[indexSync] Background sync failed:', err);
  });

  app.disable('x-powered-by');
  app.set('trust proxy', trusted_proxy);

  /* Registered ahead of every route so health checks carry the headers too. */
  const securityHeaders = createSecurityHeaders();
  if (securityHeaders) {
    app.use(securityHeaders);
  }

  if (isEnabled(process.env.TRUST_TENANT_HEADER)) {
    logger.warn(
      '[Security] TRUST_TENANT_HEADER is active. Ensure your reverse proxy strips and sets ' +
        'X-Tenant-Id — untrusted clients must not be able to supply it directly.',
    );
  } else if (isEnabled(process.env.TENANT_ISOLATION_STRICT)) {
    logger.warn(
      '[Security] TENANT_ISOLATION_STRICT is active while TRUST_TENANT_HEADER is disabled. ' +
        'Pre-authentication tenant headers will be ignored.',
    );
  }

  await runAsSystem(seedDatabase);
  /* Recover stuck `status: 'pending'` records from a crash mid-render.
   * `runAsSystem` is required — `File` is tenant-isolated and strict
   * mode rejects unscoped queries. Lazy sweep in the preview endpoint
   * covers anything younger than the boot cutoff. */
  runAsSystem(sweepOrphanedPreviews).catch((err) => {
    logger.error('[sweepOrphanedPreviews] Background sweep failed:', err);
  });
  const appConfig = await getAppConfig({ baseOnly: true });
  configureAgentEventRuntime(appConfig?.endpoints?.agents?.eventDriven);
  warnOnUnreachableDeliveryPaths(appConfig);
  warnUploadScanConfig({ warn: (message) => logger.warn(message) });
  initializeFileStorage(appConfig);
  const projectRoot = path.resolve(__dirname, '../..');
  // Plugin hooks execute only when the operator opts in via DEPLOYMENT_PLUGIN_HOOKS;
  // without it, declared hook documents load as parsed-but-inert with a warning.
  await initializeDeploymentPlugins({
    projectRoot,
    hookCapabilities: getDeploymentPluginHookCapabilities(),
  });
  // Hand the run seam its plugin-hook source without a packages/api-internal
  // agents -> plugins import (see agents/hooks/source.ts).
  setPluginHookSource({
    hasHooks: hasDeploymentPluginHooks,
    hasToolApprovalHooks: hasDeploymentPluginToolApprovalHooks,
    register: registerDeploymentPluginHooks,
  });
  await initializeDeploymentSkills({
    projectRoot,
    additionalSkills: getDeploymentPluginSkills(),
  });
  initializeGitHubSkillSync(appConfig);
  const expiredFileSweepTimer = startExpiredFileSweep({
    appConfig,
    loadAppConfig: getAppConfig,
  });
  registerShutdownTask(
    'expired file sweep timer',
    () => {
      if (expiredFileSweepTimer) {
        clearInterval(expiredFileSweepTimer);
      }
    },
    { priority: 40 },
  );
  initializeTaskScheduler();
  // Register any programmatic tool-approval policy hooks declared in
  // `endpoints.agents.toolApproval.hooks`. Honor the `enabled` kill switch: when tool
  // approval is off we pass no hooks, so a disabled endpoint imports/runs nothing (and any
  // previously loaded batch is unregistered). Hooks are read from the BASE config only —
  // they register once, process-wide; per-user/tenant differences belong inside the hook
  // (via its context), not in per-override module lists.
  const toolApproval = appConfig?.endpoints?.agents?.toolApproval;
  await loadToolApprovalHooks(toolApproval?.enabled ? toolApproval.hooks : undefined, {
    basePath: path.resolve(__dirname, '../..'),
  });
  // Unified chat-first approval model: browser, send/share/publish, payment
  // and destructive actions pause for review even under bypass mode.
  registerToolApprovalHook(createChatFirstApprovalHook, {
    matcher: CHAT_FIRST_APPROVAL_HOOK_MATCHER,
  });
  await runAsSystem(async () => {
    await performStartupChecks(appConfig);
    await updateInterfacePermissions({ appConfig, getRoleByName, updateAccessPermissions });
  });

  const indexPath = path.join(appConfig.paths.dist, 'index.html');
  let indexHTML = fs.readFileSync(indexPath, 'utf8');

  // In order to provide support to serving the application in a sub-directory
  // We need to update the base href if the DOMAIN_CLIENT is specified and not the root path
  if (process.env.DOMAIN_CLIENT) {
    const clientUrl = new URL(process.env.DOMAIN_CLIENT);
    const baseHref = clientUrl.pathname.endsWith('/')
      ? clientUrl.pathname
      : `${clientUrl.pathname}/`;
    if (baseHref !== '/') {
      logger.info(`Setting base href to ${baseHref}`);
      indexHTML = indexHTML.replace(/base href="\/"/, `base href="${baseHref}"`);
    }
  }

  const cspPolicy = createCspPolicy();
  const shellCache = shellCacheHeaders(cspPolicy != null);

  const sendIndexHtml = (req, res) => {
    res.set(shellCache);
    res.vary(QUERY_DEVTOOLS_HEADER);

    const lang = req.cookies.lang || req.headers['accept-language']?.split(',')[0] || 'en-US';
    const saneLang = escapeHtmlAttribute(lang);
    let updatedIndexHtml = indexHTML.replace(/lang="en-US"/g, () => `lang="${saneLang}"`);
    updatedIndexHtml = maybeInjectQueryDevtoolsBootstrap(updatedIndexHtml, req);

    /* Nonce last: every injected script above must be stamped too. */
    if (cspPolicy) {
      const csp = issueCsp(cspPolicy);
      res.set(csp.headerName, csp.headerValue);
      updatedIndexHtml = applyCspNonce(updatedIndexHtml, csp.nonce);
    }

    res.type('html');
    res.send(updatedIndexHtml);
  };

  app.get('/health', (_req, res) => res.status(200).send('OK'));
  /* Android TWA digital asset links (Play verification of baanzonchat.opraiz.com). */
  app.get('/.well-known/assetlinks.json', (_req, res) =>
    res.status(200).json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'com.opraiz.baanzonchat',
          sha256_cert_fingerprints: [
            /* Source: Play Console -> App integrity -> App signing certificates,
               exported 2026-12-07. The first two are the upload key
               (baanzon-upload-2, generated 2026-11-27) and the app-signing
               certificate added after the first upload; the rest are the
               additional signing certificates Play lists for this package.
               Every certificate an installed APK can carry must be here, or
               Chrome refuses the TWA and opens a Custom Tab with a URL bar. */
            'EA:98:46:0E:FE:CD:7F:FD:2D:AA:7F:C4:F9:6E:9A:69:B1:B9:99:0E:A4:03:23:1E:AC:4B:D0:80:C5:42:E5:AB',
            'E8:16:29:02:FD:28:DF:EB:A3:C3:47:1D:B5:DB:61:CE:4A:4E:47:B3:08:40:68:37:30:13:0C:3F:7B:EC:E0:13',
            '71:4D:14:13:B9:D9:96:7F:ED:C8:B0:4C:E1:3D:2C:25:27:AA:84:16:2F:37:DB:BB:3A:B1:20:35:1C:66:D1:E3',
            '6C:95:D3:D8:4D:16:D1:0E:2E:FB:A4:6E:49:6F:B2:4A:1B:1E:8A:FC:6D:EB:51:35:E7:71:7B:B5:60:06:88:8B',
            'E9:1C:A4:C9:85:D7:F0:3C:B6:8F:B3:B6:1D:E6:2A:89:FE:86:34:4F:AF:3F:17:AC:79:6C:D1:97:11:30:45:FD',
          ],
        },
      },
    ]),
  );
  /* Privacy policy served as plain HTML (Play listing requires a non-JS URL). */
  app.get('/privacy', (_req, res) => res.sendFile(path.join(__dirname, 'privacy.html')));
  /* Same for the terms of service. */
  app.get('/terms', (_req, res) => res.sendFile(path.join(__dirname, 'terms.html')));
  /* Public account-deletion page (Play data-safety requires the URL). */
  app.get('/data-deletion', (_req, res) =>
    res.sendFile(path.join(__dirname, 'data-deletion.html')),
  );
  app.get('/livez', (_req, res) => res.status(200).send('OK'));
  app.get('/readyz', async (_req, res) => {
    if (!serverReady) {
      return res.status(503).send('NOT_READY');
    }
    const { collectReadinessChecks } = require('./services/health/readyz');
    const { httpStatus, body } = await collectReadinessChecks({ mongoose });
    return res.status(httpStatus).json(body);
  });

  /* Middleware */
  app.use(requestContextMiddleware);
  /** A Trusted Web Activity launch is the only navigation that carries
   *  `Referer: android-app://<package>`; one line per launch makes Play
   *  installs comparable to app opens without the Play Console. The referer
   *  goes in the message because the logger truncates metadata. */
  app.use((req, _res, next) => {
    const referer = req.headers.referer;
    if (typeof referer === 'string' && referer.startsWith('android-app://')) {
      logger.info(`[app] launch referer=${referer} path=${req.path}`);
    }
    next();
  });
  app.use('/api/agents/chat', agentStartupIngressMiddleware);
  app.use(metricsMiddleware);
  app.use(noIndex);
  /* Dodo webhook signatures cover raw bytes: keep this mount before express.json. */
  app.use('/api/billing/webhook', express.raw({ type: '*/*', limit: '256kb' }));
  app.use(
    express.json({
      limit: '3mb',
      verify: (req, _res, buf) => {
        const url = req.originalUrl || '';
        if (url.includes('/india/messaging/') || url.includes('/accounting/webhook')) {
          req.rawBody = buf;
        }
      },
    }),
  );
  app.use(express.urlencoded({ extended: true, limit: '3mb' }));
  app.use(handleJsonParseError);

  /**
   * Express 5 Compatibility: Make req.query writable for mongoSanitize
   * In Express 5, req.query is read-only by default, but express-mongo-sanitize needs to modify it
   */
  app.use((req, _res, next) => {
    Object.defineProperty(req, 'query', {
      ...Object.getOwnPropertyDescriptor(req, 'query'),
      value: req.query,
      writable: true,
    });
    next();
  });

  app.use(mongoSanitize());
  app.use(createBaanzonCors());
  app.use(cookieParser());

  if (!isEnabled(DISABLE_COMPRESSION)) {
    app.use(compression());
  } else {
    console.warn('Response compression has been disabled via DISABLE_COMPRESSION.');
  }

  app.get('/index.html', sendIndexHtml);
  app.use(staticCache(appConfig.paths.dist));
  app.use(staticCache(appConfig.paths.fonts));
  app.use(staticCache(appConfig.paths.assets));

  if (telemetry.enabled) {
    app.use(telemetry.telemetryMiddleware);
  }
  app.use('/api/agents/chat', agentStartupTelemetryMiddleware);

  if (!ALLOW_SOCIAL_LOGIN) {
    console.warn('Social logins are disabled. Set ALLOW_SOCIAL_LOGIN=true to enable them.');
  }

  /* OAUTH */
  app.use(passport.initialize());
  passport.use(jwtLogin());
  passport.use(passportLogin());

  /* LDAP Auth */
  if (process.env.LDAP_URL && process.env.LDAP_USER_SEARCH_BASE) {
    passport.use(ldapLogin);
  }

  if (isEnabled(ALLOW_SOCIAL_LOGIN)) {
    await configureSocialLogins(app);
  }

  /* Per-request capability cache — must be registered before any route that calls hasCapability */
  app.use(capabilityContextMiddleware);

  /* Pre-auth tenant context for unauthenticated routes that need tenant scoping.
   * The reverse proxy / auth gateway sets `X-Tenant-Id` header for multi-tenant deployments. */
  app.use('/oauth', preAuthTenantMiddleware, routes.oauth);
  /* API Endpoints */
  app.use('/api/auth', preAuthTenantMiddleware, routes.auth);
  app.use('/api/insights', routes.insights);
  /* Key-auth ops summary: mounted before the session/capability admin chain. */
  app.use('/api/admin/ops-summary', routes.opsSummary);
  app.use('/api/admin/ops-action', routes.opsAction);
  app.use('/api/admin', routes.adminAuth);
  app.use('/api/admin/config', routes.adminConfig);
  app.use('/api/admin/code-environments', routes.adminCodeEnvironments);
  app.use('/api/code-environments', routes.codeEnvironments);
  app.use('/api/coding-agent', routes.codingAgent);
  app.use('/api/admin/langfuse', routes.adminLangfuse);
  app.use('/api/admin/grants', routes.adminGrants);
  app.use('/api/admin/groups', routes.adminGroups);
  app.use('/api/admin/roles', routes.adminRoles);
  app.use('/api/admin/skills', routes.adminSkills);
  app.use('/api/admin/users', routes.adminUsers);
  app.use('/api/admin/providers', routes.adminProviders);
  app.use('/api/admin/audit-log', routes.adminAuditLog);
  app.use('/api/admin/usage', routes.adminUsage);
  app.use('/api/admin/status', routes.adminStatus);
  app.use('/api/admin/telemetry', routes.adminTelemetry);
  app.use('/api/admin/enterprise', routes.adminEnterprise);
  app.use('/api/enterprise', routes.enterprise);
  app.use('/scim/v2', routes.enterprise.scimRouter);
  app.use('/api/actions', routes.actions);
  app.use('/api/keys', routes.keys);
  app.use('/api/api-keys', routes.apiKeys);
  app.use('/api/user', routes.user);
  app.use('/api/images/generate', routes.imagesGenerate);
  app.use('/api/images/edit', routes.imageEdit);
  app.use('/api/images', routes.images);
  app.use('/api/office', routes.office);
  app.use('/api/chat-first', routes.chatFirst);
  app.use('/api/india', routes.indiaCore);
  app.use('/api/india', routes.indiaCommerce);
  app.use('/api/india', routes.indiaStudent);
  app.use('/api/india', routes.indiaResearch);
  app.use('/api/india', routes.indiaBusiness);
  app.use('/api/india', routes.indiaMarketplace);
  app.use('/api/v1', routes.publicApi);
  app.use('/api/developer', routes.publicApi.developer);
  app.use('/api/brand-kit', routes.brandKit);
  app.use('/api/lucky-draw', routes.luckyDraw);
  app.use('/api/admin/lucky-draw', routes.adminLuckyDraw);
  app.use('/api/voice/live', routes.voiceLive);
  app.use('/api/voice', routes.voice);
  app.use('/api/audio-overviews', routes.audioOverviews);
  app.use('/api/connectors', routes.connectors);
  app.use('/api/study', routes.study);
  app.use('/api/personalization', routes.personalization);
  app.use('/api/tasks', routes.tasks);
  app.use('/api/collab', routes.collab);
  app.use('/api/browser-agent', routes.browserAgent);
  /** Cross-entity palette search — mounted before `/api/search` so `/all` is
   *  claimed by its own router instead of falling through to MeiliSearch. */
  app.use('/api/search/all', routes.searchAll);
  app.use('/api/search', routes.search);
  app.use('/api/messages', routes.messages);
  app.use('/api/convos', routes.convos);
  app.use('/api/presets', routes.presets);
  app.use('/api/projects', routes.projects);
  app.use('/api/deep-research', routes.deepResearch);
  app.use('/api/diya', routes.diya);
  app.use('/api/flags', routes.flags);
  app.use('/api/billing', routes.billingPayments);
  app.use('/api/billing/play', routes.billingPlay);
  app.use('/api/billing/student', routes.billingStudent);
  app.use('/api/billing', routes.billing);
  app.use('/api/evals', routes.evals);
  app.use('/api/trust', routes.trust);
  app.use('/api/organizations', routes.organizations);
  app.use('/api/workspaces', routes.workspaces);
  app.use('/api/prompts', routes.prompts);
  app.use('/api/rewrite', routes.rewrite);
  app.use('/api/recall', routes.recall);
  app.use('/api/skills', routes.skills);
  app.use('/api/categories', routes.categories);
  app.use('/api/endpoints', routes.endpoints);
  app.use('/api/balance', routes.balance);
  app.use('/api/models', routes.models);
  app.use('/api/config', preAuthTenantMiddleware, optionalJwtAuth, routes.config);
  app.use('/api/assistants', routes.assistants);
  app.use('/api/files', await routes.files.initialize());
  app.use(
    '/images/',
    createValidateImageRequest({
      secureImageLinks: appConfig.secureImageLinks,
    }),
    routes.staticRoute,
  );
  app.use('/api/share', preAuthTenantMiddleware, routes.share);
  app.use('/api/roles', routes.roles);
  app.use('/api/agents/chat', rejectChatStartsUntilReady);
  app.use('/api/agents', routes.agents);
  app.use('/api/banner', routes.banner);
  app.use('/api/memories', routes.memories);
  app.use('/api/knowledge', routes.knowledge);
  app.use('/api/notifications', routes.notifications);
  app.use('/api/push', routes.push);
  app.use('/api/devices', routes.devices);
  app.use('/api/artifacts', routes.artifacts);
  app.use('/api/datalab', routes.datalab);
  app.use('/api/agent-ratings', routes.agentRatings);
  app.use('/api/agent-blocks', routes.agentBlocks);
  app.use('/api/usage-records', routes.usageRecords);
  app.use('/api/usage', routes.usage);
  app.use('/api/feedback', routes.feedback);
  app.use('/api/workflows', routes.workflows);
  app.use('/api/schedules', rejectScheduleWritesUntilReady, routes.schedules);
  app.use('/api/permissions', routes.accessPermissions);

  app.use('/api/tags', routes.tags);
  app.use('/api/mcp', routes.mcp);
  app.use('/api/rum', routes.rum);

  app.use('/metrics', metricsRouter);

  /** 404 for unmatched API routes */
  app.use('/api', apiNotFound);

  /** SPA fallback - serve index.html for all unmatched routes */
  app.use(createSpaFallback(sendIndexHtml));

  /** Record trace errors before the final error controller. */
  if (telemetry.enabled) {
    app.use(telemetry.telemetryErrorMiddleware);
  }
  /** Error handler (must be last - Express identifies error middleware by its 4-arg signature) */
  app.use(ErrorController);

  /** One-time fetch wrapper: retry/switch models on gateway failures (see gatewayFailover.js). */
  require('~/server/services/Endpoints/gatewayFailover').installGatewayFailover();

  /** Student-plan expiry and ID-image retention run on the app's own timers. */
  const billingJobs = require('./services/billing/jobs');
  billingJobs.startBillingJobs();
  registerShutdownTask('billing jobs', () => billingJobs.stopBillingJobs(), { priority: 40 });
  const retentionScheduler = require('./services/Retention/scheduler');
  retentionScheduler.startRetentionScheduler();
  registerShutdownTask('retention scheduler', () => retentionScheduler.stopRetentionScheduler(), {
    priority: 40,
  });
  registerShutdownTask(
    'workflow schedulers',
    () => {
      stopWorkflowRecovery();
      stopWorkflowScheduler();
    },
    { priority: 40 },
  );

  configureGenerationStreams();

  const server = app.listen(port, host, async (err) => {
    if (err) {
      logger.error('Failed to start server:', err);
      process.exit(1);
    }

    if (host === '0.0.0.0') {
      logger.info(
        `Server listening on all interfaces at port ${port}. Use http://localhost:${port} to access it`,
      );
    } else {
      logger.info(`Server listening at http://${host == '0.0.0.0' ? 'localhost' : host}:${port}`);
    }

    /**
     * The listen callback is async, so any rejection from these awaits would
     * otherwise be detached from `startServer().catch(...)` (which only
     * catches errors that happen before `app.listen`). Without explicit
     * handling, the global `unhandledRejection` handler would swallow init
     * failures and leave the server listening but only partially
     * initialized — passing liveness checks while serving broken requests.
     */
    try {
      // Voice Mode: WebSocket upgrade hook for /api/voice/realtime.
      attachVoiceGateway(server).catch((err) =>
        logger.error('[voiceGateway] failed to attach', err),
      );
      await runAsSystem(async () => {
        await initializeMCPs();
        await initializeOAuthReconnectManager();
      });
      await checkMigrations();

      const inspectFlags = process.execArgv.some((arg) => arg.startsWith('--inspect'));
      if (inspectFlags || isEnabled(process.env.MEM_DIAG)) {
        memoryDiagnostics.start();
      }
      await initializeAgentTriggerService({ address: server.address() });
      const scheduleEngineArmed = (await initializeScheduleEngine()) != null;
      scheduleEngineState = scheduleEngineArmed ? 'armed' : 'unavailable';
      if (!scheduleEngineArmed) {
        // Terminal, not transient: arming is attempted once, so schedule writes are refused
        // for the life of this process. Logged at error level because the only other signal
        // an operator gets is a 503 on every write — every other health signal stays green.
        logger.error(
          '[schedules] write routes are PERMANENTLY unavailable in this process: the engine did not arm. ' +
            'Resolve the cause logged above and restart.',
        );
      }
      try {
        startWorkflowRecovery();
        startWorkflowScheduler();
      } catch (workflowErr) {
        logger.error('[workflows] background runner start failed:', workflowErr);
      }
      if (typeof routes.publicApi?.resumePendingBatches === 'function') {
        void Promise.resolve()
          .then(() => routes.publicApi.resumePendingBatches())
          .catch((batchErr) => logger.error('[publicApi] resumePendingBatches failed:', batchErr));
      }
      serverReady = true;
      logger.info('Server readiness checks passing.');
    } catch (initErr) {
      serverReady = false;
      logger.error('Post-listen initialization failed:', initErr);
      process.exit(1);
    }
  });

  configureServerTimeouts(server);
  logger.info('HTTP server timeout configuration', {
    keepAliveTimeout: server.keepAliveTimeout,
    keepAliveTimeoutBuffer: server.keepAliveTimeoutBuffer,
    headersTimeout: server.headersTimeout,
    requestTimeout: server.requestTimeout,
  });

  setupGracefulShutdown(server);
  if (process.env.NODE_ENV === 'test') {
    // Supertest drives `app` directly; don't let the listen handle keep Jest workers alive.
    server.unref();
  }
};

/**
 * Boot rejections (e.g. `connectDb`, `getAppConfig`, `performStartupChecks`)
 * must remain fail-fast: a half-initialized process with no listening HTTP
 * server should die immediately so the orchestrator restarts it, instead of
 * being kept alive by the `unhandledRejection` handler below until the
 * liveness probe eventually times out. Mirrors the pattern in
 * `experimental.js`.
 */
startServer().catch((err) => {
  logger.error('Failed to start server:', err);
  process.exit(1);
});

let messageCount = 0;
process.on('uncaughtException', (err) => {
  if (!err.message.includes('fetch failed')) {
    logger.error('There was an uncaught error:', err);
  }

  if (err.message && err.message?.toLowerCase()?.includes('abort')) {
    logger.warn('There was an uncatchable abort error.');
    return;
  }

  if (err.message.includes('GoogleGenerativeAI')) {
    logger.warn(
      '\n\n`GoogleGenerativeAI` errors cannot be caught due to an upstream issue, see: https://github.com/google-gemini/generative-ai-js/issues/303',
    );
    return;
  }

  if (err.message.includes('fetch failed')) {
    if (messageCount === 0) {
      logger.warn('Meilisearch error, search will be disabled');
      messageCount++;
    }

    return;
  }

  if (err.message.includes('OpenAIError') || err.message.includes('ChatCompletionMessage')) {
    logger.error(
      '\n\nAn Uncaught `OpenAIError` error may be due to your reverse-proxy setup or stream configuration, or a bug in the `openai` node package.',
    );
    return;
  }

  if (err.stack && err.stack.includes('@librechat/agents')) {
    logger.error(
      '\n\nAn error occurred in the agents system. The error has been logged and the app will continue running.',
      {
        message: err.message,
        stack: err.stack,
      },
    );
    return;
  }

  if (isEnabled(process.env.CONTINUE_ON_UNCAUGHT_EXCEPTION)) {
    logger.error('Unhandled error encountered. The app will continue running.', {
      name: err?.name,
      message: err?.message,
      stack: err?.stack,
    });
    return;
  }

  process.exit(1);
});

/**
 * Unhandled promise rejection handler.
 *
 * Node 15+ terminates the process by default when a promise rejection is
 * unhandled. MCP OAuth reconnect storms and streamable-HTTP transport resets
 * can produce transient fire-and-forget rejections (ECONNRESET, token refresh
 * races) that are recoverable — the server should log and keep serving other
 * requests rather than silently crash under load.
 *
 * Non-Error reasons are forwarded as-is so structured payloads (e.g.
 * `{ code: "ECONNRESET", errno: -104 }`) survive instead of being collapsed to
 * "[object Object]" by `String()`.
 */
process.on('unhandledRejection', (reason) => {
  if (reason instanceof Error) {
    logger.error('Unhandled promise rejection. The app will continue running.', {
      name: reason.name,
      message: reason.message,
      stack: reason.stack,
      cause: reason.cause,
    });
    return;
  }
  logger.error('Unhandled promise rejection. The app will continue running.', { reason });
});

/** Export app for easier testing purposes */
module.exports = app;
