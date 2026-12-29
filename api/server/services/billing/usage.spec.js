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

describe('usage.grantPack', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('guards the credit increment with an idempotency key atomically', async () => {
    const updateOne = jest.fn().mockResolvedValue({});
    mongoose.connection.db.collection.mockReturnValue({ updateOne });

    await usage.grantPack('u1', 500, 30, 'dodo:pay_1');

    expect(updateOne).toHaveBeenCalledTimes(1);
    const [filter, update] = updateOne.mock.calls[0];
    expect(String(filter._id)).toBe('u1');
    expect(filter.billingGrantKeys).toEqual({ $ne: 'dodo:pay_1' });
    expect(update.$inc).toEqual({ packCredits: 500 });
    expect(update.$push).toEqual({
      billingGrantKeys: { $each: ['dodo:pay_1'], $slice: -200 },
    });
  });

  it('keeps the unkeyed increment for callers without an idempotency key', async () => {
    const updateOne = jest.fn().mockResolvedValue({});
    mongoose.connection.db.collection.mockReturnValue({ updateOne });

    await usage.grantPack('u1', 100, 30);

    const [filter, update] = updateOne.mock.calls[0];
    expect(filter.billingGrantKeys).toBeUndefined();
    expect(update.$push).toBeUndefined();
    expect(update.$inc).toEqual({ packCredits: 100 });
  });
});

describe('usage.revokePack', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('decrements pack credits with a zero floor and clears expiry when exhausted', async () => {
    const updateOne = jest.fn().mockResolvedValue({});
    mongoose.connection.db.collection.mockReturnValue({ updateOne });

    await usage.revokePack('u1', 500);

    expect(mongoose.connection.db.collection).toHaveBeenCalledWith('users');
    expect(updateOne).toHaveBeenCalledTimes(3);
    const [incFilter, incUpdate] = updateOne.mock.calls[0];
    expect(String(incFilter._id)).toBe('u1');
    expect(incUpdate).toEqual({ $inc: { packCredits: -500 } });
    const [floorFilter, floorUpdate] = updateOne.mock.calls[1];
    expect(String(floorFilter._id)).toBe('u1');
    expect(floorUpdate).toEqual({ $max: { packCredits: 0 } });
    const [expiryFilter, expiryUpdate] = updateOne.mock.calls[2];
    expect(String(expiryFilter._id)).toBe('u1');
    expect(expiryFilter.packCredits).toEqual({ $lte: 0 });
    expect(expiryUpdate).toEqual({ $set: { packExpiresAt: null } });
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
