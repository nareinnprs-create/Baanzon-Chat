jest.mock('./request', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    postMultiPart: jest.fn(),
    getResponse: jest.fn(),
  },
}));

import request from './request';
import {
  getStudentStatus,
  submitStudentVerification,
  verifyStudentCode,
  resendStudentCode,
  listStudentVerifications,
  getStudentVerificationImage,
  revokeStudentVerification,
} from './data-service';

const mocked = request as jest.Mocked<typeof request>;

describe('student billing data service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('reads the caller verification status', async () => {
    mocked.get.mockResolvedValue({ status: 'none', email: null, college: null });
    await expect(getStudentStatus()).resolves.toEqual({
      status: 'none',
      email: null,
      college: null,
    });
    expect(mocked.get).toHaveBeenCalledWith(expect.stringContaining('/api/billing/student/status'));
  });

  it('uploads the ID as multipart', async () => {
    mocked.postMultiPart.mockResolvedValue({ id: 'v1', pending: true });
    const form = new FormData();
    await expect(submitStudentVerification(form)).resolves.toEqual({ id: 'v1', pending: true });
    expect(mocked.postMultiPart).toHaveBeenCalledWith(
      expect.stringContaining('/api/billing/student/submit'),
      form,
    );
  });

  it('posts the code for verification', async () => {
    mocked.post.mockResolvedValue({ verified: true });
    await verifyStudentCode('123456');
    expect(mocked.post).toHaveBeenCalledWith(
      expect.stringContaining('/api/billing/student/verify'),
      { code: '123456' },
    );
  });

  it('resends the code', async () => {
    mocked.post.mockResolvedValue({ sent: true });
    await expect(resendStudentCode()).resolves.toEqual({ sent: true });
    expect(mocked.post).toHaveBeenCalledWith(
      expect.stringContaining('/api/billing/student/resend'),
      {},
    );
  });

  it('lists verifications for admins', async () => {
    mocked.get.mockResolvedValue({ items: [] });
    await expect(listStudentVerifications()).resolves.toEqual({ items: [] });
    expect(mocked.get).toHaveBeenCalledWith(expect.stringContaining('/admin/list'));
  });

  it('loads an ID image as a blob', async () => {
    const blob = new Blob(['x'], { type: 'image/jpeg' });
    mocked.getResponse.mockResolvedValue({ data: blob } as never);
    await expect(getStudentVerificationImage('v1')).resolves.toBe(blob);
    expect(mocked.getResponse).toHaveBeenCalledWith(
      expect.stringContaining('/admin/v1/image'),
      { responseType: 'blob' },
    );
  });

  it('revokes a verification', async () => {
    mocked.post.mockResolvedValue({ revoked: true });
    await expect(revokeStudentVerification('u1', 'fraud')).resolves.toEqual({ revoked: true });
    expect(mocked.post).toHaveBeenCalledWith(expect.stringContaining('/admin/revoke'), {
      userId: 'u1',
      note: 'fraud',
    });
  });
});
