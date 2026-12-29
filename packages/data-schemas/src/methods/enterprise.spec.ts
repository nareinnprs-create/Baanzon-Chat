import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { IWorkflowTriggerDocument } from '~/types/workflowTrigger';
import { createDomainVerificationMethods } from './domainVerification';
import { createComplianceExportMethods } from './complianceExport';
import { auditChainKey, createAuditLogMethods } from './auditLog';
import { createRetentionPolicyMethods } from './retentionPolicy';
import { createEnterpriseAuditMethods } from './enterpriseAudit';
import { createChatProjectModel } from '~/models/chatProject';
import { createConversationModel } from '~/models/convo';
import { createAuditLogModel } from '~/models/auditLog';
import { createArtifactModel } from '~/models/artifact';
import { createWorkflowModel } from '~/models/workflow';
import { createMessageModel } from '~/models/message';
import { createMemoryModel } from '~/models/memory';
import { createIndiaRecordMethods } from './india';
import { createGroupModel } from '~/models/group';
import { createFileModel } from '~/models/file';
import { createUserModel } from '~/models/user';
import { createScimMethods } from './scim';

const hashScimToken = (token: string) => createHash('sha256').update(token).digest('hex');

jest.mock('~/config/winston', () => ({
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
}));

let mongoServer: MongoMemoryServer;
let User: ReturnType<typeof createUserModel>;
let Group: ReturnType<typeof createGroupModel>;
let Conversation: ReturnType<typeof createConversationModel>;
let Message: ReturnType<typeof createMessageModel>;
let FileModel: ReturnType<typeof createFileModel>;
let ChatProject: ReturnType<typeof createChatProjectModel>;
let AuditLog: ReturnType<typeof createAuditLogModel>;

const scim = () => createScimMethods(mongoose);
const retention = () => createRetentionPolicyMethods(mongoose);
const domains = () => createDomainVerificationMethods(mongoose);
const compliance = () => createComplianceExportMethods(mongoose);
const enterpriseAudit = () => createEnterpriseAuditMethods(mongoose);
const auditLog = () => createAuditLogMethods(mongoose);

const OLD = new Date('2020-01-01T00:00:00.000Z');

async function clearAll() {
  await Promise.all([
    User.deleteMany({}),
    Group.deleteMany({}),
    Conversation.deleteMany({}),
    Message.deleteMany({}),
    FileModel.deleteMany({}),
    ChatProject.deleteMany({}),
    mongoose.connection.collection('auditlogs').deleteMany({}),
    mongoose.connection.collection('scimtokens').deleteMany({}),
    mongoose.connection.collection('retentionpolicies').deleteMany({}),
    mongoose.connection.collection('domainverifications').deleteMany({}),
    mongoose.connection.collection('complianceexports').deleteMany({}),
  ]);
}

jest.setTimeout(120000);

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  await mongoose.connect(mongoServer.getUri());
  User = createUserModel(mongoose);
  Group = createGroupModel(mongoose);
  Conversation = createConversationModel(mongoose);
  Message = createMessageModel(mongoose);
  FileModel = createFileModel(mongoose);
  ChatProject = createChatProjectModel(mongoose);
  AuditLog = createAuditLogModel(mongoose);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

beforeEach(async () => {
  await clearAll();
});

