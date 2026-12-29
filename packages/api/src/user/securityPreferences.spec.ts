import type { IUser } from '@librechat/data-schemas';
import type { Response } from 'express';
import { createSecurityPreferencesHandlers } from './securityPreferences';

interface MockResponse extends Partial<Response> {
  statusCode: number;
  body?: Record<string, unknown>;
  status: jest.Mock;
  json: jest.Mock;
}

function createResponse(): MockResponse {
  const response: MockResponse = {
    statusCode: 200,
    status: jest.fn((statusCode: number) => {
      response.statusCode = statusCode;
      return response;
    }),
    json: jest.fn((body: Record<string, unknown>) => {
      response.body = body;
      return response;
    }),
  };
  return response;
}

function request(body: Record<string, unknown> = {}, authenticated = true) {
  return {
    body,
    user: authenticated ? ({ id: 'user-1' } as IUser) : undefined,
  } as unknown as Parameters<
    ReturnType<typeof createSecurityPreferencesHandlers>['getLoginAlerts']
  >[0];
}

describe('createSecurityPreferencesHandlers', () => {
  it('defaults login alerts to enabled when the user has no stored value', async () => {
    const deps = {
      getUserById: jest.fn().mockResolvedValue({ loginAlerts: undefined }),
      setUserLoginAlerts: jest.fn(),
    };
    const handlers = createSecurityPreferencesHandlers(deps);
    const res = createResponse();
    await handlers.getLoginAlerts(request(), res as Response);
    expect(deps.getUserById).toHaveBeenCalledWith('user-1', 'loginAlerts');
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ loginAlerts: true });
  });

  it('returns the stored preference', async () => {
    const handlers = createSecurityPreferencesHandlers({
      getUserById: jest.fn().mockResolvedValue({ loginAlerts: false }),
      setUserLoginAlerts: jest.fn(),
    });
    const res = createResponse();
    await handlers.getLoginAlerts(request(), res as Response);
    expect(res.body).toEqual({ loginAlerts: false });
  });

  it('persists a boolean loginAlerts update', async () => {
    const setUserLoginAlerts = jest.fn().mockResolvedValue({ loginAlerts: false });
    const handlers = createSecurityPreferencesHandlers({
      getUserById: jest.fn(),
      setUserLoginAlerts,
    });
    const res = createResponse();
    await handlers.updateLoginAlerts(request({ loginAlerts: false }), res as Response);
    expect(setUserLoginAlerts).toHaveBeenCalledWith('user-1', false);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ loginAlerts: false });
  });

  it.each([undefined, 'false', 0, null])(
    'rejects non-boolean loginAlerts value %p',
    async (value) => {
      const setUserLoginAlerts = jest.fn();
      const handlers = createSecurityPreferencesHandlers({
        getUserById: jest.fn(),
        setUserLoginAlerts,
      });
      const res = createResponse();
      await handlers.updateLoginAlerts(request({ loginAlerts: value }), res as Response);
      expect(setUserLoginAlerts).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(400);
    },
  );

  it('requires authentication for both handlers', async () => {
    const handlers = createSecurityPreferencesHandlers({
      getUserById: jest.fn(),
      setUserLoginAlerts: jest.fn(),
    });
    const getRes = createResponse();
    await handlers.getLoginAlerts(request({}, false), getRes as Response);
    expect(getRes.statusCode).toBe(401);
    const patchRes = createResponse();
    await handlers.updateLoginAlerts(request({ loginAlerts: true }, false), patchRes as Response);
    expect(patchRes.statusCode).toBe(401);
  });

  it('returns 404 when the user no longer exists', async () => {
    const handlers = createSecurityPreferencesHandlers({
      getUserById: jest.fn().mockResolvedValue(null),
      setUserLoginAlerts: jest.fn().mockResolvedValue(null),
    });
    const getRes = createResponse();
    await handlers.getLoginAlerts(request(), getRes as Response);
    expect(getRes.statusCode).toBe(404);
    const patchRes = createResponse();
    await handlers.updateLoginAlerts(request({ loginAlerts: true }), patchRes as Response);
    expect(patchRes.statusCode).toBe(404);
  });
});
