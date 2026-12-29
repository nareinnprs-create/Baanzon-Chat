import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createShareMethods, type ShareMethods } from './share';

describe('getSharedLinks ACL projection', () => {
  let mongoServer: MongoMemoryServer;
  let shareMethods: ShareMethods;
  let SharedLink: mongoose.Model<Record<string, unknown>>;
  let AclEntry: mongoose.Model<Record<string, unknown>>;
  let AccessRole: mongoose.Model<Record<string, unknown>>;
  const userId = new mongoose.Types.ObjectId();
  const ownerRoleId = new mongoose.Types.ObjectId();
  const viewerRoleId = new mongoose.Types.ObjectId();

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    const sharedLinkSchema = new mongoose.Schema(
      {
        conversationId: { type: String, required: true },
        title: String,
        user: String,
        shareId: String,
        expiredAt: Date,
        passwordHash: String,
        viewCount: { type: Number, default: 0 },
        lastViewedAt: Date,
      },
      { timestamps: true },
    );
    const aclEntrySchema = new mongoose.Schema(
      {
        principalType: String,
        principalId: mongoose.Schema.Types.Mixed,
        resourceType: String,
        resourceId: mongoose.Schema.Types.ObjectId,
        roleId: mongoose.Schema.Types.ObjectId,
        expiredAt: Date,
      },
      { timestamps: true },
    );
    const accessRoleSchema = new mongoose.Schema({ accessRoleId: String });
    SharedLink =
      mongoose.models.SharedLink || mongoose.model('SharedLink', sharedLinkSchema, 'sharedlinks');
    AclEntry = mongoose.models.AclEntry || mongoose.model('AclEntry', aclEntrySchema);
    AccessRole = mongoose.models.AccessRole || mongoose.model('AccessRole', accessRoleSchema);
    shareMethods = createShareMethods(mongoose);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      SharedLink.deleteMany({}),
      AclEntry.deleteMany({}),
      AccessRole.deleteMany({}),
    ]);
    await AccessRole.create([
      { _id: ownerRoleId, accessRoleId: 'sharedLink_owner' },
      { _id: viewerRoleId, accessRoleId: 'sharedLink_viewer' },
    ]);
  });

  it('returns _id plus owner and public role fields for each link', async () => {
    const publicLink = await SharedLink.create({
      shareId: 'share-public',
      conversationId: 'conv-1',
      user: userId.toString(),
      title: 'Public link',
    });
    const privateLink = await SharedLink.create({
      shareId: 'share-private',
      conversationId: 'conv-2',
      user: userId.toString(),
      title: 'Private link',
    });
    await AclEntry.create([
      {
        principalType: 'user',
        principalId: userId,
        resourceType: 'sharedLink',
        resourceId: publicLink._id,
        roleId: ownerRoleId,
      },
      {
        principalType: 'public',
        resourceType: 'sharedLink',
        resourceId: publicLink._id,
        roleId: viewerRoleId,
      },
      {
        principalType: 'user',
        principalId: userId,
        resourceType: 'sharedLink',
        resourceId: privateLink._id,
        roleId: ownerRoleId,
      },
    ]);

    const result = await shareMethods.getSharedLinks(userId.toString(), undefined, 10);
    const byShareId = new Map(result.links.map((link) => [link.shareId, link]));
    expect(byShareId.get('share-public')).toMatchObject({
      _id: String(publicLink._id),
      public: true,
      publicAccessRoleId: 'sharedLink_viewer',
      accessRoleId: 'sharedLink_owner',
    });
    expect(byShareId.get('share-private')).toMatchObject({
      _id: String(privateLink._id),
      public: false,
      accessRoleId: 'sharedLink_owner',
    });
    expect(byShareId.get('share-private')).not.toHaveProperty('publicAccessRoleId');
  });

  it('ignores expired public grants', async () => {
    const link = await SharedLink.create({
      shareId: 'share-expired-grant',
      conversationId: 'conv-3',
      user: userId.toString(),
      title: 'Expired grant',
    });
    await AclEntry.create({
      principalType: 'public',
      resourceType: 'sharedLink',
      resourceId: link._id,
      roleId: viewerRoleId,
      expiredAt: new Date(Date.now() - 60_000),
    });
    const result = await shareMethods.getSharedLinks(userId.toString(), undefined, 10);
    expect(result.links[0]).toMatchObject({ _id: String(link._id), public: false });
  });
});
