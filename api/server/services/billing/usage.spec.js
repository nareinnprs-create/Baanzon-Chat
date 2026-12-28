jest.mock('mongoose', () => ({
  connection: { db: { collection: jest.fn() } },
  Types: {
    ObjectId: class ObjectId {
      constructor(id) {
        this.id = String(id);
      }
      toString() {
        return this.id;
      }
    },
  },
}));

jest.mock('~/server/services/billing/entitlements', () => ({
  enforcer: {},
  configForRequest: jest.fn(),
}));

const mongoose = require('mongoose');
const usage = require('./usage');

describe('usage.revokePack', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('decrements pack credits with a zero floor and clears expiry when exhausted', async () => {
    const updateOne = jest.fn().mockResolvedValue({});
    mongoose.connection.db.collection.mockReturnValue({ updateOne });

    await usage.revokePack('u1', 500);

    expect(mongoose.connection.db.collection).toHaveBeenCalledWith('users');
    expect(updateOne).toHaveBeenCalledTimes(1);
    const [filter, pipeline] = updateOne.mock.calls[0];
    expect(String(filter._id)).toBe('u1');
    expect(Array.isArray(pipeline)).toBe(true);
    const serialized = JSON.stringify(pipeline);
    expect(serialized).toContain('"$max":[0');
    expect(serialized).toContain('"$subtract"');
    expect(serialized).toContain('packExpiresAt');
  });

  it('ignores invalid or non-positive credit amounts', async () => {
    const updateOne = jest.fn();
    mongoose.connection.db.collection.mockReturnValue({ updateOne });

    await usage.revokePack('u1', 0);
    await usage.revokePack('u1', -10);
    await usage.revokePack('u1', Number.NaN);

    expect(updateOne).not.toHaveBeenCalled();
  });
});
