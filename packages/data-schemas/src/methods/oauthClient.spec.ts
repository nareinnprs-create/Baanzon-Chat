import mongoose from 'mongoose';
import { createHash } from 'node:crypto';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { IOAuthClientDocument } from '~/types/oauthClient';
import { createOAuthClientMethods, hashOAuthClientSecret } from './oauthClient';
import oauthClientSchema from '~/schema/oauthClient';

describe('OAuth client methods', () => {
  let mongoServer: MongoMemoryServer;
  let methods: ReturnType<typeof createOAuthClientMethods>;
  let OAuthClient: mongoose.Model<IOAuthClientDocument>;
  const userId = new mongoose.Types.ObjectId().toString();
  const otherUserId = new mongoose.Types.ObjectId().toString();

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    OAuthClient =
      mongoose.models.OAuthClient ||
      mongoose.model<IOAuthClientDocument>('OAuthClient', oauthClientSchema, 'oauthclients');
    methods = createOAuthClientMethods(mongoose);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await OAuthClient.deleteMany({});
  });

  it('creates a client with a random id and stores only a hashed secret', async () => {
    const created = await methods.createOAuthClient({
      userId,
      name: 'Docs app',
      scopes: ['chat', 'models'],
    });
    expect(created.clientId).toMatch(/^bz_oauth_[a-f0-9]{32}$/);
    expect(created.clientSecret).toMatch(/^bz_oauth_secret_/);
    expect(created.secretPrefix).not.toBe(created.clientSecret);

    const stored = await OAuthClient.findOne({ clientId: created.clientId })
      .select('+secretHash')
      .lean();
    expect(stored?.secretHash).toBe(hashOAuthClientSecret(created.clientSecret));
    expect(stored?.secretHash).toBe(
      createHash('sha256').update(created.clientSecret).digest('hex'),
    );
    expect(stored?.secretHash).not.toContain(created.clientSecret);
    expect(stored?.scopes).toEqual(['chat', 'models']);
  });

  it('lists owned clients without the secret hash', async () => {
    await methods.createOAuthClient({ userId, name: 'Mine', scopes: ['chat'] });
    await methods.createOAuthClient({ userId: otherUserId, name: 'Theirs', scopes: ['chat'] });
    const clients = await methods.listOAuthClients(userId);
    expect(clients).toHaveLength(1);
    expect(clients[0].name).toBe('Mine');
    expect(clients[0]).not.toHaveProperty('secretHash');
    expect(clients[0]).not.toHaveProperty('clientSecret');
    expect(await methods.listOAuthClients('not-an-object-id')).toEqual([]);
  });

  it('revokes only an owned client and is idempotent', async () => {
    const created = await methods.createOAuthClient({
      userId,
      name: 'Docs app',
      scopes: ['chat'],
    });
    expect(await methods.revokeOAuthClient(created.id, otherUserId)).toBeNull();
    const revoked = await methods.revokeOAuthClient(created.id, userId);
    expect(revoked?.revokedAt).toBeInstanceOf(Date);
    const again = await methods.revokeOAuthClient(created.id, userId);
    expect(again?.revokedAt?.getTime()).toBe(revoked?.revokedAt?.getTime());
  });
});
