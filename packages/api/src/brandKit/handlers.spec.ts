import { DEFAULT_BRAND_KIT } from 'librechat-data-provider';
import type { Response } from 'express';
import type { ServerRequest } from '~/types';
import { createBrandKitHandlers } from './handlers';

function mockReq(overrides = {}) {
  return {
    user: { id: 'u1' },
    params: {},
    body: {},
    query: {},
    ...overrides,
  } as Partial<ServerRequest> as ServerRequest;
}

interface MockRes {
  statusCode: number;
  body: undefined | Record<string, unknown>;
  status: jest.Mock;
  json: jest.Mock;
}

function mockRes() {
  const res: MockRes = {
    statusCode: 200,
    body: undefined,
    status: jest.fn((code: number) => {
      res.statusCode = code;
      return res;
    }),
    json: jest.fn((data: MockRes['body']) => {
      res.body = data;
      return res;
    }),
  };
  return res as Partial<Response> as Response & MockRes;
}

function createHandlers(overrides = {}) {
  const deps = {
    getBrandKit: jest.fn().mockResolvedValue(null),
    setBrandKit: jest.fn().mockImplementation(({ kit }) => Promise.resolve(kit)),
    resetBrandKit: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  return { handlers: createBrandKitHandlers(deps), deps };
}

describe('createBrandKitHandlers', () => {
  describe('getBrandKit', () => {
    it('returns the shipped kit when the account has no override', async () => {
      const { handlers } = createHandlers();
      const res = mockRes();

      await handlers.getBrandKit(mockReq(), res);

      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ ...DEFAULT_BRAND_KIT, isDefault: true });
    });

    it('returns the stored kit and marks it as an override', async () => {
      const stored = {
        logoUrl: null,
        font: 'Georgia',
        colors: { primary: '#111111', accent: '#222222', surface: '#333333' },
      };
      const { handlers } = createHandlers({ getBrandKit: jest.fn().mockResolvedValue(stored) });
      const res = mockRes();

      await handlers.getBrandKit(mockReq(), res);

      expect(res.body).toEqual({ ...stored, isDefault: false });
    });

    it('returns 401 without an authenticated user', async () => {
      const { handlers, deps } = createHandlers();
      const res = mockRes();

      await handlers.getBrandKit(mockReq({ user: undefined }), res);

      expect(res.statusCode).toBe(401);
      expect(deps.getBrandKit).not.toHaveBeenCalled();
    });
  });

  describe('updateBrandKit', () => {
    it('validates, fills defaults and persists a complete kit', async () => {
      const { handlers, deps } = createHandlers();
      const res = mockRes();

      await handlers.updateBrandKit(mockReq({ body: { colors: { accent: '#00c060' } } }), res);

      expect(deps.setBrandKit).toHaveBeenCalledWith({
        userId: 'u1',
        kit: {
          ...DEFAULT_BRAND_KIT,
          colors: { ...DEFAULT_BRAND_KIT.colors, accent: '#00C060' },
        },
      });
      expect(res.statusCode).toBe(200);
      expect(res.body?.isDefault).toBe(false);
    });

    it('rejects an invalid kit without writing', async () => {
      const { handlers, deps } = createHandlers();
      const res = mockRes();

      await handlers.updateBrandKit(mockReq({ body: { logoUrl: 'javascript:alert(1)' } }), res);

      expect(res.statusCode).toBe(400);
      expect(res.body?.code).toBe('INVALID_BRAND_KIT');
      expect(deps.setBrandKit).not.toHaveBeenCalled();
    });
  });

  describe('resetBrandKit', () => {
    it('deletes the override and returns the shipped kit', async () => {
      const { handlers, deps } = createHandlers();
      const res = mockRes();

      await handlers.resetBrandKit(mockReq(), res);

      expect(deps.resetBrandKit).toHaveBeenCalledWith('u1');
      expect(res.body).toEqual({ ...DEFAULT_BRAND_KIT, isDefault: true });
    });
  });
});