describe('SCIM methods', () => {
  it('stores hashed tokens per tenant and revokes them', async () => {
    const methods = scim();
    const token = await methods.createScimToken({
      name: 'Okta',
      tenantId: 'tenant-a',
      tokenHash: hashScimToken('scim_secret'),
      tokenPrefix: 'scim_secret',
    });
    await methods.createScimToken({
      name: 'Other',
      tenantId: 'tenant-b',
      tokenHash: hashScimToken('scim_other'),
      tokenPrefix: 'scim_other',
    });
    expect((await methods.listScimTokens('tenant-a')).map((t) => t.name)).toEqual(['Okta']);
    expect((await methods.findScimTokenByHash(hashScimToken('scim_secret')))?.tenantId).toBe(
      'tenant-a',
    );
    const revoked = await methods.revokeScimToken('tenant-a', token.id);
    expect(revoked?.revokedAt).toBeInstanceOf(Date);
    expect(await methods.findScimTokenByHash(hashScimToken('scim_secret'))).toBeNull();
    expect(await methods.revokeScimToken('tenant-b', token.id)).toBeNull();
  });

  it('provisions, filters, updates and deprovisions users scoped by tenant', async () => {
    const methods = scim();
    const ada = await methods.scimCreateUser('tenant-a', {
      userName: 'ada@example.com',
      email: 'ada@example.com',
      name: 'Ada Lovelace',
      externalId: 'ext-ada',
      role: 'USER',
    });
    await methods.scimCreateUser('tenant-b', {
      userName: 'bob@example.com',
      email: 'bob@example.com',
      name: 'Bob',
    });

    const eq = await methods.scimListUsers('tenant-a', {
      startIndex: 1,
      count: 10,
      filter: { attribute: 'userName', operator: 'eq', value: 'ada@example.com' },
    });
    expect(eq.total).toBe(1);
    expect(eq.users[0].id).toBe(ada.id);

    const co = await methods.scimListUsers('tenant-a', {
      startIndex: 1,
      count: 10,
      filter: { attribute: 'displayName', operator: 'co', value: 'love' },
    });
    expect(co.users).toHaveLength(1);

    expect(await methods.scimGetUser('tenant-b', ada.id)).toBeNull();
    const updated = await methods.scimUpdateUser('tenant-a', ada.id, {
      active: false,
      name: 'Ada King',
    });
    expect(updated).toMatchObject({ active: false, name: 'Ada King' });

    const group = await methods.scimCreateGroup('tenant-a', {
      displayName: 'Engineering',
      memberIds: [ada.id],
    });
    expect(group.memberIds).toEqual(['ext-ada']);
    expect(
      (await methods.scimResolveGroupMembers('tenant-a', group.memberIds)).map((u) => u.id),
    ).toEqual([ada.id]);

    expect(await methods.scimDeleteUser('tenant-a', ada.id)).toBe(true);
    const after = await methods.scimGetGroup('tenant-a', group.id);
    expect(after?.memberIds).toEqual([]);
  });
});

describe('domain verification methods', () => {
  it('creates, verifies, lists and removes domains', async () => {
    const methods = domains();
    const created = await methods.createDomainVerification('tenant-a', {
      domain: 'Example.COM',
      verificationToken: 'tok',
      createdBy: 'admin-1',
    });
    expect(created).toMatchObject({ domain: 'example.com', status: 'pending' });
    expect(await methods.findDomainVerificationByDomain('tenant-a', 'example.com')).not.toBeNull();
    expect(await methods.findDomainVerificationByDomain('tenant-b', 'example.com')).toBeNull();

    await expect(
      methods.createDomainVerification('tenant-a', {
        domain: 'example.com',
        verificationToken: 'tok2',
      }),
    ).rejects.toMatchObject({ code: 11000 });

    const verified = await methods.setDomainVerificationResult('tenant-a', created.id, {
      verified: true,
    });
    expect(verified?.status).toBe('verified');
    expect(verified?.verifiedAt).toBeInstanceOf(Date);

    expect(await methods.listDomainVerifications('tenant-a')).toHaveLength(1);
    expect(await methods.deleteDomainVerification('tenant-a', created.id)).not.toBeNull();
    expect(await methods.getDomainVerification('tenant-a', created.id)).toBeNull();
  });
});

