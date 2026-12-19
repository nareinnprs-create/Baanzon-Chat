import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { createBlockedAgentGuard } from './blocked';

function mockRes() {
  const state: { statusCode: number; body?: unknown } = { statusCode: 200 };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(body: unknown) {
      state.body = body;
      return res;
    },
  };
  return { res: res as unknown as Response, state };
}

function req(overrides: Record<string, unknown> = {}): ServerRequest {
  return {
    user: { id: 'user-1' },
    body: { endpoint: 'agents', agent_id: 'agent_1' },
    config: {},
    ...overrides,
  } as unknown as ServerRequest;
}

describe('createBlockedAgentGuard', () => {
  it('rejects a blocked primary agent with a clear 403 before the run starts', async () => {
    const isBlocked = jest.fn().mockResolvedValue(true);
    const guard = createBlockedAgentGuard({ isBlocked });
    const { res, state } = mockRes();
    const next = jest.fn();

    await guard(req() as never, res, next);

    expect(isBlocked).toHaveBeenCalledWith({ userId: 'user-1', agentId: 'agent_1' });
    expect(state.statusCode).toBe(403);
    expect(state.body).toMatchObject({
      error: 'This agent is blocked',
      code: 'AGENT_BLOCKED',
      agentId: 'agent_1',
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects a blocked addedConvo agent', async () => {
    const isBlocked = jest.fn(async ({ agentId }) => agentId === 'agent_2');
    const guard = createBlockedAgentGuard({ isBlocked });
    const { res, state } = mockRes();
    const next = jest.fn();

    await guard(
      req({
        body: {
          endpoint: 'agents',
          agent_id: 'agent_1',
          addedConvo: { agent_id: 'agent_2' },
        },
      }) as never,
      res,
      next,
    );

    expect(state.statusCode).toBe(403);
    expect(state.body).toMatchObject({ agentId: 'agent_2' });
    expect(next).not.toHaveBeenCalled();
  });

  it('allows unblocked agents and skips ephemeral ids', async () => {
    const isBlocked = jest.fn().mockResolvedValue(false);
    const guard = createBlockedAgentGuard({ isBlocked });
    const { res } = mockRes();
    const next = jest.fn();

    await guard(req({ body: { endpoint: 'agents', agent_id: 'agent_1' } }) as never, res, next);
    expect(next).toHaveBeenCalledTimes(1);

    next.mockClear();
    await guard(
      req({ body: { endpoint: 'agents', agent_id: 'ephemeral_agent_123' } }) as never,
      res,
      next,
    );
    expect(isBlocked).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('fails open when the block lookup throws', async () => {
    const guard = createBlockedAgentGuard({
      isBlocked: jest.fn().mockRejectedValue(new Error('db down')),
    });
    const { res, state } = mockRes();
    const next = jest.fn();

    await guard(req() as never, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(state.statusCode).toBe(200);
  });
});
