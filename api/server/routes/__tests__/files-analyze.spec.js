const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const request = require('supertest');

const mockGetFiles = jest.fn();
const mockGetAgents = jest.fn();
const mockUpdateFile = jest.fn();

jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
  SystemCapabilities: { MANAGE_AGENTS: 'manage_agents' },
}));

jest.mock('~/models', () => ({
  getFiles: (...args) => mockGetFiles(...args),
  getAgents: (...args) => mockGetAgents(...args),
  getAgent: jest.fn(),
  getAssistant: jest.fn(),
  updateFile: (...args) => mockUpdateFile(...args),
  findFileById: jest.fn(),
  batchUpdateFiles: jest.fn(),
  extendFilesTTL: jest.fn(),
  getChatProject: jest.fn(),
}));

jest.mock('~/server/services/Files/process', () => ({
  filterFile: jest.fn(),
  processFileUpload: jest.fn(),
  processDeleteRequest: jest.fn(),
  processAgentFileUpload: jest.fn(),
}));

jest.mock('~/server/services/Files/routing', () => ({
  resolveEffectiveToolResource: jest.fn(),
  resolveUploadEndpoint: jest.fn(),
  resolveUploadAgent: jest.fn(),
}));

jest.mock('~/server/services/Files/strategies', () => ({
  getStrategyFunctions: jest.fn(() => ({})),
}));

jest.mock('~/server/controllers/assistants/helpers', () => ({
  getOpenAIClient: jest.fn(),
}));

jest.mock('~/server/middleware/roles/capabilities', () => ({
  hasCapability: jest.fn(() => false),
}));

jest.mock('~/server/services/PermissionService', () => ({
  checkPermission: jest.fn(),
  getEffectivePermissions: jest.fn(),
}));

jest.mock('~/server/utils/files', () => ({
  cleanFileName: (value) => value,
  getContentDisposition: () => 'attachment',
}));

jest.mock('~/server/utils/magicBytes', () => ({
  validateMagicBytes: jest.fn(),
  assertSafeUpload: jest.fn().mockResolvedValue({ safe: true, scanner: 'skipped' }),
}));

jest.mock('~/cache', () => ({
  getLogStores: jest.fn(),
}));

const router = require('../files/files');

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('fake-png-body'),
]);
const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVEfmt ')]);

const jsonResponse = (payload) => ({
  ok: true,
  status: 200,
  json: () => Promise.resolve(payload),
});

