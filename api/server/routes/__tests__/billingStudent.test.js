jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => {
  req.user = {
    id: 'u1',
    role: req.headers['x-role'] || 'USER',
    email: 'u1@example.com',
    twoFactorEnabled: req.headers['x-mfa'] !== 'off',
  };
  next();
});

jest.mock('@librechat/data-schemas', () => ({
  SystemCapabilities: { ACCESS_ADMIN: 'access:admin' },
}));

jest.mock('~/server/middleware/roles/capabilities', () => ({
  requireCapability: () => (req, res, next) => {
    if (req.user?.role !== 'ADMIN') {
      return res.status(403).json({ message: 'Forbidden' });
    }
    return next();
  },
}));

jest.mock('~/server/services/billing/student', () => ({
  status: jest.fn(),
  submit: jest.fn(),
  verify: jest.fn(),
  resend: jest.fn(),
  list: jest.fn(),
  image: jest.fn(),
  revoke: jest.fn(),
  MAX_BYTES: 5 * 1024 * 1024,
}));

const express = require('express');
const request = require('supertest');
const student = require('~/server/services/billing/student');
const router = require('../billing-student');

function app() {
  const instance = express();
  instance.use(express.json());
  instance.use('/', router);
  return instance;
}

describe('billing student routes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns the caller verification state', async () => {
    student.status.mockResolvedValue({ status: 'none', email: null, college: null });
    const res = await request(app()).get('/status');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('none');
  });

  it('maps an invalid email to a 400 with a message', async () => {
    student.submit.mockResolvedValue({ error: 'student_email_domain' });
    const res = await request(app())
      .post('/submit')
      .field('email', 'not-an-email')
      .field('college', 'Some College');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('student_email_domain');
    expect(res.body.message).toMatch(/valid email/i);
  });

  it('accepts a submission with an ID image', async () => {
    student.submit.mockResolvedValue({ id: 'v1' });
    const res = await request(app())
      .post('/submit')
      .field('email', 'name@college.ac.in')
      .field('college', 'Some College')
      .attach('id', Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'id.jpg');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 'v1', pending: true });
    expect(student.submit).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1', email: 'name@college.ac.in' }),
    );
  });

  it('verifies the code and returns the approval', async () => {
    const until = new Date().toISOString();
    student.verify.mockResolvedValue({ verified: true, until, college: 'X', email: 'a@b.ac.in' });
    const res = await request(app()).post('/verify').send({ code: '123456' });
    expect(res.status).toBe(200);
    expect(res.body.verified).toBe(true);
  });

  it('rejects a wrong code with a 400', async () => {
    student.verify.mockResolvedValue({ error: 'student_code_invalid' });
    const res = await request(app()).post('/verify').send({ code: '000000' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('student_code_invalid');
  });

  it('keeps the admin list closed to non-admins', async () => {
    const res = await request(app()).get('/admin/list');
    expect(res.status).toBe(403);
    expect(student.list).not.toHaveBeenCalled();
  });

  it('lists verifications for an admin', async () => {
    student.list.mockResolvedValue([{ _id: 'v1', email: 'a@b.ac.in' }]);
    const res = await request(app()).get('/admin/list').set('x-role', 'ADMIN');
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
  });

  it('requires admin MFA on billing student admin routes', async () => {
    const previous = process.env.ADMIN_MFA_REQUIRED;
    delete process.env.ADMIN_MFA_REQUIRED;
    try {
      for (const [method, url] of [
        ['get', '/admin/list'],
        ['get', '/admin/v1/image'],
        ['post', '/admin/revoke'],
      ]) {
        const res = await request(app())
          [method](url)
          .set('x-role', 'ADMIN')
          .set('x-mfa', 'off')
          .send({ userId: 'u2' });
        expect(res.status).toBe(403);
        expect(res.body).toMatchObject({ error: 'MFA required', code: 'mfa_required' });
      }
      expect(student.list).not.toHaveBeenCalled();
      expect(student.revoke).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.ADMIN_MFA_REQUIRED;
      else process.env.ADMIN_MFA_REQUIRED = previous;
    }
  });

  it('rejects student ID uploads whose magic bytes do not match the claimed type', async () => {
    const res = await request(app())
      .post('/submit')
      .field('email', 'name@college.ac.in')
      .field('college', 'Some College')
      .attach('id', Buffer.from('not-an-image'), 'id.jpg');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('upload_type_mismatch');
    expect(student.submit).not.toHaveBeenCalled();
  });

  it('fails closed when UPLOAD_SCAN_URL is configured and the scanner is unavailable', async () => {
    const previousUrl = process.env.UPLOAD_SCAN_URL;
    const previousFetch = global.fetch;
    process.env.UPLOAD_SCAN_URL = 'https://scanner.invalid/scan';
    global.fetch = jest.fn().mockRejectedValue(new Error('scanner down'));
    try {
      const res = await request(app())
        .post('/submit')
        .field('email', 'name@college.ac.in')
        .field('college', 'Some College')
        .attach('id', Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'id.jpg');
      expect(res.status).toBe(503);
      expect(res.body.code).toBe('upload_scan_unavailable');
      expect(student.submit).not.toHaveBeenCalled();
    } finally {
      if (previousUrl === undefined) delete process.env.UPLOAD_SCAN_URL;
      else process.env.UPLOAD_SCAN_URL = previousUrl;
      global.fetch = previousFetch;
    }
  });

  it('revokes a verification for an admin', async () => {
    student.revoke.mockResolvedValue(undefined);
    const res = await request(app())
      .post('/admin/revoke')
      .set('x-role', 'ADMIN')
      .send({ userId: 'u2', note: 'fraud' });
    expect(res.status).toBe(200);
    expect(res.body.revoked).toBe(true);
    expect(student.revoke).toHaveBeenCalledWith('u2', 'fraud');
  });
});
