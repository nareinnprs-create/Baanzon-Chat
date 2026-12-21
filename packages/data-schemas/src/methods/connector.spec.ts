import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { IConnector } from '~/types/connector';
import { createConnectorModel } from '~/models/connector';
import { createConnectorMethods } from './connector';
import { encryptV2, decryptV2 } from '~/crypto';

jest.mock('~/crypto', () => ({
  encryptV2: jest.fn(async (value: string) => `encrypted:${value}`),
  decryptV2: jest.fn(async (value: string) => value.replace(/^encrypted:/, '')),
}));

jest.mock('~/config/winston', () => ({
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
}));

let mongoServer: MongoMemoryServer;
let methods: ReturnType<typeof createConnectorMethods>;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  createConnectorModel(mongoose);
  methods = createConnectorMethods(mongoose);
}, 60_000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
}, 60_000);

beforeEach(async () => {
  await mongoose.models.Connector.deleteMany({});
  jest.clearAllMocks();
});

describe('createConnectorMethods', () => {
  it('encrypts stored tokens and never exposes them in summaries', async () => {
    const summary = await methods.upsertConnectorConnection({
      user: 'user-1',
      provider: 'github',
      status: 'connected',
      accessToken: 'gho_secret_access',
      refreshToken: 'ghr_secret_refresh',
      scopes: ['repo', 'repo'],
      expiresAt: new Date('2026-12-31T00:00:00.000Z'),
      accountLabel: 'octocat',
      accountEmail: 'octocat@example.com',
    });

    expect(encryptV2).toHaveBeenCalledWith('gho_secret_access');
    expect(encryptV2).toHaveBeenCalledWith('ghr_secret_refresh');
    expect(summary).toMatchObject({
      provider: 'github',
      status: 'connected',
      scopes: ['repo'],
      accountLabel: 'octocat',
      accountEmail: 'octocat@example.com',
      hasRefreshToken: true,
    });
    expect(JSON.stringify(summary)).not.toContain('gho_secret_access');
    expect(JSON.stringify(summary)).not.toContain('encrypted:gho_secret_access');

    const raw = (await mongoose.models.Connector.findOne({ user: 'user-1', provider: 'github' })
      .select('+encryptedAccessToken +encryptedRefreshToken')
      .lean()) as IConnector | null;
    expect(raw?.encryptedAccessToken).toBe('encrypted:gho_secret_access');
    expect(raw?.encryptedRefreshToken).toBe('encrypted:ghr_secret_refresh');
  });

  it('decrypts tokens only through the token accessor', async () => {
    await methods.upsertConnectorConnection({
      user: 'user-1',
      provider: 'slack',
      status: 'connected',
      accessToken: 'xoxb-secret',
      refreshToken: 'xoxe-secret',
    });

    const withTokens = await methods.getConnectorConnectionWithTokens('user-1', 'slack');
    expect(decryptV2).toHaveBeenCalledWith('encrypted:xoxb-secret');
    expect(withTokens?.accessToken).toBe('xoxb-secret');
    expect(withTokens?.refreshToken).toBe('xoxe-secret');
    expect(withTokens?.connection.hasRefreshToken).toBe(true);
    expect(JSON.stringify(withTokens?.connection)).not.toContain('xoxb-secret');
  });

  it('supports mock connections with no stored tokens', async () => {
    const summary = await methods.upsertConnectorConnection({
      user: 'user-1',
      provider: 'notion',
      status: 'mock',
      accessToken: null,
      refreshToken: null,
      metadata: { mode: 'mock' },
    });
    expect(summary.status).toBe('mock');
    expect(summary.hasRefreshToken).toBe(false);
    const withTokens = await methods.getConnectorConnectionWithTokens('user-1', 'notion');
    expect(withTokens?.accessToken).toBeNull();
    expect(withTokens?.refreshToken).toBeNull();
  });

  it('preserves the refresh token when only the access token rotates', async () => {
    await methods.upsertConnectorConnection({
      user: 'user-1',
      provider: 'google-drive',
      status: 'connected',
      accessToken: 'old-access',
      refreshToken: 'old-refresh',
    });

    const updated = await methods.updateConnectorTokens({
      user: 'user-1',
      provider: 'google-drive',
      accessToken: 'new-access',
      expiresAt: new Date('2027-01-01T00:00:00.000Z'),
    });
    expect(updated?.hasRefreshToken).toBe(true);

    const withTokens = await methods.getConnectorConnectionWithTokens('user-1', 'google-drive');
    expect(withTokens?.accessToken).toBe('new-access');
    expect(withTokens?.refreshToken).toBe('old-refresh');

    await methods.updateConnectorTokens({
      user: 'user-1',
      provider: 'google-drive',
      refreshToken: null,
    });
    const cleared = await methods.getConnectorConnectionWithTokens('user-1', 'google-drive');
    expect(cleared?.refreshToken).toBeNull();
    expect(cleared?.connection.hasRefreshToken).toBe(false);
  });

  it('scopes reads, updates and deletes to the owning user', async () => {
    await methods.upsertConnectorConnection({
      user: 'user-1',
      provider: 'linear',
      status: 'connected',
      accessToken: 'token-1',
    });
    await methods.upsertConnectorConnection({
      user: 'user-2',
      provider: 'linear',
      status: 'connected',
      accessToken: 'token-2',
    });

    expect(await methods.getConnectorConnection('user-1', 'linear')).not.toBeNull();
    expect(await methods.listConnectorConnections('user-1')).toHaveLength(1);
    expect(await methods.listConnectorConnections('user-2')).toHaveLength(1);
    expect(await methods.deleteConnectorConnection('user-1', 'linear')).toBe(true);
    expect(await methods.getConnectorConnection('user-1', 'linear')).toBeNull();
    expect(await methods.getConnectorConnection('user-2', 'linear')).not.toBeNull();
  });

  it('tracks usage and auth failures without touching other users', async () => {
    await methods.upsertConnectorConnection({
      user: 'user-1',
      provider: 'dropbox',
      status: 'connected',
      accessToken: 'token-1',
    });
    await methods.upsertConnectorConnection({
      user: 'user-2',
      provider: 'dropbox',
      status: 'connected',
      accessToken: 'token-2',
    });

    const usedAt = new Date('2026-12-20T10:00:00.000Z');
    await methods.markConnectorUsed('user-1', 'dropbox', usedAt);
    await methods.markConnectorError('user-1', 'dropbox', 'refresh failed');

    const userOne = await methods.getConnectorConnection('user-1', 'dropbox');
    expect(userOne?.lastUsedAt).toEqual(usedAt);
    expect(userOne?.status).toBe('error');
    expect(userOne?.lastError).toBe('refresh failed');

    const userTwo = await methods.getConnectorConnection('user-2', 'dropbox');
    expect(userTwo?.status).toBe('connected');
    expect(userTwo?.lastError).toBeNull();
  });

  it('rejects unknown providers', async () => {
    await expect(methods.getConnectorConnection('user-1', 'unknown' as 'github')).rejects.toThrow(
      'Unknown connector provider',
    );
  });
});