describe('POST /api/files/:file_id/analyze', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;
  let tmpDir;
  let app;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baanzon-media-'));
    app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { id: 'owner-1', role: 'USER', subscriptionTier: 'pro' };
      next();
    });
    app.use('/files', router);
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    for (const key of [
      'OPRAIZ_BASEURL',
      'OPRAIZ_API_KEY',
      'CF_ACCOUNT_ID',
      'CF_API_TOKEN',
      'MEDIA_VISION_MODELS',
      'MEDIA_AUDIO_MODELS',
      'MEDIA_AUDIO_MODEL',
      'MEDIA_SUMMARY_MODELS',
    ]) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
    global.fetch = originalFetch;
  });

  beforeEach(() => {
    mockGetFiles.mockReset();
    mockGetAgents.mockReset().mockResolvedValue([]);
    mockUpdateFile.mockReset();
    delete process.env.OPRAIZ_BASEURL;
    delete process.env.OPRAIZ_API_KEY;
    delete process.env.CF_ACCOUNT_ID;
    delete process.env.CF_API_TOKEN;
    delete process.env.MEDIA_VISION_MODELS;
    delete process.env.MEDIA_AUDIO_MODELS;
    delete process.env.MEDIA_AUDIO_MODEL;
    delete process.env.MEDIA_SUMMARY_MODELS;
    global.fetch = jest.fn();
  });

  it('returns explicit 503 NOT_CONFIGURED when the gateway is not configured', async () => {
    const filePath = path.join(tmpDir, 'shot.png');
    fs.writeFileSync(filePath, PNG);
    mockGetFiles.mockResolvedValue([
      {
        file_id: 'file-1',
        user: 'owner-1',
        filename: 'shot.png',
        type: 'image/png',
        source: 'local',
        path: filePath,
      },
    ]);

    const res = await request(app).post('/files/file-1/analyze').send({});

    expect(res.status).toBe(503);
    expect(res.body.error).toBe('NOT_CONFIGURED');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('analyzes an uploaded image through the vision chain', async () => {
    process.env.OPRAIZ_BASEURL = 'https://gateway.test/v1';
    process.env.OPRAIZ_API_KEY = 'key';
    const filePath = path.join(tmpDir, 'screen.png');
    fs.writeFileSync(filePath, PNG);
    mockGetFiles.mockResolvedValue([
      {
        file_id: 'file-2',
        user: 'owner-1',
        filename: 'screen.png',
        type: 'image/png',
        source: 'local',
        path: filePath,
      },
    ]);
    global.fetch.mockResolvedValue(
      jsonResponse({
        choices: [
          {
            message: {
              content: '{"summary":"A chart","transcript":"Revenue 42","segments":[]}',
            },
          },
        ],
      }),
    );

    const res = await request(app).post('/files/file-2/analyze').send({});

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      kind: 'image',
      mimeType: 'image/png',
      summary: 'A chart',
      transcript: 'Revenue 42',
      segments: [],
    });
    expect(global.fetch).toHaveBeenCalledWith(
      'https://gateway.test/v1/chat/completions',
      expect.objectContaining({ method: 'POST' }),
    );
    const sent = JSON.parse(String(global.fetch.mock.calls[0][1].body));
    expect(sent.model).toBe('@cf/meta/llama-4-scout-17b-16e-instruct');
  });

  it('analyzes an uploaded audio file with configured audio models', async () => {
    process.env.OPRAIZ_BASEURL = 'https://gateway.test/v1';
    process.env.OPRAIZ_API_KEY = 'key';
    process.env.MEDIA_AUDIO_MODELS = 'whisper-test';
    const filePath = path.join(tmpDir, 'call.wav');
    fs.writeFileSync(filePath, WAV);
    mockGetFiles.mockResolvedValue([
      {
        file_id: 'file-3',
        user: 'owner-1',
        filename: 'call.wav',
        type: 'audio/wav',
        source: 'local',
        path: filePath,
      },
    ]);
    global.fetch.mockResolvedValue(
      jsonResponse({
        text: 'Please send the invoice.',
        segments: [{ start: 0, end: 1.2, text: 'Please send the invoice.' }],
      }),
    );

    const res = await request(app).post('/files/file-3/analyze').send({});

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      kind: 'audio',
      mimeType: 'audio/wav',
      transcript: 'Please send the invoice.',
      summary: 'Please send the invoice.',
      segments: [{ text: 'Please send the invoice.', startMs: 0, endMs: 1200 }],
    });
    expect(global.fetch).toHaveBeenCalledWith(
      'https://gateway.test/v1/audio/transcriptions',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('persists the analysis on the file and serves it from cache until forced', async () => {
    process.env.OPRAIZ_BASEURL = 'https://gateway.test/v1';
    process.env.OPRAIZ_API_KEY = 'key';
    const filePath = path.join(tmpDir, 'cached.png');
    fs.writeFileSync(filePath, PNG);
    const baseFile = {
      file_id: 'file-5',
      user: 'owner-1',
      filename: 'cached.png',
      type: 'image/png',
      source: 'local',
      path: filePath,
      metadata: {},
    };
    mockGetFiles.mockResolvedValue([baseFile]);
    global.fetch.mockResolvedValue(
      jsonResponse({
        choices: [
          {
            message: {
              content: '{"summary":"Cached chart","transcript":"","segments":[]}',
            },
          },
        ],
      }),
    );

    const first = await request(app).post('/files/file-5/analyze').send({});
    expect(first.status).toBe(200);
    expect(first.body.summary).toBe('Cached chart');
    expect(first.headers['x-media-analysis-cached']).toBe('false');
    expect(mockUpdateFile).toHaveBeenCalledWith(
      expect.objectContaining({
        file_id: 'file-5',
        metadata: expect.objectContaining({
          mediaAnalysis: expect.objectContaining({
            kind: 'image',
            mimeType: 'image/png',
            summary: 'Cached chart',
          }),
        }),
      }),
    );
    const savedMetadata = mockUpdateFile.mock.calls[0][0].metadata;
    expect(savedMetadata.mediaAnalysis.analyzedAt).toBeInstanceOf(Date);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    mockGetFiles.mockResolvedValue([{ ...baseFile, metadata: savedMetadata }]);
    const cached = await request(app).post('/files/file-5/analyze').send({});
    expect(cached.status).toBe(200);
    expect(cached.body).toEqual(first.body);
    expect(cached.headers['x-media-analysis-cached']).toBe('true');
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(mockUpdateFile).toHaveBeenCalledTimes(1);

    const forced = await request(app).post('/files/file-5/analyze').send({ force: true });
    expect(forced.status).toBe(200);
    expect(forced.headers['x-media-analysis-cached']).toBe('false');
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(mockUpdateFile).toHaveBeenCalledTimes(2);
  });

  it('serves cached analysis even when the gateway is not configured', async () => {
    mockGetFiles.mockResolvedValue([
      {
        file_id: 'file-6',
        user: 'owner-1',
        filename: 'cached.png',
        type: 'image/png',
        source: 'local',
        path: path.join(tmpDir, 'missing.png'),
        metadata: {
          mediaAnalysis: {
            kind: 'image',
            mimeType: 'image/png',
            summary: 'Stored summary',
            transcript: '',
            segments: [],
          },
        },
      },
    ]);

    const res = await request(app).post('/files/file-6/analyze').send({});

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      kind: 'image',
      mimeType: 'image/png',
      summary: 'Stored summary',
      transcript: '',
      segments: [],
    });
    expect(res.headers['x-media-analysis-cached']).toBe('true');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('returns 403 for a file the caller cannot access', async () => {
    process.env.OPRAIZ_BASEURL = 'https://gateway.test/v1';
    process.env.OPRAIZ_API_KEY = 'key';
    mockGetFiles.mockResolvedValue([
      {
        file_id: 'file-4',
        user: 'someone-else',
        filename: 'private.png',
        type: 'image/png',
        source: 'local',
        path: path.join(tmpDir, 'missing.png'),
      },
    ]);

    const res = await request(app).post('/files/file-4/analyze').send({});

    expect(res.status).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