describe('retention policy methods and purge', () => {
  it('validates, updates and deletes policies', async () => {
    const methods = retention();
    const created = await methods.createRetentionPolicy('tenant-a', {
      scope: 'user',
      targetId: 'user-1',
      conversationDays: 30,
      uploadDays: null,
      auditDays: 365,
    });
    expect(created).toMatchObject({
      conversationDays: 30,
      uploadDays: null,
      auditDays: 365,
      memoryDays: null,
      artifactDays: null,
      workflowDays: null,
      indiaRecordDays: null,
    });
    await expect(
      methods.createRetentionPolicy('tenant-a', {
        scope: 'user',
        targetId: 'user-1',
        conversationDays: 10,
      }),
    ).rejects.toMatchObject({ code: 11000 });
    const updated = await methods.updateRetentionPolicy('tenant-a', created.id, {
      enabled: false,
      conversationDays: null,
    });
    expect(updated).toMatchObject({ enabled: false, conversationDays: null });
    await expect(
      methods.updateRetentionPolicy('tenant-a', created.id, { uploadDays: 0 }),
    ).rejects.toThrow();
    expect(await methods.listRetentionPolicies('tenant-a')).toHaveLength(1);
    expect(await methods.listRetentionPolicies('tenant-b')).toHaveLength(0);
    expect(await methods.deleteRetentionPolicy('tenant-a', created.id)).not.toBeNull();
  });

  it('reports dry-run counts and purges conversations, messages, files and audit prefix', async () => {
    const methods = retention();
    const user = await User.create({
      email: 'ada@example.com',
      name: 'Ada',
      role: 'USER',
      provider: 'local',
      emailVerified: true,
      tenantId: 'tenant-a',
    });
    const userId = user._id.toString();
    await Conversation.create({
      conversationId: 'conv-old',
      title: 'Old',
      endpoint: 'openAI',
      user: userId,
      tenantId: 'tenant-a',
    });
    await Conversation.create({
      conversationId: 'conv-new',
      title: 'New',
      endpoint: 'openAI',
      user: userId,
      tenantId: 'tenant-a',
    });
    await Message.create({
      messageId: 'msg-old',
      conversationId: 'conv-old',
      user: userId,
      text: 'old',
      tenantId: 'tenant-a',
    });
    await FileModel.create({
      user: user._id,
      file_id: 'file-old',
      bytes: 10,
      filename: 'old.txt',
      filepath: '/old.txt',
      type: 'text/plain',
      conversationId: 'conv-old',
      tenantId: 'tenant-a',
    });
    await mongoose.connection
      .collection('conversations')
      .updateMany({ conversationId: 'conv-old' }, { $set: { updatedAt: OLD, createdAt: OLD } });
    await mongoose.connection
      .collection('files')
      .updateMany({ file_id: 'file-old' }, { $set: { updatedAt: OLD, createdAt: OLD } });
    const chainKey = auditChainKey('tenant-a');
    await mongoose.connection.collection('auditlogs').insertMany([
      {
        schemaVersion: 1,
        category: 'grant',
        action: 'grant.assigned',
        outcome: 'success',
        severity: 'info',
        actor: { type: 'user', name: 'Admin' },
        target: { type: 'role', id: 'ADMIN', name: 'ADMIN' },
        tenantId: 'tenant-a',
        chainKey,
        seq: 1,
        prevHash: '0'.repeat(64),
        hash: 'a'.repeat(64),
        createdAt: OLD,
      },
      {
        schemaVersion: 1,
        category: 'grant',
        action: 'grant.assigned',
        outcome: 'success',
        severity: 'info',
        actor: { type: 'user', name: 'Admin' },
        target: { type: 'role', id: 'ADMIN', name: 'ADMIN' },
        tenantId: 'tenant-a',
        chainKey,
        seq: 2,
        prevHash: 'a'.repeat(64),
        hash: 'b'.repeat(64),
        createdAt: new Date(),
      },
    ]);

    const input = {
      scope: 'user' as const,
      targetId: userId,
      conversationDays: 30,
      uploadDays: 30,
      auditDays: 30,
      now: new Date('2025-06-01T00:00:00.000Z'),
    };
    const dry = await methods.runRetentionPurge('tenant-a', { ...input, dryRun: true });
    expect(dry.dryRun).toBe(true);
    expect(dry.counts).toEqual({
      conversations: 1,
      messages: 1,
      files: 1,
      auditEntries: 1,
      memories: 0,
      artifacts: 0,
      workflows: 0,
      indiaRecords: 0,
      meiliDocuments: 0,
    });
    expect(await Conversation.countDocuments({})).toBe(2);
    expect(await FileModel.countDocuments({ expiredAt: { $exists: true } })).toBe(0);

    const live = await methods.runRetentionPurge('tenant-a', { ...input, dryRun: false });
    expect(live.counts).toEqual({
      conversations: 1,
      messages: 1,
      files: 1,
      auditEntries: 1,
      memories: 0,
      artifacts: 0,
      workflows: 0,
      indiaRecords: 0,
      meiliDocuments: 0,
    });
    expect(await Conversation.countDocuments({})).toBe(1);
    expect(await Message.countDocuments({})).toBe(0);
    expect(await FileModel.countDocuments({ expiredAt: { $exists: true } })).toBe(1);
    expect(await AuditLog.countDocuments({ chainKey })).toBe(1);
  });

  it('purges workspace conversations and files through projects', async () => {
    const methods = retention();
    await ChatProject.create({ name: 'P', user: 'u1', workspaceId: 'ws-1', tenantId: 'tenant-a' });
    const project = await ChatProject.findOne({ workspaceId: 'ws-1' }).lean();
    await Conversation.create({
      conversationId: 'ws-conv',
      title: 'WS',
      endpoint: 'openAI',
      user: 'u1',
      chatProjectId: project!._id.toString(),
      tenantId: 'tenant-a',
    });
    await Conversation.create({
      conversationId: 'other-conv',
      title: 'Other',
      endpoint: 'openAI',
      user: 'u2',
      tenantId: 'tenant-a',
    });
    await Message.create({
      messageId: 'ws-msg',
      conversationId: 'ws-conv',
      user: 'u1',
      text: 'x',
      tenantId: 'tenant-a',
    });
    await FileModel.create({
      user: new Types.ObjectId(),
      file_id: 'ws-file',
      bytes: 5,
      filename: 'ws.txt',
      filepath: '/ws.txt',
      type: 'text/plain',
      conversationId: 'ws-conv',
      tenantId: 'tenant-a',
    });
    await mongoose.connection
      .collection('conversations')
      .updateMany({ conversationId: 'ws-conv' }, { $set: { updatedAt: OLD, createdAt: OLD } });
    await mongoose.connection
      .collection('files')
      .updateMany({ file_id: 'ws-file' }, { $set: { updatedAt: OLD, createdAt: OLD } });
    const report = await methods.runRetentionPurge('tenant-a', {
      scope: 'workspace',
      targetId: 'ws-1',
      conversationDays: 30,
      uploadDays: 30,
      now: new Date('2025-06-01T00:00:00.000Z'),
      dryRun: false,
    });
    expect(report.counts).toMatchObject({ conversations: 1, messages: 1, files: 1 });
    expect(await Conversation.countDocuments({})).toBe(1);
  });

  it('purges extended categories (memories, artifacts, workflows, India records) and calls the Meili hook', async () => {
    const methods = retention();
    const MemoryEntry = createMemoryModel(mongoose);
    const Artifact = createArtifactModel(mongoose);
    const Workflow = createWorkflowModel(mongoose);
    const india = createIndiaRecordMethods(mongoose);
    const WorkflowTrigger = mongoose.models.WorkflowTrigger
      ? mongoose.models.WorkflowTrigger
      : mongoose.model(
          'WorkflowTrigger',
          new mongoose.Schema({
            workflowId: mongoose.Schema.Types.ObjectId,
            tenantId: String,
          }),
          'workflow_triggers',
        );

    const user = new Types.ObjectId();
    const otherUser = new Types.ObjectId();
    const userId = user.toString();
    await MemoryEntry.create({
      userId: user,
      key: 'stale_memory',
      value: 'old',
      updated_at: OLD,
      tenantId: 'tenant-a',
    });
    await MemoryEntry.create({
      userId: otherUser,
      key: 'fresh_memory',
      value: 'new',
      tenantId: 'tenant-a',
    });
    await Artifact.create({ title: 'old artifact', type: 'code', user, tenantId: 'tenant-a' });
    const workflow = await Workflow.create({
      name: 'Old flow',
      slug: 'old-flow',
      createdBy: user,
      tenantId: 'tenant-a',
    });
    await (WorkflowTrigger as mongoose.Model<IWorkflowTriggerDocument>).create({
      workflowId: workflow._id,
      createdBy: user,
      tenantId: 'tenant-a',
    });
    await india.createIndiaRecord(userId, 'invoice', { total: 1 });
    await mongoose.connection
      .collection('memoryentries')
      .updateMany({ tenantId: 'tenant-a' }, { $set: { updated_at: OLD } });
    await mongoose.connection
      .collection('artifacts')
      .updateMany({ tenantId: 'tenant-a' }, { $set: { updatedAt: OLD, createdAt: OLD } });
    await mongoose.connection
      .collection('workflows')
      .updateMany({ tenantId: 'tenant-a' }, { $set: { updatedAt: OLD, createdAt: OLD } });
    await mongoose.connection
      .collection('indiarecords')
      .updateMany({}, { $set: { updatedAt: OLD, createdAt: OLD } });

    // Conversation purge candidate for the Meili hook.
    await Conversation.create({
      conversationId: 'old-conv',
      title: 'Old',
      endpoint: 'openAI',
      user: userId,
      tenantId: 'tenant-a',
    });
    await mongoose.connection
      .collection('conversations')
      .updateMany({ conversationId: 'old-conv' }, { $set: { updatedAt: OLD } });

    const meiliDelete = jest.fn(async () => 2);
    const now = new Date('2025-06-01T00:00:00.000Z');
    const dry = await methods.runRetentionPurge('tenant-a', {
      scope: 'user',
      targetId: userId,
      conversationDays: 30,
      memoryDays: 30,
      artifactDays: 30,
      workflowDays: 30,
      indiaRecordDays: 30,
      dryRun: true,
      now,
      meiliDelete,
    });
    expect(dry.counts).toMatchObject({
      conversations: 1,
      memories: 1,
      artifacts: 1,
      workflows: 1,
      indiaRecords: 1,
      meiliDocuments: 0,
    });
    expect(meiliDelete).not.toHaveBeenCalled();

    const live = await methods.runRetentionPurge('tenant-a', {
      scope: 'user',
      targetId: userId,
      conversationDays: 30,
      memoryDays: 30,
      artifactDays: 30,
      workflowDays: 30,
      indiaRecordDays: 30,
      dryRun: false,
      now,
      meiliDelete,
    });
    expect(live.counts).toMatchObject({
      conversations: 1,
      memories: 1,
      artifacts: 1,
      workflows: 1,
      indiaRecords: 1,
      meiliDocuments: 2,
    });
    expect(meiliDelete).toHaveBeenCalledWith(['old-conv']);
    expect(await MemoryEntry.countDocuments({ tenantId: 'tenant-a' })).toBe(1);
    expect(await Artifact.countDocuments({ tenantId: 'tenant-a' })).toBe(0);
    expect(await Workflow.countDocuments({ tenantId: 'tenant-a' })).toBe(0);
    expect(await WorkflowTrigger.countDocuments({})).toBe(0);
    expect(await mongoose.models.IndiaRecord.countDocuments({ user: userId })).toBe(0);
  });
});

