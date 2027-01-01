import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createDeepResearchRunModel } from '~/models/deepResearchRun';
import { createDeepResearchRunMethods } from './deepResearchRun';

jest.setTimeout(60000);

jest.mock('~/config/winston', () => ({
  error: jest.fn(),
  warn: jest.fn(),
  info: jest.fn(),
  debug: jest.fn(),
}));

let mongoServer: MongoMemoryServer;
let methods: ReturnType<typeof createDeepResearchRunMethods>;

const userId = new mongoose.Types.ObjectId().toString();
const otherUserId = new mongoose.Types.ObjectId().toString();

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  await mongoose.connect(mongoServer.getUri());
  createDeepResearchRunModel(mongoose);
  await mongoose.models.DeepResearchRun.init();
  methods = createDeepResearchRunMethods(mongoose);
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

beforeEach(async () => {
  await mongoose.models.DeepResearchRun.deleteMany({});
});

describe('deepResearchRun methods', () => {
  it('creates, reads, lists, updates and deletes owner-scoped runs', async () => {
    const created = await methods.createDeepResearchRun({
      user: userId,
      topic: '  Fusion  ',
      templateId: 'market',
      status: 'completed',
      report: { title: 'Fusion outlook', sections: [] } as never,
      stepCursor: { activeStepId: null, completedStepIds: ['step-1'] },
    });
    expect(created.topic).toBe('Fusion');
    expect(created.status).toBe('completed');
    expect(created.templateId).toBe('market');
    expect(created.stepCursor?.completedStepIds).toEqual(['step-1']);

    const runId = String(created._id);
    expect((await methods.getDeepResearchRun(userId, runId))?.topic).toBe('Fusion');
    expect(await methods.getDeepResearchRun(otherUserId, runId)).toBeNull();

    const listed = await methods.listDeepResearchRuns(userId, 10);
    expect(listed.map((run) => String(run._id))).toEqual([runId]);
    expect(await methods.listDeepResearchRuns(otherUserId)).toEqual([]);

    const updated = await methods.updateDeepResearchRun(userId, runId, {
      topic: 'Fusion 2',
      stepCursor: { activeStepId: 'step-2', completedStepIds: ['step-1'] },
    });
    expect(updated?.topic).toBe('Fusion 2');
    expect(updated?.stepCursor?.activeStepId).toBe('step-2');
    expect(await methods.updateDeepResearchRun(otherUserId, runId, { topic: 'Nope' })).toBeNull();

    expect(await methods.deleteDeepResearchRun(otherUserId, runId)).toBe(false);
    expect(await methods.deleteDeepResearchRun(userId, runId)).toBe(true);
    expect(await methods.getDeepResearchRun(userId, runId)).toBeNull();
  });

  it('rejects invalid owners/topics and tolerates malformed ids', async () => {
    await expect(methods.createDeepResearchRun({ user: 'bad', topic: 'Fusion' })).rejects.toThrow(
      /user/i,
    );
    await expect(methods.createDeepResearchRun({ user: userId, topic: '   ' })).rejects.toThrow(
      /topic/i,
    );

    expect(await methods.getDeepResearchRun(userId, 'bad')).toBeNull();
    expect(await methods.updateDeepResearchRun(userId, 'bad', { topic: 'X' })).toBeNull();
    expect(await methods.deleteDeepResearchRun(userId, 'bad')).toBe(false);
  });
});
