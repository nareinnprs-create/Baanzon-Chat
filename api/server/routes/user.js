const express = require('express');
const { createUserPreferencesHandler } = require('@librechat/api');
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
const { updateUserStatefulCodeEnvironment } = require('~/models');

const router = express.Router();

const updateUserPreferences = createUserPreferencesHandler({
  updateStatefulCodeEnvironment: updateUserStatefulCodeEnvironment,
});

router.use('/settings', settings);
router.get('/', requireJwtAuth, getUserController);
router.get('/export', requireJwtAuth, exportUserDataController);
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
