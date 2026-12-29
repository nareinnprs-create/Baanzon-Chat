const mockFindUser = jest.fn();
const mockListDevices = jest.fn();
const mockCreateDevice = jest.fn();
const mockUpdateDevice = jest.fn();
const mockSendEmail = jest.fn();
const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };

jest.mock('@librechat/data-schemas', () => ({ logger: mockLogger }));
jest.mock('~/models', () => ({
  findUser: (...args) => mockFindUser(...args),
  listDevices: (...args) => mockListDevices(...args),
  createDevice: (...args) => mockCreateDevice(...args),
  updateDevice: (...args) => mockUpdateDevice(...args),
}));
jest.mock(
  '~/server/utils/sendEmail',
  () =>
    (...args) =>
      mockSendEmail(...args),
);

const { notifyNewLogin, describeClient } = require('./loginAlerts');

describe('notifyNewLogin', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFindUser.mockResolvedValue({
      _id: 'user-1',
      email: 'owner@example.com',
      name: 'Owner',
      loginAlerts: true,
    });
    mockListDevices.mockResolvedValue([]);
    mockCreateDevice.mockResolvedValue({ _id: 'device-1' });
    mockUpdateDevice.mockResolvedValue({ _id: 'device-1' });
    mockSendEmail.mockResolvedValue({ accepted: ['owner@example.com'] });
  });

  const req = {
    headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/120.0 Safari/537.36' },
    ip: '203.0.113.5',
  };

  it('records a new device and emails the owner', async () => {
    const result = await notifyNewLogin({ userId: 'user-1', req });
    expect(result).toEqual({ newDevice: true, alerted: true });
    expect(mockCreateDevice).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        platform: 'web',
        browser: 'Chrome',
        os: 'Windows',
        ipAddress: '203.0.113.5',
        isActive: true,
      }),
    );
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'owner@example.com',
        template: 'loginAlert.hbs',
        payload: expect.objectContaining({
          deviceName: 'Chrome on Windows',
          ipAddress: '203.0.113.5',
        }),
      }),
    );
    expect(JSON.stringify(mockSendEmail.mock.calls[0][0])).not.toContain('user-1');
  });

  it('does not alert for an already-known active device', async () => {
    mockListDevices.mockResolvedValue([
      { _id: 'device-1', userAgent: req.headers['user-agent'], isActive: true },
    ]);
    const result = await notifyNewLogin({ userId: 'user-1', req });
    expect(result).toEqual({ newDevice: false, alerted: false });
    expect(mockCreateDevice).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockUpdateDevice).toHaveBeenCalledWith(
      'device-1',
      expect.objectContaining({ lastSeenAt: expect.any(Date), ipAddress: '203.0.113.5' }),
    );
  });

  it('records the device but skips email when login alerts are disabled', async () => {
    mockFindUser.mockResolvedValue({
      _id: 'user-1',
      email: 'owner@example.com',
      loginAlerts: false,
    });
    const result = await notifyNewLogin({ userId: 'user-1', req });
    expect(result).toEqual({ newDevice: true, alerted: false });
    expect(mockCreateDevice).toHaveBeenCalledTimes(1);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('never throws when the mailer fails and reports no alert sent', async () => {
    mockSendEmail.mockRejectedValue(new Error('smtp down'));
    const result = await notifyNewLogin({ userId: 'user-1', req });
    expect(result).toEqual({ newDevice: true, alerted: false });
    expect(mockLogger.error).toHaveBeenCalled();
  });

  it('returns quietly when the user no longer exists', async () => {
    mockFindUser.mockResolvedValue(null);
    await expect(notifyNewLogin({ userId: 'user-1', req })).resolves.toEqual({
      newDevice: false,
      alerted: false,
    });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('describes common user agents for the alert email', () => {
    expect(
      describeClient('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1'),
    ).toEqual({ browser: 'Safari', os: 'iOS', deviceName: 'Safari on iOS' });
    expect(describeClient('')).toEqual({
      browser: 'Unknown browser',
      os: 'Unknown OS',
      deviceName: 'Unknown browser on Unknown OS',
    });
  });
});
