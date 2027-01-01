import express from 'express';
import request from 'supertest';
import type { SkillsHandlersDeps } from './handlers';
import { createSkillsHandlers } from './handlers';

function buildApp(overrides: Partial<SkillsHandlersDeps> = {}) {
  const handlers = createSkillsHandlers({
    createSkill: jest.fn(),
    getSkillById: jest.fn(),
    listSkillsByAccess: jest.fn(),
    updateSkill: jest.fn(),
    deleteSkill: jest.fn(),
    listSkillFiles: jest.fn(),
    deleteSkillFile: jest.fn(),
    getSkillFileByPath: jest.fn(async () => ({
      relativePath: 'notes/cached.md',
      filename: 'cached.md',
      mimeType: 'text/markdown',
      bytes: 11,
      source: 'local',
      isBinary: false,
      content: 'cached body',
    })),
    updateSkillFileContent: jest.fn(),
    getStrategyFunctions: jest.fn(() => ({})),
    findAccessibleResources: jest.fn(),
    findPubliclyAccessibleResources: jest.fn(),
    hasPublicPermission: jest.fn(),
    grantPermission: jest.fn(),
    isValidObjectIdString: jest.fn(() => true),
    ...overrides,
  } as unknown as SkillsHandlersDeps);
  const app = express();
  app.get('/skills/:id/files/*relativePath', async (req, res) => {
    await handlers.downloadFile(req as never, res as never);
  });
  return app;
}

describe('skill file download fallback', () => {
  it('serves cached content when storage has no getDownloadStream', async () => {
    const app = buildApp();
    const res = await request(app).get('/skills/skill-1/files/notes/cached.md');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      content: 'cached body',
      isBinary: false,
      relativePath: 'notes/cached.md',
    });
  });

  it('serves cached content in raw mode without a stream', async () => {
    const app = buildApp();
    const res = await request(app).get('/skills/skill-1/files/notes/cached.md?raw=true');
    expect(res.status).toBe(200);
    expect(res.text).toBe('cached body');
    expect(res.headers['content-disposition']).toContain('attachment; filename="cached.md"');
  });

  it('redirects to a signed URL when storage lacks a stream but has getDownloadURL', async () => {
    const app = buildApp({
      getSkillFileByPath: jest.fn(
        async () =>
          ({
            relativePath: 'assets/logo.png',
            filename: 'logo.png',
            mimeType: 'image/png',
            bytes: 100,
            source: 's3',
            isBinary: true,
          }) as never,
      ),
      getStrategyFunctions: jest.fn(() => ({
        getDownloadURL: jest.fn(async () => 'https://signed.example/logo.png'),
      })),
    });
    const res = await request(app).get('/skills/skill-1/files/assets/logo.png?raw=true');
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('https://signed.example/logo.png');
  });
});
