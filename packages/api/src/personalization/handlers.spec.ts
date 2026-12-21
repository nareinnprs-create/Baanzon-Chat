import type { Response } from 'express';
import type {
  PersonalizationHandlerDeps,
  PersonalizationRequest,
  PersonalizationStorageProfile,
} from './types';
import { createPersonalizationHandlers } from './handlers';

interface MockRes {
  statusCode: number;
  body: undefined | Record<string, unknown>;
  status: jest.Mock;
  json: jest.Mock;
}

function mockRes(): Response & MockRes {
  const res: MockRes = {
    statusCode: 200,
    body: undefined,
    status: jest.fn((code: number) => {
      res.statusCode = code;
      return res;
    }),
    json: jest.fn((data: Record<string, unknown>) => {
      res.body = data;
      return res;
    }),
  };
  return res as unknown as Response & MockRes;
}

function mockReq(overrides: Record<string, unknown> = {}): PersonalizationRequest {
  return {
    user: { id: 'user-1' },
    params: {},
    body: {},
    query: {},
    ...overrides,
  } as unknown as PersonalizationRequest;
}

const customStyle = {
  id: 'style_1',
  name: 'Editor',
  instructions: 'Edit for clarity.',
  createdAt: '2026-12-20T00:00:00.000Z',
  updatedAt: '2026-12-20T00:00:00.000Z',
};

function setup(initial: PersonalizationStorageProfile = {}) {
  let stored: PersonalizationStorageProfile | null = {
    memories: false,
    statefulCodeEnvironment: 'conversation',
    ...initial,
  };
  const deps: jest.Mocked<PersonalizationHandlerDeps> = {
    getUserPersonalizationProfile: jest.fn(async (_userId: string) => stored),
    updateUserPersonalizationProfile: jest.fn(async (_userId, update) => {
      if (stored === null) {
        return null;
      }
      stored = { ...stored, ...update };
      return stored;
    }),
  };
  const handlers = createPersonalizationHandlers(deps);
  return {
    handlers,
    deps,
    getStored: () => stored,
    setStored: (next: PersonalizationStorageProfile | null) => (stored = next),
  };
}

