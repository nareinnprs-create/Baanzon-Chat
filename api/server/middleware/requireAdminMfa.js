/**
 * Admin surface MFA gate. Enabled by default; set ADMIN_MFA_REQUIRED=false only
 * as a break-glass switch while enrolling administrators. Enforced on admin
 * API routes (not on the login/verify endpoints an admin needs to enroll).
 */
const isAdminMfaRequired = () => {
  const raw = process.env.ADMIN_MFA_REQUIRED;
  if (raw == null || String(raw).trim() === '') {
    return true;
  }
  return !['false', '0', 'off', 'no'].includes(String(raw).trim().toLowerCase());
};

const requireAdminMfa = (req, res, next) => {
  if (!isAdminMfaRequired()) {
    return next();
  }
  if (req.user?.twoFactorEnabled === true) {
    return next();
  }
  return res.status(403).json({
    error: 'MFA required',
    code: 'mfa_required',
    message: 'Two-factor authentication is required for admin access',
  });
};

module.exports = requireAdminMfa;
module.exports.isAdminMfaRequired = isAdminMfaRequired;
