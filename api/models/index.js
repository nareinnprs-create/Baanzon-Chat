const mongoose = require('mongoose');
const { createMethods } = require('@librechat/data-schemas');
const { matchModelName, findMatchingPattern, isDeploymentSkillId } = require('@librechat/api');
const getLogStores = require('~/cache/getLogStores');
const Telemetry = require('~/server/services/Telemetry');

const methods = createMethods(mongoose, {
  matchModelName,
  findMatchingPattern,
  isExternalSkillId: isDeploymentSkillId,
  getCache: getLogStores,
});

/** The telemetry service must not require this module (that edge was a cycle). */
Telemetry.initTelemetry({
  persist: methods.recordTelemetryEvents,
  isOptedOut: methods.isTelemetryOptedOut,
});

/**
 * Telemetry capture at the message boundary.
 *
 * `saveMessage` is the one place every chat turn passes through - the user's
 * prompt and the assistant's reply are both persisted here - so it captures
 * both directions without hooking the streaming pipeline. The writer is
 * fire-and-forget and constructed disabled unless `TELEMETRY_ENABLED=true`, so
 * this is inert until capture is switched on.
 *
 * The service is required at load and given this module's methods, so it never
 * requires `~/models` back - that cycle used to fail the static check.
 */
const baseSaveMessage = methods.saveMessage;
methods.saveMessage = async function saveMessageWithTelemetry(...args) {
  const saved = await baseSaveMessage.apply(this, args);

  try {
    const [context, params] = args;
    const text = typeof params?.text === 'string' ? params.text : '';
    if (saved && context?.userId && text) {
      Telemetry.recordTelemetry({
        userId: context.userId,
        conversationId: params?.conversationId,
        module: 'chat',
        action: 'message',
        outcome: params?.error ? 'error' : 'success',
        model: params?.model,
        errorCode: params?.error ? 'message_error' : undefined,
        content: {
          text,
          role: params?.isCreatedBy,
          messageId: params?.messageId,
          parentMessageId: params?.parentMessageId,
          tokenCount: params?.tokenCount,
          error: params?.error === true,
          files: Array.isArray(params?.files)
            ? params.files.map((file) => ({
                file_id: file?.file_id,
                filename: file?.filename,
                type: file?.type,
                bytes: file?.bytes,
              }))
            : undefined,
        },
      });
    }
  } catch (error) {
    /** Telemetry must never fail a message save. */
    require('@librechat/data-schemas').logger.error('[telemetry] capture skipped:', error?.message);
  }

  return saved;
};

const seedDatabase = async () => {
  await methods.initializeRoles();
  await methods.seedDefaultRoles();
  await methods.ensureDefaultCategories();
  await methods.seedSystemGrants();
};

module.exports = {
  ...methods,
  seedDatabase,
};
