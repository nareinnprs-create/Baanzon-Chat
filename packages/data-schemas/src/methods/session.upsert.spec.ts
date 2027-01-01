import { createHash } from 'node:crypto';
import { createSessionMethods } from './session';

jest.mock('~/config/winston', () => ({
  error: jest.fn(),
  warn: jest.fn(),
  debug: jest.fn(),
}));

describe('upsertSession', () => {
  it('stores an externally issued refresh token as a revocable hash', async () => {
    const storedSession = { _id: 'session-id' };
    const createIndexes = jest.fn().mockResolvedValue(undefined);
    const exec = jest.fn().mockResolvedValue(storedSession);
    const findOneAndUpdate = jest.fn().mockReturnValue({ exec });
    const mongoose = {
      models: { Session: { modelName: 'Session', createIndexes, findOneAndUpdate } },
    } as unknown as typeof import('mongoose');
    const methods = createSessionMethods(mongoose);
    const expiration = new Date(Date.now() + 60_000);

    const result = await methods.upsertSession('user-id', 'external-refresh', {
      expiration,
      tenantId: 'tenant-a',
    });

    const refreshTokenHash = createHash('sha256').update('external-refresh').digest('hex');
    expect(createIndexes).toHaveBeenCalledTimes(1);
    expect(findOneAndUpdate).toHaveBeenCalledWith(
      { user: 'user-id', refreshTokenHash },
      {
        $set: {
          user: 'user-id',
          refreshTokenHash,
          expiration,
          tenantId: 'tenant-a',
          lastSeenAt: expect.any(Date),
        },
        $setOnInsert: { createdAt: expect.any(Date) },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    expect(result).toBe(storedSession);
  });

  it('stamps device metadata on upsert and revokes sessions by device', async () => {
    const storedSession = { _id: 'session-id' };
    const createIndexes = jest.fn().mockResolvedValue(undefined);
    const exec = jest.fn().mockResolvedValue(storedSession);
    const findOneAndUpdate = jest.fn().mockReturnValue({ exec });
    const deleteMany = jest.fn().mockResolvedValue({ deletedCount: 2 });
    const mongoose = {
      models: { Session: { modelName: 'Session', createIndexes, findOneAndUpdate, deleteMany } },
    } as unknown as typeof import('mongoose');
    const methods = createSessionMethods(mongoose);
    const expiration = new Date(Date.now() + 60_000);

    await methods.upsertSession('user-id', 'external-refresh', {
      expiration,
      deviceId: 'device-1',
      deviceName: 'Chrome on Windows',
      userAgent: 'Mozilla/5.0',
      ipAddress: '203.0.113.5',
    });

    expect(findOneAndUpdate).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        $set: expect.objectContaining({
          deviceId: 'device-1',
          deviceName: 'Chrome on Windows',
          userAgent: 'Mozilla/5.0',
          ipAddress: '203.0.113.5',
        }),
      }),
      expect.any(Object),
    );

    await expect(methods.revokeSessionsForDevice('user-id', 'device-1')).resolves.toEqual({
      deletedCount: 2,
    });
    expect(deleteMany).toHaveBeenCalledWith({ user: 'user-id', deviceId: 'device-1' });
  });
});
