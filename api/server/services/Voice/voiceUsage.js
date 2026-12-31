/**
 * Shared voice usage runtime for HTTP routes and the realtime gateway.
 * One Redis/Mongo/enforcer wiring, one counter key space (V-20/V-21).
 */
const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const { ioredisClient, createVoiceRuntime } = require('@librechat/api');
const { enforcer } = require('~/server/services/billing/entitlements');

function counters() {
  return mongoose.connection.db.collection('usage_counters');
}

function createMongoCounters() {
  return {
    getCounter: async (key) => {
      const row = await counters().findOne({ key });
      return row?.count || 0;
    },
    incCounter: async (key, meta, delta) => {
      await counters().updateOne(
        { key },
        {
          $setOnInsert: { userId: meta.userId, date: meta.date, kind: meta.kind },
          $inc: { count: delta },
        },
        { upsert: true },
      );
    },
  };
}

let runtime = null;

function getVoiceRuntime() {
  if (!runtime) {
    runtime = createVoiceRuntime({
      redis: ioredisClient || null,
      mongo: createMongoCounters(),
      enforcer,
      now: Date.now,
    });
  }
  return runtime;
}

async function userTier(userId) {
  const user = await mongoose.connection.db
    .collection('users')
    .findOne(
      { _id: new mongoose.Types.ObjectId(String(userId)) },
      { projection: { subscriptionTier: 1 } },
    );
  return String(user?.subscriptionTier || 'free').toLowerCase();
}

async function chargeVoice(userId, seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return;
  }
  try {
    await getVoiceRuntime().usage.addUsed('voice', userId, seconds);
  } catch (error) {
    logger.warn(`[voice] metering write failed: ${error.message}`);
  }
}

async function chargeScribe(userId, seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return;
  }
  try {
    await getVoiceRuntime().usage.addUsed('stt', userId, seconds);
  } catch (error) {
    logger.warn(`[voice] scribe metering write failed: ${error.message}`);
  }
}

async function chargeTts(userId, chars) {
  if (!Number.isFinite(chars) || chars <= 0) {
    return;
  }
  try {
    await getVoiceRuntime().usage.addUsed('tts', userId, chars);
  } catch {
    /* metering failure never blocks read-aloud */
  }
}

function resetVoiceRuntimeForTests() {
  if (runtime) {
    runtime.close();
  }
  runtime = null;
}

module.exports = {
  getVoiceRuntime,
  userTier,
  chargeVoice,
  chargeScribe,
  chargeTts,
  resetVoiceRuntimeForTests,
};
