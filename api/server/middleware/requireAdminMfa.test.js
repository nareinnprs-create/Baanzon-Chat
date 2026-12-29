const requireAdminMfa = require('./requireAdminMfa');

function mockRes() {
  const res = {
    statusCode: 200,
    body: undefined,
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(body) {
      res.body = body;
      return res;
    },
  };
  return res;
}

describe('requireAdminMfa', () => {
  const original = process.env.ADMIN_MFA_REQUIRED;

  afterEach(() => {
    if (original === undefined) {
      delete process.env.ADMIN_MFA_REQUIRED;
    } else {
      process.env.ADMIN_MFA_REQUIRED = original;
    }
  });

  it('is enabled by default and denies admins without 2FA with 403 mfa_required', () => {
    delete process.env.ADMIN_MFA_REQUIRED;
    const res = mockRes();
    const next = jest.fn();
    requireAdminMfa({ user: { id: 'admin-1', twoFactorEnabled: false } }, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body).toMatchObject({ error: 'MFA required', code: 'mfa_required' });
  });

  it('denies when twoFactorEnabled is absent', () => {
    delete process.env.ADMIN_MFA_REQUIRED;
    const res = mockRes();
    const next = jest.fn();
    requireAdminMfa({ user: { id: 'admin-1' } }, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });

  it('allows admins with 2FA enabled', () => {
    const res = mockRes();
    const next = jest.fn();
    requireAdminMfa({ user: { id: 'admin-1', twoFactorEnabled: true } }, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
  });

  it('can be disabled explicitly with ADMIN_MFA_REQUIRED=false', () => {
    process.env.ADMIN_MFA_REQUIRED = 'false';
    const res = mockRes();
    const next = jest.fn();
    requireAdminMfa({ user: { id: 'admin-1', twoFactorEnabled: false } }, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(requireAdminMfa.isAdminMfaRequired()).toBe(false);
  });

  it('warns operators when the break-glass override disables MFA', () => {
    process.env.ADMIN_MFA_REQUIRED = 'false';
    const warn = jest.fn();
    expect(requireAdminMfa.warnIfAdminMfaDisabled({ warn })).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ADMIN_MFA_REQUIRED is disabled'));
    delete process.env.ADMIN_MFA_REQUIRED;
    expect(requireAdminMfa.warnIfAdminMfaDisabled({ warn })).toBe(false);
  });
});
