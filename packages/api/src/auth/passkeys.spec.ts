import type { Request, Response } from 'express';
import {
  createPasskeyHandlers,
  getPasskeyStatus,
  PASSKEYS_REQUIRED_DEPENDENCY,
  PASSKEYS_UNAVAILABLE_BODY,
} from './passkeys';

function mockResponse() {
  const state: { statusCode: number; body: Record<string, unknown> | undefined } = {
    statusCode: 200,
    body: undefined,
  };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(body: Record<string, unknown>) {
      state.body = body;
      return res;
    },
  };
  return { res: res as unknown as Response, state };
}

describe('passkey fail-closed seam', () => {
  it('reports unavailable with the exact missing dependency', () => {
    const status = getPasskeyStatus();
    expect(status.available).toBe(false);
    expect(status.enabled).toBe(false);
    expect(status.reason).toBe('webauthn_dependency_missing');
    expect(status.requiredDependency).toBe(PASSKEYS_REQUIRED_DEPENDENCY);
  });

  it('answers 200 with the honest status', () => {
    const handlers = createPasskeyHandlers();
    const { res, state } = mockResponse();
    handlers.getStatus({} as Request, res);
    expect(state.statusCode).toBe(200);
    expect(state.body).toMatchObject({
      available: false,
      requiredDependency: '@simplewebauthn/server',
    });
  });

  it.each(['registerOptions', 'registerVerify', 'loginOptions', 'loginVerify'] as const)(
    '%s fails closed with 501 and never reports success',
    (name) => {
      const handlers = createPasskeyHandlers();
      const { res, state } = mockResponse();
      handlers[name]({ user: { id: 'user-1' } } as unknown as Request, res);
      expect(state.statusCode).toBe(501);
      expect(state.body).toEqual(PASSKEYS_UNAVAILABLE_BODY);
      expect(state.body).not.toHaveProperty('token');
      expect(state.body).not.toHaveProperty('verified', true);
    },
  );
});
