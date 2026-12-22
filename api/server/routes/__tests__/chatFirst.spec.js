process.env.CHAT_FIRST_EXECUTE_RATE_LIMIT = '2';

const mockInvoke = jest.fn();
const mockCreateChatFirstTools = jest.fn(async ({ toolNames }) => {
  if (toolNames[0] === 'missing_tool') {
    return [];
  }
  return [{ name: toolNames[0], invoke: mockInvoke }];
});

jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => {
  req.user = { id: 'user-1' };
  next();
});

jest.mock('~/server/services/Tools/chatFirstTools', () => ({
  createChatFirstTools: (...args) => mockCreateChatFirstTools(...args),
}));

const mockCreateIndiaRecord = jest.fn(async (userId, kind, data) => ({
  id: 'audit-1',
  user: userId,
  kind,
  data,
}));

jest.mock('~/models', () => ({
  createIndiaRecord: (...args) => mockCreateIndiaRecord(...args),
}));

const express = require('express');
const request = require('supertest');
const router = require('../chatFirst');

function app() {
  const instance = express();
  instance.use(express.json());
  instance.use('/', router);
  return instance;
}

describe('chat-first execute route', () => {
  beforeEach(() => {
    router.resetRateLimiter();
    mockInvoke.mockReset();
    mockCreateChatFirstTools.mockClear();
    mockCreateIndiaRecord.mockClear();
  });

  it('validates the allowlist and request shape', async () => {
    const invalid = await request(app()).post('/execute').send({ toolId: 'delete_everything' });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatchObject({ ok: false, code: 'INVALID_TOOL' });

    const missing = await request(app()).post('/execute').send({ prompt: 'hello' });
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe('TOOL_REQUIRED');
  });

  it('executes a slash command deterministically and audits it', async () => {
    mockInvoke.mockResolvedValueOnce(
      JSON.stringify({
        ok: true,
        toolId: 'study',
        toolName: 'study_create_set',
        title: 'Photosynthesis basics',
        summary: 'Created a study set with 4 steps.',
        data: { setId: 'set-1', steps: 4 },
        url: '/study',
      }),
    );
    const res = await request(app())
      .post('/execute')
      .send({ command: 'study', prompt: 'Photosynthesis', conversationId: 'convo-1' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      toolId: 'study',
      toolName: 'study_create_set',
      title: 'Photosynthesis basics',
      summary: 'Created a study set with 4 steps.',
      data: { setId: 'set-1', steps: 4 },
      url: '/study',
    });
    expect(mockCreateChatFirstTools).toHaveBeenCalledWith(
      expect.objectContaining({ toolNames: ['study_create_set'], userId: 'user-1' }),
    );
    expect(mockInvoke).toHaveBeenCalledWith({ topic: 'Photosynthesis' });
    expect(mockCreateIndiaRecord).toHaveBeenCalledWith(
      'user-1',
      'chat_first_audit_log',
      expect.objectContaining({
        source: 'execute',
        toolId: 'study',
        toolName: 'study_create_set',
        ok: true,
      }),
    );
  });

  it('returns approval metadata for risky browser actions', async () => {
    mockInvoke.mockResolvedValueOnce(
      JSON.stringify({
        runId: 'run-1',
        status: 'pending_approval',
        goal: 'Open example',
        steps: [],
        message: 'Browser plan created and awaiting approval.',
      }),
    );
    const res = await request(app())
      .post('/execute')
      .send({ command: 'browse', prompt: 'open https://example.com' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      toolId: 'browser-agent',
      toolName: 'browser_navigate',
      approval: { category: 'browser', requiresApproval: true },
      data: { runId: 'run-1', status: 'pending_approval' },
    });
  });

  it('returns a clear 503 when a tool is not configured', async () => {
    mockInvoke.mockResolvedValueOnce(
      JSON.stringify({
        ok: false,
        toolId: 'image-editor',
        toolName: 'image_edit',
        error: 'Image editing is not configured on this deployment.',
        code: 'NOT_CONFIGURED',
      }),
    );
    const res = await request(app())
      .post('/execute')
      .send({ command: 'image', prompt: 'remove background' });
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({
      ok: false,
      code: 'NOT_CONFIGURED',
      error: expect.stringMatching(/not configured/i),
    });
  });

  it('rate limits per user with Retry-After', async () => {
    mockInvoke.mockResolvedValue(JSON.stringify({ ok: true, toolId: 'tasks', summary: 'ok' }));
    await request(app()).post('/execute').send({ command: 'task', prompt: '' });
    await request(app()).post('/execute').send({ command: 'task', prompt: '' });
    const limited = await request(app()).post('/execute').send({ command: 'task', prompt: '' });
    expect(limited.status).toBe(429);
    expect(limited.body).toMatchObject({ ok: false, code: 'RATE_LIMITED' });
    expect(limited.headers['retry-after']).toBeDefined();
  });
});