describe('personalization handlers', () => {
  describe('auth, config, and error boundaries', () => {
    it('returns 401 without an authenticated user on every handler', async () => {
      const { handlers, deps } = setup();
      const req = mockReq({ user: undefined });
      const calls = [
        handlers.getProfile(req, mockRes()),
        handlers.updateProfile(req, mockRes()),
        handlers.resetProfile(req, mockRes()),
        handlers.listStyles(req, mockRes()),
        handlers.createStyle(req, mockRes()),
        handlers.updateStyle(
          mockReq({ user: undefined, params: { styleId: 'style_1' } }),
          mockRes(),
        ),
        handlers.deleteStyle(
          mockReq({ user: undefined, params: { styleId: 'style_1' } }),
          mockRes(),
        ),
        handlers.previewPrompt(req, mockRes()),
      ];
      const responses = await Promise.all(calls);
      expect(responses.every((res) => res.statusCode === 401)).toBe(true);
      expect(deps.getUserPersonalizationProfile).not.toHaveBeenCalled();
    });

    it('returns 404 when personalization is disabled by config', async () => {
      const { handlers, deps } = setup();
      const req = mockReq({ config: { personalization: { enabled: false } } });
      const res = mockRes();
      await handlers.getProfile(req, res);
      expect(res.statusCode).toBe(404);
      expect(res.body?.code).toBe('PERSONALIZATION_DISABLED');
      expect(deps.getUserPersonalizationProfile).not.toHaveBeenCalled();
    });

    it('returns 404 when the user profile cannot be found', async () => {
      const { handlers, setStored } = setup();
      setStored(null);
      const res = mockRes();
      await handlers.getProfile(mockReq(), res);
      expect(res.statusCode).toBe(404);
      expect(res.body?.code).toBe('USER_NOT_FOUND');
    });

    it('returns 500 when storage throws', async () => {
      const { handlers, deps } = setup();
      deps.getUserPersonalizationProfile.mockRejectedValueOnce(new Error('boom'));
      const res = mockRes();
      await handlers.getProfile(mockReq(), res);
      expect(res.statusCode).toBe(500);
    });
  });

  describe('getProfile', () => {
    it('returns normalized defaults and built-in styles for a fresh user', async () => {
      const { handlers, deps } = setup();
      deps.getUserPersonalizationProfile.mockResolvedValueOnce({});
      const res = mockRes();
      await handlers.getProfile(mockReq(), res);
      expect(deps.getUserPersonalizationProfile).toHaveBeenCalledWith('user-1');
      expect(res.statusCode).toBe(200);
      expect(res.body?.profile).toEqual({
        customInstructions: '',
        responseStyle: 'default',
        customStyleId: null,
        applyToNewChats: true,
        savedInfo: [],
        pronunciation: [],
      });
      const styles = res.body?.styles as { builtIn: unknown[]; custom: unknown[] };
      expect(styles.builtIn).toHaveLength(6);
      expect(styles.custom).toEqual([]);
    });

    it('returns stored profile and custom styles', async () => {
      const { handlers } = setup({
        customInstructions: 'Be brief.',
        responseStyle: 'custom',
        customStyleId: 'style_1',
        customStyles: [customStyle],
      });
      const res = mockRes();
      await handlers.getProfile(mockReq(), res);
      expect(res.body?.profile).toMatchObject({
        customInstructions: 'Be brief.',
        responseStyle: 'custom',
        customStyleId: 'style_1',
      });
      expect((res.body?.styles as { custom: unknown[] }).custom).toEqual([customStyle]);
    });
  });

  describe('updateProfile', () => {
    it('writes only the validated patch for the authenticated user', async () => {
      const { handlers, deps } = setup({ memories: false });
      const res = mockRes();
      await handlers.updateProfile(
        mockReq({
          body: {
            customInstructions: '  Answer in English.  ',
            responseStyle: 'concise',
            savedInfo: [{ key: 'Role', value: 'Engineer' }],
          },
        }),
        res,
      );
      expect(deps.updateUserPersonalizationProfile).toHaveBeenCalledWith('user-1', {
        customInstructions: 'Answer in English.',
        responseStyle: 'concise',
        customStyleId: null,
        savedInfo: [{ key: 'Role', value: 'Engineer' }],
      });
      expect(res.statusCode).toBe(200);
      expect(res.body?.profile).toMatchObject({
        customInstructions: 'Answer in English.',
        responseStyle: 'concise',
      });
    });

    it('rejects a body carrying another userId before touching storage', async () => {
      const { handlers, deps } = setup();
      const res = mockRes();
      await handlers.updateProfile(
        mockReq({ body: { userId: 'other', customInstructions: 'x' } }),
        res,
      );
      expect(res.statusCode).toBe(400);
      expect(res.body?.code).toBe('UNKNOWN_FIELD');
      expect(deps.updateUserPersonalizationProfile).not.toHaveBeenCalled();
    });

    it('rejects an unknown custom style id', async () => {
      const { handlers, deps } = setup();
      const res = mockRes();
      await handlers.updateProfile(
        mockReq({ body: { responseStyle: 'custom', customStyleId: 'missing' } }),
        res,
      );
      expect(res.statusCode).toBe(400);
      expect(res.body?.code).toBe('INVALID_CUSTOM_STYLE_ID');
      expect(deps.updateUserPersonalizationProfile).not.toHaveBeenCalled();
    });

    it('uses configured instruction limits', async () => {
      const { handlers } = setup();
      const res = mockRes();
      await handlers.updateProfile(
        mockReq({
          body: { customInstructions: 'x'.repeat(101) },
          config: { personalization: { maxCustomInstructionsLength: 100 } },
        }),
        res,
      );
      expect(res.statusCode).toBe(400);
      expect(res.body?.code).toBe('CUSTOM_INSTRUCTIONS_TOO_LONG');
    });

    it('does not write when the body has no profile fields', async () => {
      const { handlers, deps } = setup();
      const res = mockRes();
      await handlers.updateProfile(mockReq({ body: {} }), res);
      expect(res.statusCode).toBe(200);
      expect(deps.updateUserPersonalizationProfile).not.toHaveBeenCalled();
    });
  });

  describe('resetProfile', () => {
    it('resets profile fields while keeping custom styles and existing settings', async () => {
      const { handlers, deps, getStored } = setup({
        customInstructions: 'Be brief.',
        responseStyle: 'custom',
        customStyleId: 'style_1',
        applyToNewChats: false,
        savedInfo: [{ key: 'Role', value: 'Engineer' }],
        pronunciation: [{ term: 'SQL', pronunciation: 'sequel' }],
        customStyles: [customStyle],
      });
      const res = mockRes();
      await handlers.resetProfile(mockReq(), res);
      expect(deps.updateUserPersonalizationProfile).toHaveBeenCalledWith('user-1', {
        customInstructions: '',
        responseStyle: 'default',
        customStyleId: null,
        applyToNewChats: true,
        savedInfo: [],
        pronunciation: [],
      });
      expect(res.statusCode).toBe(200);
      expect(res.body?.profile).toEqual({
        customInstructions: '',
        responseStyle: 'default',
        customStyleId: null,
        applyToNewChats: true,
        savedInfo: [],
        pronunciation: [],
      });
      expect(getStored()?.memories).toBe(false);
      expect(getStored()?.customStyles).toEqual([customStyle]);
    });
  });

  describe('style CRUD', () => {
    it('lists built-in and custom styles', async () => {
      const { handlers } = setup({ customStyles: [customStyle] });
      const res = mockRes();
      await handlers.listStyles(mockReq(), res);
      expect(res.statusCode).toBe(200);
      expect(res.body?.styles).toMatchObject({ custom: [customStyle] });
      expect((res.body?.styles as { builtIn: unknown[] }).builtIn).toHaveLength(6);
    });

    it('creates a custom style and returns the saved record', async () => {
      const { handlers, deps, getStored } = setup();
      const res = mockRes();
      await handlers.createStyle(
        mockReq({
          body: {
            name: ' Editor ',
            description: ' Tightens prose ',
            instructions: ' Edit for clarity. ',
          },
        }),
        res,
      );
      expect(res.statusCode).toBe(201);
      const style = res.body?.style as Record<string, unknown>;
      expect(style).toMatchObject({
        name: 'Editor',
        description: 'Tightens prose',
        instructions: 'Edit for clarity.',
      });
      expect(typeof style.id).toBe('string');
      expect(style.id).toMatch(/^style_/);
      expect(deps.updateUserPersonalizationProfile).toHaveBeenCalledWith('user-1', {
        customStyles: [style],
      });
      expect(getStored()?.customStyles).toHaveLength(1);
    });

    it('rejects duplicate names, invalid bodies, and the custom style cap', async () => {
      const { handlers, deps } = setup({ customStyles: [customStyle] });
      const duplicate = mockRes();
      await handlers.createStyle(
        mockReq({ body: { name: 'editor', instructions: 'Other instructions.' } }),
        duplicate,
      );
      expect(duplicate.statusCode).toBe(409);
      expect(duplicate.body?.code).toBe('STYLE_NAME_EXISTS');

      const invalid = mockRes();
      await handlers.createStyle(mockReq({ body: { name: 'New' } }), invalid);
      expect(invalid.statusCode).toBe(400);
      expect(invalid.body?.code).toBe('INVALID_STYLE_INSTRUCTIONS');

      const capped = mockRes();
      await handlers.createStyle(
        mockReq({
          body: { name: 'Second', instructions: 'Do it.' },
          config: { personalization: { maxCustomStyles: 1 } },
        }),
        capped,
      );
      expect(capped.statusCode).toBe(400);
      expect(capped.body?.code).toBe('MAX_CUSTOM_STYLES');
      expect(deps.updateUserPersonalizationProfile).not.toHaveBeenCalled();
    });

    it('updates a custom style and trims or clears its description', async () => {
      const { handlers, deps } = setup({ customStyles: [customStyle] });
      const res = mockRes();
      await handlers.updateStyle(
        mockReq({ params: { styleId: 'style_1' }, body: { name: 'Copy editor', description: '' } }),
        res,
      );
      expect(res.statusCode).toBe(200);
      const style = res.body?.style as Record<string, unknown>;
      expect(style.name).toBe('Copy editor');
      expect(style.description).toBeUndefined();
      expect(style.instructions).toBe('Edit for clarity.');
      expect(deps.updateUserPersonalizationProfile).toHaveBeenCalledWith('user-1', {
        customStyles: [style],
      });
    });

    it('rejects editing or deleting built-in styles and unknown ids', async () => {
      const { handlers, deps } = setup({ customStyles: [customStyle] });
      for (const handler of [handlers.updateStyle, handlers.deleteStyle]) {
        const builtIn = mockRes();
        await handler(mockReq({ params: { styleId: 'concise' }, body: { name: 'X' } }), builtIn);
        expect(builtIn.statusCode).toBe(400);
        expect(builtIn.body?.code).toBe('BUILT_IN_STYLE_READONLY');

        const invalid = mockRes();
        await handler(mockReq({ params: { styleId: 'bad id!' } }), invalid);
        expect(invalid.statusCode).toBe(400);
        expect(invalid.body?.code).toBe('INVALID_STYLE_ID');

        const missing = mockRes();
        await handler(mockReq({ params: { styleId: 'style_missing' } }), missing);
        expect(missing.statusCode).toBe(404);
        expect(missing.body?.code).toBe('STYLE_NOT_FOUND');
      }
      expect(deps.updateUserPersonalizationProfile).not.toHaveBeenCalled();
    });

    it('rejects renaming a style to an existing name', async () => {
      const second = { ...customStyle, id: 'style_2', name: 'Reviewer' };
      const { handlers, deps } = setup({ customStyles: [customStyle, second] });
      const res = mockRes();
      await handlers.updateStyle(
        mockReq({ params: { styleId: 'style_2' }, body: { name: 'EDITOR' } }),
        res,
      );
      expect(res.statusCode).toBe(409);
      expect(res.body?.code).toBe('STYLE_NAME_EXISTS');
      expect(deps.updateUserPersonalizationProfile).not.toHaveBeenCalled();
    });

    it('deletes a custom style and resets the active style when it was selected', async () => {
      const { handlers, deps } = setup({
        responseStyle: 'custom',
        customStyleId: 'style_1',
        customStyles: [customStyle],
      });
      const res = mockRes();
      await handlers.deleteStyle(mockReq({ params: { styleId: 'style_1' } }), res);
      expect(res.statusCode).toBe(200);
      expect(deps.updateUserPersonalizationProfile).toHaveBeenCalledWith('user-1', {
        customStyles: [],
        responseStyle: 'default',
        customStyleId: null,
      });
      expect(res.body?.profile).toMatchObject({
        responseStyle: 'default',
        customStyleId: null,
      });
      expect(res.body?.styles).toMatchObject({ custom: [] });
    });

    it('keeps the active style when deleting a different custom style', async () => {
      const second = { ...customStyle, id: 'style_2', name: 'Reviewer' };
      const { handlers, deps } = setup({
        responseStyle: 'custom',
        customStyleId: 'style_1',
        customStyles: [customStyle, second],
      });
      const res = mockRes();
      await handlers.deleteStyle(mockReq({ params: { styleId: 'style_2' } }), res);
      expect(res.statusCode).toBe(200);
      expect(deps.updateUserPersonalizationProfile).toHaveBeenCalledWith('user-1', {
        customStyles: [customStyle],
      });
    });
  });

  describe('previewPrompt', () => {
    it('previews a draft profile with an unsaved custom style', async () => {
      const { handlers, deps } = setup({ customInstructions: 'Stored instruction' });
      const res = mockRes();
      await handlers.previewPrompt(
        mockReq({
          body: {
            customInstructions: 'Draft instruction',
            responseStyle: 'custom',
            customStyleId: 'draft_style',
            customStyles: [
              {
                id: 'draft_style',
                name: 'Draft',
                instructions: 'Speak like a pirate.',
              },
            ],
            savedInfo: [{ key: 'Role', value: 'Engineer' }],
          },
        }),
        res,
      );
      expect(res.statusCode).toBe(200);
      const prompt = res.body?.prompt as string;
      expect(prompt).toContain('Draft instruction');
      expect(prompt).toContain('Speak like a pirate.');
      expect(prompt).toContain('- Role: Engineer');
      expect(prompt).not.toContain('Stored instruction');
      expect(deps.updateUserPersonalizationProfile).not.toHaveBeenCalled();
    });

    it('returns an empty prompt when applyToNewChats is off', async () => {
      const { handlers } = setup({ customInstructions: 'Stored instruction' });
      const res = mockRes();
      await handlers.previewPrompt(mockReq({ body: { applyToNewChats: false } }), res);
      expect(res.statusCode).toBe(200);
      expect(res.body?.prompt).toBe('');
    });

    it('rejects invalid preview bodies', async () => {
      const { handlers } = setup();
      const res = mockRes();
      await handlers.previewPrompt(
        mockReq({ body: { responseStyle: 'custom', customStyleId: 'missing' } }),
        res,
      );
      expect(res.statusCode).toBe(400);
      expect(res.body?.code).toBe('INVALID_CUSTOM_STYLE_ID');
    });
  });
});
