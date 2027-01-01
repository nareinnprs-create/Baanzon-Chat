const express = require('express');
const {
  createSetBalanceConfig,
  forceRefreshCloudFrontAuthCookies,
  createRouteAudit,
  createPasskeyHandlers,
} = require('@librechat/api');
const {
  resetPasswordRequestController,
  resetPasswordController,
  registrationController,
  graphTokenController,
  refreshController,
} = require('~/server/controllers/AuthController');
const {
  regenerateBackupCodes,
  disable2FA,
  confirm2FA,
  enable2FA,
  verify2FA,
} = require('~/server/controllers/TwoFactorController');
const { verify2FAWithTempToken } = require('~/server/controllers/auth/TwoFactorAuthController');
const { logoutController } = require('~/server/controllers/auth/LogoutController');
const { loginController } = require('~/server/controllers/auth/LoginController');
const { findBalanceByUser, upsertBalanceFields, recordAuditEntry } = require('~/models');
const { getAppConfig } = require('~/server/services/Config');
const middleware = require('~/server/middleware');

const setBalanceConfig = createSetBalanceConfig({
  getAppConfig,
  findBalanceByUser,
  upsertBalanceFields,
});

const router = express.Router();
const auditUserTarget = (req) => ({
  type: 'user',
  id: req.user?.id ?? req.user?._id?.toString?.(),
  name: req.user?.email ?? req.user?.username ?? undefined,
});
const audit = (action, options = {}) =>
  createRouteAudit({
    recordAuditEntry,
    action,
    target: auditUserTarget,
    ...options,
  });
const getCloudFrontAuthCookieRefreshResult = (req, res) => {
  const warmedResult = req.cloudFrontAuthCookieRefreshResult;
  if (warmedResult && (warmedResult.attempted || !warmedResult.enabled)) {
    return warmedResult;
  }

  return forceRefreshCloudFrontAuthCookies(req, res, req.user);
};

const ldapAuth = !!process.env.LDAP_URL && !!process.env.LDAP_USER_SEARCH_BASE;
//Local
router.post('/logout', middleware.requireJwtAuth, audit('auth.logout'), logoutController);
router.post(
  '/login',
  middleware.logHeaders,
  middleware.loginLimiter,
  middleware.checkBan,
  middleware.validateEmailLogin,
  ldapAuth ? middleware.requireLdapAuth : middleware.requireLocalAuth,
  audit('auth.login'),
  setBalanceConfig,
  loginController,
);
router.post('/refresh', refreshController);
router.post('/cloudfront/refresh', middleware.requireJwtAuth, (req, res) => {
  const result = getCloudFrontAuthCookieRefreshResult(req, res);
  if (!result.enabled) {
    return res.sendStatus(404);
  }

  const status = result.refreshed ? 200 : 500;
  return res.status(status).json({
    ok: result.refreshed,
    expiresInSec: result.expiresInSec,
    refreshAfterSec: result.refreshAfterSec,
  });
});
router.post(
  '/register',
  middleware.registerLimiter,
  middleware.checkBan,
  middleware.checkInviteUser,
  middleware.validateRegistration,
  registrationController,
);
router.post(
  '/requestPasswordReset',
  middleware.resetPasswordLimiter,
  middleware.checkBan,
  middleware.validatePasswordReset,
  audit('auth.password_reset_requested', {
    target: () => ({ type: 'user' }),
    metadata: (req) => ({
      email: typeof req.body?.email === 'string' ? req.body.email.slice(0, 254) : null,
    }),
  }),
  resetPasswordRequestController,
);
router.post(
  '/resetPassword',
  middleware.resetPasswordSubmissionLimiter,
  middleware.checkBan,
  middleware.validatePasswordReset,
  audit('auth.password_reset_completed', {
    target: (req) => ({
      type: 'user',
      id: typeof req.body?.userId === 'string' ? req.body.userId : undefined,
    }),
  }),
  resetPasswordController,
);

router.post('/2fa/enable', middleware.requireJwtAuth, enable2FA);
router.post('/2fa/verify', middleware.requireJwtAuth, verify2FA);
router.post(
  '/2fa/verify-temp',
  middleware.setTwoFactorTempUser,
  middleware.twoFactorTempLimiter,
  middleware.checkBan,
  audit('auth.login'),
  verify2FAWithTempToken,
);
router.post('/2fa/confirm', middleware.requireJwtAuth, audit('auth.2fa_enabled'), confirm2FA);
router.post('/2fa/disable', middleware.requireJwtAuth, audit('auth.2fa_disabled'), disable2FA);
router.post('/2fa/backup/regenerate', middleware.requireJwtAuth, regenerateBackupCodes);

router.get('/graph-token', middleware.requireJwtAuth, graphTokenController);

/** Passkeys fail closed until a WebAuthn library is installed (see @librechat/api passkeys). */
const passkeyHandlers = createPasskeyHandlers({
  onLoginVerified: async (req, user, res) => {
    const { setAuthTokens } = require('~/server/services/AuthService');
    const token = await setAuthTokens(user.id, res, null, req);
    return res.status(200).json({
      token,
      user: {
        id: user.id,
        ...(user.email ? { email: user.email } : {}),
        ...(user.username ? { username: user.username } : {}),
        ...(user.name ? { name: user.name } : {}),
      },
    });
  },
});
router.get('/passkeys/status', passkeyHandlers.getStatus);
router.post(
  '/passkeys/register/options',
  middleware.requireJwtAuth,
  passkeyHandlers.registerOptions,
);
router.post('/passkeys/register/verify', middleware.requireJwtAuth, passkeyHandlers.registerVerify);
router.post('/passkeys/login/options', passkeyHandlers.loginOptions);
router.post('/passkeys/login/verify', passkeyHandlers.loginVerify);

module.exports = router;
