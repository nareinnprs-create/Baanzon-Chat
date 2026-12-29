import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { IScheduleRunDocument } from '~/types/schedule';
import scheduleRunSchema from '~/schema/scheduleRun';
import { createScheduleMethods } from './schedule';

describe('schedule run history methods', () => {
  let mongoServer: MongoMemoryServer;
  let methods: ReturnType<typeof createScheduleMethods>;
  let ScheduleRun: mongoose.Model<IScheduleRunDocument>;
  const user = new mongoose.Types.ObjectId();
  const otherUser = new mongoose.Types.ObjectId();

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    ScheduleRun =
      mongoose.models.ScheduleRun ||
      mongoose.model<IScheduleRunDocument>('ScheduleRun', scheduleRunSchema);
    methods = createScheduleMethods(mongoose);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await ScheduleRun.deleteMany({});
    await ScheduleRun.create([
      {
        scheduleId: 'sched-1',
        user,
        scheduledFor: new Date('2026-01-01T08:00:00.000Z'),
        firedAt: new Date('2026-01-01T08:00:01.000Z'),
        status: 'success',
      },
      {
        scheduleId: 'sched-1',
        user,
        scheduledFor: new Date('2026-01-02T08:00:00.000Z'),
        firedAt: new Date('2026-01-02T08:00:01.000Z'),
        status: 'error',
        error: 'boom',
      },
      {
        scheduleId: 'sched-2',
        user,
        scheduledFor: new Date('2026-01-03T08:00:00.000Z'),
        firedAt: new Date('2026-01-03T08:00:01.000Z'),
        status: 'skipped_overlap',
      },
      {
        scheduleId: 'sched-other',
        user: otherUser,
        scheduledFor: new Date('2026-01-04T08:00:00.000Z'),
        firedAt: new Date('2026-01-04T08:00:01.000Z'),
        status: 'success',
      },
    ]);
  });

  it('returns only the caller runs newest first and respects the limit', async () => {
    const limited = await methods.getRecentRunsForUser(user.toString(), 2);
    expect(limited).toHaveLength(2);
    expect(limited.map((run) => run.scheduleId)).toEqual(['sched-2', 'sched-1']);
    expect(limited[1].status).toBe('error');

    const all = await methods.getRecentRunsForUser(user.toString(), 50);
    expect(all).toHaveLength(3);
    expect(all.some((run) => run.scheduleId === 'sched-other')).toBe(false);
  });

  it('clamps invalid or oversized limits', async () => {
    const tooLarge = await methods.getRecentRunsForUser(user.toString(), 500);
    expect(tooLarge).toHaveLength(3);
    const invalid = await methods.getRecentRunsForUser(user.toString(), Number.NaN);
    expect(invalid).toHaveLength(3);
  });
});