describe('enterprise audit methods', () => {
  it('filters by actor, target, action and date and reports retention metadata', async () => {
    const methods = enterpriseAudit();
    const writer = auditLog();
    const actorId = new Types.ObjectId().toString();
    await writer.recordAuditEntry({
      action: 'grant.assigned',
      actor: { type: 'user', id: actorId, name: 'Ada Admin' },
      target: { type: 'role', id: 'ADMIN', name: 'ADMIN' },
      tenantId: 'tenant-a',
    });
    await writer.recordAuditEntry({
      action: 'enterprise.domain_added',
      actor: { type: 'user', id: new Types.ObjectId().toString(), name: 'Other' },
      target: { type: 'domain', id: 'dom-1', name: 'example.com' },
      tenantId: 'tenant-a',
    });
    await writer.recordAuditEntry({
      action: 'grant.assigned',
      actor: { type: 'user', name: 'Platform' },
      target: { type: 'role', id: 'ADMIN', name: 'ADMIN' },
    });

    const byActor = await methods.listEnterpriseAuditPage('tenant-a', { actorId });
    expect(byActor.total).toBe(1);
    expect(byActor.entries[0].actor.id).toBe(actorId);

    const byTarget = await methods.listEnterpriseAuditPage('tenant-a', {
      targetType: 'domain',
      targetId: 'dom-1',
    });
    expect(byTarget.total).toBe(1);

    const byAction = await methods.listEnterpriseAuditPage('tenant-a', {
      action: ['enterprise.domain_added'],
      from: new Date(Date.now() - 60_000),
      to: new Date(Date.now() + 60_000),
    });
    expect(byAction.total).toBe(1);

    const streamed: string[] = [];
    const streamResult = await methods.streamEnterpriseAuditEntries(
      'tenant-a',
      { actorQuery: 'Ada' },
      (entry) => {
        streamed.push(entry.id);
      },
    );
    expect(streamResult.count).toBe(1);
    expect(streamed).toHaveLength(1);

    await retention().createRetentionPolicy('tenant-a', {
      scope: 'user',
      targetId: actorId,
      auditDays: 90,
    });
    const metadata = await methods.getEnterpriseAuditRetention('tenant-a', 365);
    expect(metadata.totalEntries).toBe(2);
    expect(metadata.defaultAuditDays).toBe(365);
    expect(metadata.policies).toHaveLength(1);
    expect(metadata.policies[0].auditDays).toBe(90);
  });
});

