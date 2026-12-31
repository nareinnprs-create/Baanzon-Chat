/**
 * Per-turn token/cost ledger for text-only voice turns (V-30).
 * Best-effort: a ledger failure never fails the user's turn.
 */
const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');

async function recordVoiceTokens(userId, { inputText = '', reply = '', providerTotalTokens } = {}) {
  const estimatedTokens = Math.max(1, Math.ceil((inputText.length + reply.length) / 4));
  const tokens =
    typeof providerTotalTokens === 'number' && providerTotalTokens > 0
      ? providerTotalTokens
      : estimatedTokens;
  const record = {
    userId: String(userId),
    kind: 'text-turn',
    tokens,
    providerTotalTokens: providerTotalTokens ?? null,
    estimatedUsd: Math.round(tokens * 0.0000005 * 1e6) / 1e6,
    createdAt: new Date(),
  };
  try {
    await mongoose.connection.db.collection('voice_token_ledger').insertOne(record);
    logger.info('[voice] text turn cost', {
      userId: record.userId,
      tokens,
      estimatedUsd: record.estimatedUsd,
    });
  } catch (err) {
    logger.warn('[voice] token ledger write failed', { error: err.message });
  }
  return record;
}

module.exports = { recordVoiceTokens };
