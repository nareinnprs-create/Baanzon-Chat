import {
  createStatefulBridgeFromConfig,
  createStatefulCodeEnvironmentBridge,
} from './environmentBridge';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('coding agent stateful environment bridge', () => {
  it('creates a session, execs with the session id and deletes it on close', async () => {
    const fetchImpl = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      if (body.code === 'true') {
        return jsonResponse({ session_id: 'sess-1', stdout: '', stderr: '', exit_code: 0 });
      }
      return jsonResponse({
        session_id: 'sess-1',
        stdout: 'hello from worker\n',
        stderr: '',
        exit_code: 0,
        duration_ms: 12,
      });
    });
    const bridge = createStatefulCodeEnvironmentBridge({
      baseUrl: 'https://code.example.com/v1/',
      runtimeSessionHint: 'v2:user:abc',
      headers: async () => ({ Authorization: 'Bearer worker-token' }),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const session = await bridge.create();
    expect(session.id).toBe('sess-1');
    const first = fetchImpl.mock.calls[0];
    expect(String(first[0])).toBe('https://code.example.com/v1/exec');
    expect((first[1]?.headers as Record<string, string>).Authorization).toBe('Bearer worker-token');
    expect(JSON.parse(String(first[1]?.body))).toEqual({
      lang: 'bash',
      code: 'true',
      runtime_session_hint: 'v2:user:abc',
    });

    const result = await session.exec('ls -la', { cwd: 'src', timeoutMs: 5000 });
    expect(result).toMatchObject({
      stdout: 'hello from worker\n',
      stderr: '',
      exitCode: 0,
      timedOut: false,
    });
    const second = fetchImpl.mock.calls[1];
    expect(JSON.parse(String(second[1]?.body))).toEqual({
      lang: 'bash',
      code: "cd -- 'src' && ls -la",
      session_id: 'sess-1',
      runtime_session_hint: 'v2:user:abc',
      timeout_ms: 5000,
    });

    await session.close();
    const third = fetchImpl.mock.calls[2];
    expect(String(third[0])).toBe('https://code.example.com/v1/sessions/sess-1');
    expect(third[1]?.method).toBe('DELETE');
    await session.close();
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('caps output and surfaces upstream errors', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse({ session_id: 's1', stdout: '', stderr: '' }))
      .mockResolvedValueOnce(
        jsonResponse({ session_id: 's1', stdout: 'a'.repeat(100), stderr: 'b'.repeat(100) }),
      )
      .mockResolvedValueOnce(jsonResponse({ error: 'worker unavailable' }, 503));
    const bridge = createStatefulCodeEnvironmentBridge({
      baseUrl: 'https://code.example.com',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const session = await bridge.create();
    const capped = await session.exec('echo hi', { maxOutputBytes: 60 });
    expect(capped.truncated).toBe(true);
    expect(Buffer.byteLength(capped.stdout) + Buffer.byteLength(capped.stderr)).toBeLessThanOrEqual(
      60,
    );
    await expect(session.exec('echo again')).rejects.toMatchObject({
      code: 'failed',
      message: 'worker unavailable',
    });
  });

  it('requires a valid base URL', () => {
    expect(() => createStatefulCodeEnvironmentBridge({ baseUrl: '' })).toThrow(
      expect.objectContaining({ code: 'not_configured' }),
    );
    expect(() => createStatefulCodeEnvironmentBridge({ baseUrl: 'ftp://code.example.com' })).toThrow(
      expect.objectContaining({ code: 'invalid' }),
    );
  });

  it('builds from env config when no app config environment exists', () => {
    const bridge = createStatefulBridgeFromConfig({
      appConfig: null,
      env: { BAANZON_CODE_BASEURL_STATEFUL: 'https://stateful.example.com' },
      userId: 'user-1',
    });
    expect(bridge).not.toBeNull();
    expect(
      createStatefulBridgeFromConfig({ appConfig: null, env: {}, userId: 'user-1' }),
    ).toBeNull();
  });

  it('builds from a configured default stateful environment', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse({ session_id: 'sess-app', stdout: '', stderr: '' }),
    );
    const bridge = createStatefulBridgeFromConfig({
      appConfig: {
        endpoints: {
          agents: {
            statefulCodeSessions: {
              environments: [
                {
                  id: 'stateful-default',
                  name: 'Default',
                  type: 'attached',
                  baseURL: 'https://stateful.example.com',
                  owner: 'deployment',
                  default: true,
                },
              ],
            },
          },
        },
      } as never,
      env: {},
      userId: 'user-1',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(bridge).not.toBeNull();
    const session = await bridge?.create();
    expect(session?.id).toBe('sess-app');
  });
});
