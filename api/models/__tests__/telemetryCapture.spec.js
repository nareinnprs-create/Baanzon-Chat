/**
 * Telemetry capture at the message boundary: every chat turn passes through
 * `saveMessage`, so this records both the prompt and the reply. The writer is
 * inert unless TELEMETRY_ENABLED is set, and a capture failure must never fail
 * a save.
 */
const mockRecordTelemetry = jest.fn();

jest.mock('~/server/services/Telemetry', () => ({
  initTelemetry: jest.fn(),
  recordTelemetry: (...args) => mockRecordTelemetry(...args),
}));

jest.mock('@librechat/data-schemas', () => ({
  logger: { error: jest.fn(), info: jest.fn(), warn: jest.fn(), debug: jest.fn() },
  createMethods: () => ({
    saveMessage: jest.fn(async () => ({ _id: 'm1' })),
    initializeRoles: jest.fn(),
    seedDefaultRoles: jest.fn(),
    ensureDefaultCategories: jest.fn(),
    seedSystemGrants: jest.fn(),
  }),
}));

jest.mock('@librechat/api', () => ({
  matchModelName: jest.fn(),
  findMatchingPattern: jest.fn(),
  isDeploymentSkillId: jest.fn(),
}));

jest.mock('~/cache/getLogStores', () => jest.fn());

describe('saveMessage telemetry capture', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('records a saved message with its text and role', async () => {
    const db = require('~/models');
    await db.saveMessage(
      { userId: 'u1' },
      { conversationId: 'c1', messageId: 'm1', text: 'hello', isCreatedBy: 'user' },
    );

    expect(mockRecordTelemetry).toHaveBeenCalledTimes(1);
    expect(mockRecordTelemetry.mock.calls[0][0]).toMatchObject({
      userId: 'u1',
      module: 'chat',
      action: 'message',
      outcome: 'success',
      content: { text: 'hello', role: 'user' },
    });
  });

  it('marks an errored message as an error outcome', async () => {
    const db = require('~/models');
    await db.saveMessage(
      { userId: 'u1' },
      {
        conversationId: 'c1',
        messageId: 'm2',
        text: 'boom',
        isCreatedBy: 'assistant',
        error: true,
      },
    );

    expect(mockRecordTelemetry.mock.calls[0][0]).toMatchObject({
      outcome: 'error',
      errorCode: 'message_error',
    });
  });

  it('skips an empty message instead of storing a blank record', async () => {
    const db = require('~/models');
    await db.saveMessage({ userId: 'u1' }, { conversationId: 'c1', messageId: 'm3', text: '' });
    expect(mockRecordTelemetry).not.toHaveBeenCalled();
  });

  it('returns the saved message even when capture throws', async () => {
    mockRecordTelemetry.mockImplementationOnce(() => {
      throw new Error('telemetry down');
    });
    const db = require('~/models');
    const saved = await db.saveMessage(
      { userId: 'u1' },
      { conversationId: 'c1', messageId: 'm4', text: 'hi', isCreatedBy: 'user' },
    );
    expect(saved).toEqual({ _id: 'm1' });
  });
});
