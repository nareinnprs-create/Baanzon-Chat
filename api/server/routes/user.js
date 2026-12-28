const express = require('express');
const {
  createUserPreferencesHandler,
  createSessionHandlers,
  createRouteAudit,
} = require('@librechat/api');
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
const {
  updateUserStatefulCodeEnvironment,
  listActiveSessions,
  deleteSessionForUser,
  deleteAllUserSessions,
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

router.use('/settings', settings);
router.get('/', requireJwtAuth, getUserController);
router.get('/export', requireJwtAuth, exportUserDataController);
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
