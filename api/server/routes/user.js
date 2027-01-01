const express = require('express');
const {
  createUserPreferencesHandler,
  createSecurityPreferencesHandlers,
  createSessionHandlers,
  createRouteAudit,
  createSharedRateLimitStore,
  createSharedRateLimitMiddleware,
  ioredisClient,
  cacheConfig,
} = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');
const {
  updateUserPluginsController,
  resendVerificationController,
  getTermsStatusController,
  acceptTermsController,
  getTrainingConsentController,
  updateTrainingConsentController,
  getTelemetryOptOutController,
  updateTelemetryOptOutController,
  updatePhoneController,
  verifyEmailController,
  deleteUserController,
  getUserController,
  exportUserDataController,
} = require('~/server/controllers/UserController');
const {
  verifyEmailLimiter,
  verifyEmailSubmissionLimiter,
  configMiddleware,
  canDeleteAccount,
  requireJwtAuth,
} = require('~/server/middleware');

const settings = require('./settings');
const { getUserExportHandlers } = require('~/server/services/UserExport');
const {
  updateUserStatefulCodeEnvironment,
  getUserById,
  setUserLoginAlerts,
  listActiveSessions,
  deleteSessionForUser,
  deleteAllUserSessions,
  bumpPasswordVersion,
  recordAuditEntry,
} = require('~/models');

const router = express.Router();

const updateUserPreferences = createUserPreferencesHandler({
  updateStatefulCodeEnvironment: updateUserStatefulCodeEnvironment,
});

const sessionHandlers = createSessionHandlers({
  listActiveSessions,
  deleteSessionForUser,
  deleteAllUserSessions,
  bumpPasswordVersion,
});

const securityPreferences = createSecurityPreferencesHandlers({
  getUserById,
  setUserLoginAlerts,
});

const auditSession = (action) =>
  createRouteAudit({
    recordAuditEntry,
    action,
    target: (req) => ({
      type: 'session',
      id: req.params.id,
      name: req.params.id ? 'session' : 'all sessions',
    }),
  });

const exportRateLimiter = createSharedRateLimitMiddleware(
  createSharedRateLimitStore({
    limit: 10,
    windowMs: 60_000,
    prefix: 'user:export',
    redis: cacheConfig?.USE_REDIS ? ioredisClient : null,
    logger,
  }),
  (req) => req.user?.id ?? req.user?._id?.toString?.() ?? 'anonymous',
);

function exportHandler(name) {
  return async (req, res) => {
    const handlers = getUserExportHandlers();
    if (!handlers) {
      return res.status(503).json({ message: 'Account export is not available yet' });
    }
    return handlers[name](req, res);
  };
}

router.use('/settings', settings);
router.get('/', requireJwtAuth, getUserController);
router.get('/export', requireJwtAuth, exportRateLimiter, exportUserDataController);
router.post('/export', requireJwtAuth, exportRateLimiter, exportHandler('create'));
router.get('/export/:id', requireJwtAuth, exportRateLimiter, exportHandler('status'));
router.get('/export/:id/download', requireJwtAuth, exportRateLimiter, exportHandler('download'));
router.get('/sessions', requireJwtAuth, sessionHandlers.list);
router.delete(
  '/sessions',
  requireJwtAuth,
  auditSession('auth.session_revoked_all'),
  sessionHandlers.revokeAll,
);
router.delete(
  '/sessions/:id',
  requireJwtAuth,
  auditSession('auth.session_revoked'),
  sessionHandlers.revoke,
);
router.patch('/preferences', requireJwtAuth, configMiddleware, updateUserPreferences);
router.get('/security/login-alerts', requireJwtAuth, securityPreferences.getLoginAlerts);
router.patch('/security/login-alerts', requireJwtAuth, securityPreferences.updateLoginAlerts);
router.get('/terms', requireJwtAuth, getTermsStatusController);
router.post('/terms/accept', requireJwtAuth, acceptTermsController);
router.get('/training-consent', requireJwtAuth, getTrainingConsentController);
router.post('/training-consent', requireJwtAuth, updateTrainingConsentController);
router.get('/telemetry-opt-out', requireJwtAuth, getTelemetryOptOutController);
router.post('/telemetry-opt-out', requireJwtAuth, updateTelemetryOptOutController);
router.post('/phone', requireJwtAuth, updatePhoneController);
router.post('/plugins', requireJwtAuth, updateUserPluginsController);
router.delete('/delete', requireJwtAuth, canDeleteAccount, configMiddleware, deleteUserController);
router.post('/verify', verifyEmailSubmissionLimiter, verifyEmailController);
router.post('/verify/resend', verifyEmailLimiter, resendVerificationController);

module.exports = router;