describe('compliance export methods', () => {
  it('collects user data and stores export status/data', async () => {
    const methods = compliance();
    const user = await User.create({
      email: 'ada@example.com',
      name: 'Ada',
      role: 'USER',
      provider: 'local',
      emailVerified: true,
      tenantId: 'tenant-a',
    });
    const userId = user._id.toString();
    await Conversation.create({
      conversationId: 'conv-1',
      title: 'Chat',
      endpoint: 'openAI',
      user: userId,
      tenantId: 'tenant-a',
    });
    await Message.create({
      messageId: 'msg-1',
      conversationId: 'conv-1',
      user: userId,
      sender: 'User',
      text: 'hello',
      tenantId: 'tenant-a',
    });
    await FileModel.create({
      user: user._id,
      file_id: 'file-1',
      bytes: 12,
      filename: 'notes.txt',
      filepath: '/secret/notes.txt',
      type: 'text/plain',
      conversationId: 'conv-1',
      text: 'secret text',
      tenantId: 'tenant-a',
    });
    await auditLog().recordAuditEntry({
      action: 'enterprise.scim_token_created',
      actor: { type: 'user', id: userId, name: 'Ada' },
      target: { type: 'scim_token', id: 'tok-1', name: 'Okta' },
      tenantId: 'tenant-a',
    });

    const created = await methods.createComplianceExport('tenant-a', {
      scope: 'user',
      targetId: userId,
      include: ['conversations', 'files', 'audit', 'settings'],
    });
    expect(created.status).toBe('pending');
    expect(created.include).toEqual(['conversations', 'files', 'audit', 'settings']);

    const collected = await methods.collectComplianceData('tenant-a', {
      scope: 'user',
      targetId: userId,
      include: ['conversations', 'files', 'audit', 'settings'],
    });
    expect(collected.users).toHaveLength(1);
    expect(collected.users[0]).not.toHaveProperty('password');
    expect(collected.conversations).toHaveLength(1);
    expect(collected.messages).toHaveLength(1);
    expect(collected.files).toHaveLength(1);
    expect(collected.files[0]).not.toHaveProperty('text');
    expect(collected.files[0]).not.toHaveProperty('filepath');
    expect(collected.audit).toHaveLength(1);
    expect(collected.settings).toHaveProperty('user');

    const updated = await methods.updateComplianceExport('tenant-a', created.id, {
      status: 'completed',
      data: Buffer.from('zip-bytes'),
      filename: 'export.zip',
      sizeBytes: 9,
      counts: { conversations: 1 },
    });
    expect(updated?.status).toBe('completed');
    const withData = await methods.getComplianceExportWithData('tenant-a', created.id);
    expect(withData?.data?.toString()).toBe('zip-bytes');
    expect(await methods.getComplianceExport('tenant-b', created.id)).toBeNull();
    expect(await methods.listComplianceExports('tenant-a')).toHaveLength(1);
  });
});
