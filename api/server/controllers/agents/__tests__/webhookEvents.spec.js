const mockEmitWebhookEvent = jest.fn(async () => ({ eventId: 'evt-1', deliveries: [] }));

jest.mock('@librechat/data-schemas', () => ({
  logger: { debug: jest.fn(), error: jest.fn(), warn: jest.fn(), info: jest.fn() },
}));

jest.mock('~/server/routes/publicApi', () => ({
  emitWebhookEvent: (...args) => mockEmitWebhookEvent(...args),
}));

const { emitAgentRunCompleted, setWebhookEmitter } = require('../webhookEvents');

describe('agent webhook events', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setWebhookEmitter(mockEmitWebhookEvent);
  });

  it('emits agent.run.completed with run, agent and status context', () => {
    emitAgentRunCompleted({
      userId: 'user-1',
      tenantId: 'tenant-a',
      runId: 'run-1',
      agentId: 'agent-1',
      status: 'completed',
    });
    expect(mockEmitWebhookEvent).toHaveBeenCalledWith({
      userId: 'user-1',
      tenantId: 'tenant-a',
      event: 'agent.run.completed',
      data: { runId: 'run-1', agentId: 'agent-1', status: 'completed' },
    });
  });

  it('ignores events without a userId', () => {
    emitAgentRunCompleted({ runId: 'run-1' });
    expect(mockEmitWebhookEvent).not.toHaveBeenCalled();
  });
});
