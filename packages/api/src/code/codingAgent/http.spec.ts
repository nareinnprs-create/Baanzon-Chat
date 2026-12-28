import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCodingAgentService } from './service';
import { codingAgentErrorStatus, createCodingAgentHttpHandlers } from './http';

function createResponse() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
  };
  return res;
}

describe('coding agent HTTP handlers', () => {
  let root: string;
  let service: ReturnType<typeof createCodingAgentService>;
  let handlers: ReturnType<typeof createCodingAgentHttpHandlers>;

  beforeEach(async () => {
    root = await fs.mkdtemp(join(tmpdir(), 'coding-agent-http-'));
    service = createCodingAgentService({ workspaceDir: root });
    handlers = createCodingAgentHttpHandlers({ service });
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('maps error codes to HTTP statuses', () => {
    expect(codingAgentErrorStatus('approval_required')).toBe(403);
    expect(codingAgentErrorStatus('blocked')).toBe(403);
    expect(codingAgentErrorStatus('invalid')).toBe(400);
    expect(codingAgentErrorStatus('not_found')).toBe(404);
    expect(codingAgentErrorStatus('not_configured')).toBe(503);
    expect(codingAgentErrorStatus('timeout')).toBe(504);
    expect(codingAgentErrorStatus('unknown')).toBe(500);
  });

  it('requires an authenticated user for every handler', async () => {
    for (const handler of [
      handlers.getStatus,
      handlers.listTools,
      handlers.executeTool,
      handlers.runTask,
    ]) {
      const res = createResponse();
      await handler({ body: { steps: [{ tool: 'coding_list_files' }] } }, res);
      expect(res.statusCode).toBe(401);
      expect(res.body).toMatchObject({ code: 'unauthorized' });
    }
  });

  it('returns status and tool metadata', async () => {
    const statusRes = createResponse();
    await handlers.getStatus({ user: { id: 'user-1' } }, statusRes);
    expect(statusRes.statusCode).toBe(200);
    expect(statusRes.body).toMatchObject({ enabled: true, workspaceConfigured: true });

    const toolsRes = createResponse();
    await handlers.listTools({ user: { id: 'user-1' } }, toolsRes);
    expect(toolsRes.statusCode).toBe(200);
    expect((toolsRes.body as { tools: unknown[] }).tools.length).toBeGreaterThan(0);
  });

  it('validates tool requests and enforces the approval gate', async () => {
    const invalidRes = createResponse();
    await handlers.executeTool({ user: { id: 'user-1' }, body: {} }, invalidRes);
    expect(invalidRes.statusCode).toBe(400);

    const badInputRes = createResponse();
    await handlers.executeTool(
      { user: { id: 'user-1' }, body: { tool: 'coding_read_file', input: 'nope' } },
      badInputRes,
    );
    expect(badInputRes.statusCode).toBe(400);

    const deniedRes = createResponse();
    await handlers.executeTool(
      {
        user: { id: 'user-1' },
        body: { tool: 'coding_write_file', input: { path: 'x.txt', content: 'x' } },
      },
      deniedRes,
    );
    expect(deniedRes.statusCode).toBe(403);
    expect(deniedRes.body).toMatchObject({ ok: false, code: 'approval_required' });

    const okRes = createResponse();
    await handlers.executeTool(
      {
        user: { id: 'user-1' },
        body: {
          tool: 'coding_write_file',
          input: { path: 'x.txt', content: 'x' },
          approved: true,
        },
      },
      okRes,
    );
    expect(okRes.statusCode).toBe(200);
    expect(okRes.body).toMatchObject({ ok: true, path: 'x.txt' });

    const unknownRes = createResponse();
    await handlers.executeTool(
      { user: { id: 'user-1' }, body: { tool: 'coding_missing', input: {} } },
      unknownRes,
    );
    expect(unknownRes.statusCode).toBe(404);
  });

  it('runs multi-step tasks and returns trace/results', async () => {
    const invalidRes = createResponse();
    await handlers.runTask({ user: { id: 'user-1' }, body: { steps: [] } }, invalidRes);
    expect(invalidRes.statusCode).toBe(400);

    const badStepRes = createResponse();
    await handlers.runTask({ user: { id: 'user-1' }, body: { steps: [{}] } }, badStepRes);
    expect(badStepRes.statusCode).toBe(400);

    const res = createResponse();
    await handlers.runTask(
      {
        user: { id: 'user-1' },
        body: {
          approved: true,
          steps: [
            { tool: 'coding_write_file', input: { path: 'a.txt', content: 'abc' } },
            { tool: 'coding_read_file', input: { path: 'a.txt' } },
          ],
        },
      },
      res,
    );
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      environment: { mode: 'local', fallback: false },
    });
    const body = res.body as {
      steps: Array<{ ok: boolean; result: { content?: string } }>;
      trace: unknown[];
    };
    expect(body.steps[1].result.content).toBe('abc');
    expect(body.trace).toHaveLength(2);
  });

  it('returns 503 when the workspace is not configured', async () => {
    const unconfigured = createCodingAgentHttpHandlers({
      service: createCodingAgentService({ workspaceDir: null }),
    });
    const res = createResponse();
    await unconfigured.executeTool(
      { user: { id: 'user-1' }, body: { tool: 'coding_list_files', input: {} } },
      res,
    );
    expect(res.statusCode).toBe(503);
    expect(res.body).toMatchObject({ code: 'not_configured' });
  });
});
