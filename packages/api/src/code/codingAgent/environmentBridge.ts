import { createHash } from 'node:crypto';
import { EModelEndpoint } from 'librechat-data-provider';
import type { AppConfig } from '@librechat/data-schemas';
import type { CommandResult } from './command';
import { CODING_DEFAULT_COMMAND_TIMEOUT_MS, CODING_DEFAULT_OUTPUT_BYTES } from './command';
import { resolveCodeExecutionContext } from '~/agents/execution';
import { CodingAgentError } from './types';

const BRIDGE_REQUEST_TIMEOUT_MS = 30_000;
const BRIDGE_CLOSE_TIMEOUT_MS = 10_000;
const MAX_BRIDGE_RESPONSE_BYTES = 4 * 1024 * 1024;
const MAX_BRIDGE_ERROR_BYTES = 4096;

export interface CodingEnvironmentExecOptions {
  cwd?: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
  signal?: AbortSignal;
}

export interface CodingEnvironmentSession {
  readonly id: string | null;
  exec(command: string, options?: CodingEnvironmentExecOptions): Promise<CommandResult>;
  close(): Promise<void>;
}

export interface CodingEnvironmentBridge {
  create(input?: { hint?: string; signal?: AbortSignal }): Promise<CodingEnvironmentSession>;
}

export interface StatefulCodeEnvironmentBridgeConfig {
  baseUrl: string;
  runtimeSessionHint?: string;
  headers?:
    | Record<string, string>
    | (() => Promise<Record<string, string>> | Record<string, string>);
  fetchImpl?: typeof fetch;
  bootstrapCommand?: string;
  bootstrapLang?: string;
}

function normalizeBaseUrl(baseUrl: unknown): string {
  if (typeof baseUrl !== 'string' || baseUrl.trim().length === 0) {
    throw new CodingAgentError(
      'not_configured',
      'Stateful code environment base URL is not configured',
    );
  }
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CodingAgentError('invalid', 'Stateful code environment base URL is invalid');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new CodingAgentError('invalid', 'Stateful code environment base URL must use http(s)');
  }
  return trimmed;
}

async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  const text = await response.text().catch(() => '');
  return text.slice(0, maxBytes);
}

function toNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function toExitCode(value: unknown): number | null {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
  return null;
}

/**
 * Bridges coding-agent commands onto the existing Code API stateful `/exec`
 * protocol. Session creation runs a trivial bootstrap command carrying the
 * runtime session hint; the returned `session_id` is reused for later calls
 * and best-effort deleted on close.
 */
export function createStatefulCodeEnvironmentBridge(
  config: StatefulCodeEnvironmentBridgeConfig,
): CodingEnvironmentBridge {
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const fetchImpl = config.fetchImpl ?? fetch;

  const resolveHeaders = async (): Promise<Record<string, string>> => {
    const raw = typeof config.headers === 'function' ? await config.headers() : config.headers;
    return { ...(raw ?? {}) };
  };

  const postExec = async (
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<{ sessionId: string | null; result: CommandResult }> => {
    const headers = await resolveHeaders();
    const timeoutSignal = AbortSignal.timeout(BRIDGE_REQUEST_TIMEOUT_MS);
    const requestSignal =
      signal != null && typeof AbortSignal.any === 'function'
        ? AbortSignal.any([signal, timeoutSignal])
        : timeoutSignal;
    const startedAt = Date.now();
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}/exec`, {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
          'User-Agent': 'Baanzon-Coding-Agent',
        },
        body: JSON.stringify(body),
        signal: requestSignal,
      });
    } catch (error) {
      const name = error instanceof Error ? error.name : '';
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new CodingAgentError('timeout', 'Stateful code environment request timed out');
      }
      throw new CodingAgentError('failed', 'Stateful code environment request failed');
    }
    if (!response.ok) {
      const detail = await readBoundedText(response, MAX_BRIDGE_ERROR_BYTES);
      let message = `Stateful code environment rejected the command (${response.status})`;
      try {
        const parsed = JSON.parse(detail) as { error?: unknown; message?: unknown };
        if (typeof parsed.error === 'string') message = parsed.error;
        else if (typeof parsed.message === 'string') message = parsed.message;
      } catch {
        // Non-JSON upstream error body.
      }
      throw new CodingAgentError('failed', message.slice(0, 500), {
        upstreamStatus: response.status,
      });
    }
    const text = await readBoundedText(response, MAX_BRIDGE_RESPONSE_BYTES);
    let payload: Record<string, unknown>;
    try {
      const parsed = JSON.parse(text) as unknown;
      if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('not an object');
      }
      payload = parsed as Record<string, unknown>;
    } catch {
      throw new CodingAgentError(
        'failed',
        'Stateful code environment returned an invalid response',
      );
    }
    const sessionId =
      typeof payload.session_id === 'string' && payload.session_id.length > 0
        ? payload.session_id
        : null;
    const stdout = typeof payload.stdout === 'string' ? payload.stdout : '';
    const stderr = typeof payload.stderr === 'string' ? payload.stderr : '';
    return {
      sessionId,
      result: {
        stdout,
        stderr,
        exitCode: toExitCode(payload.exit_code ?? payload.exitCode),
        timedOut: payload.timed_out === true,
        truncated: payload.truncated === true,
        durationMs: toNumber(payload.duration_ms ?? payload.durationMs, Date.now() - startedAt),
      },
    };
  };

  return {
    async create(input = {}) {
      const hint = input.hint ?? config.runtimeSessionHint;
      const bootstrapLang = config.bootstrapLang ?? 'bash';
      const bootstrapCommand = config.bootstrapCommand ?? 'true';
      const created = await postExec(
        {
          lang: bootstrapLang,
          code: bootstrapCommand,
          ...(hint ? { runtime_session_hint: hint } : {}),
        },
        input.signal,
      );
      let sessionId = created.sessionId;
      let closed = false;

      const session: CodingEnvironmentSession = {
        get id() {
          return sessionId;
        },
        async exec(command, options = {}) {
          if (closed) {
            throw new CodingAgentError('failed', 'Stateful code environment session is closed');
          }
          if (typeof command !== 'string' || command.trim().length === 0) {
            throw new CodingAgentError('invalid', 'Command is required');
          }
          const timeoutMs = options.timeoutMs ?? CODING_DEFAULT_COMMAND_TIMEOUT_MS;
          const maxOutputBytes = options.maxOutputBytes ?? CODING_DEFAULT_OUTPUT_BYTES;
          const code =
            options.cwd != null && options.cwd !== ''
              ? `cd -- ${shellQuote(options.cwd)} && ${command}`
              : command;
          const response = await postExec(
            {
              lang: bootstrapLang,
              code,
              ...(sessionId ? { session_id: sessionId } : {}),
              ...(hint ? { runtime_session_hint: hint } : {}),
              timeout_ms: timeoutMs,
            },
            options.signal,
          );
          if (response.sessionId) sessionId = response.sessionId;
          const stdoutBytes = Buffer.byteLength(response.result.stdout, 'utf8');
          const remaining = Math.max(0, maxOutputBytes - Math.min(stdoutBytes, maxOutputBytes));
          const stdout =
            stdoutBytes > maxOutputBytes
              ? Buffer.from(response.result.stdout, 'utf8')
                  .subarray(0, maxOutputBytes)
                  .toString('utf8')
              : response.result.stdout;
          const stderrBytes = Buffer.byteLength(response.result.stderr, 'utf8');
          const stderr =
            stderrBytes > remaining
              ? Buffer.from(response.result.stderr, 'utf8').subarray(0, remaining).toString('utf8')
              : response.result.stderr;
          return {
            ...response.result,
            stdout,
            stderr,
            truncated: response.result.truncated || stdoutBytes + stderrBytes > maxOutputBytes,
          };
        },
        async close() {
          if (closed) return;
          closed = true;
          if (!sessionId) return;
          const targetSession = sessionId;
          sessionId = null;
          try {
            const headers = await resolveHeaders();
            await fetchImpl(`${baseUrl}/sessions/${encodeURIComponent(targetSession)}`, {
              method: 'DELETE',
              headers: {
                ...headers,
                'User-Agent': 'Baanzon-Coding-Agent',
              },
              signal: AbortSignal.timeout(BRIDGE_CLOSE_TIMEOUT_MS),
            });
          } catch {
            // Best-effort cleanup; the runtime expires idle sessions on its own.
          }
        },
      };
      return session;
    },
  };
}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`;
}

type StatefulCodeConfig = NonNullable<
  NonNullable<AppConfig['endpoints']>[EModelEndpoint.agents]
>['statefulCodeSessions'];
type ConfiguredCodeEnvironment = NonNullable<
  NonNullable<StatefulCodeConfig>['environments']
>[number];

function pickStatefulEnvironment(
  appConfig: AppConfig | null | undefined,
  environmentId?: string | null,
): ConfiguredCodeEnvironment | undefined {
  const environments =
    appConfig?.endpoints?.[EModelEndpoint.agents]?.statefulCodeSessions?.environments ?? [];
  const executable = environments.filter(
    (environment) =>
      !(
        environment.pairing?.allowPrincipalWorkers === true &&
        environment.pairing.workerId == null &&
        environment.workerId == null
      ),
  );
  if (environmentId) {
    const selected = executable.find((environment) => environment.id === environmentId);
    if (selected) return selected;
  }
  return executable.find((environment) => environment.default === true) ?? executable[0];
}

/**
 * Builds a stateful bridge when a stateful code environment is configured in
 * app config or `BAANZON_CODE_BASEURL_STATEFUL`; returns null so the caller can
 * fall back to the local stateless workspace.
 */
export function createStatefulBridgeFromConfig({
  appConfig,
  env = process.env,
  userId,
  agentId,
  conversationId,
  environmentId,
  authHeaders,
  fetchImpl,
}: {
  appConfig?: AppConfig | null;
  env?: Record<string, string | undefined>;
  userId: string;
  agentId?: string | null;
  conversationId?: string | null;
  environmentId?: string | null;
  authHeaders?: StatefulCodeEnvironmentBridgeConfig['headers'];
  fetchImpl?: typeof fetch;
}): CodingEnvironmentBridge | null {
  const configured = pickStatefulEnvironment(appConfig, environmentId);
  const baseUrl = configured?.baseURL ?? env.BAANZON_CODE_BASEURL_STATEFUL;
  if (configured == null && (baseUrl == null || baseUrl.trim().length === 0)) {
    return null;
  }
  const environments =
    appConfig?.endpoints?.[EModelEndpoint.agents]?.statefulCodeSessions?.environments;
  let context: ReturnType<typeof resolveCodeExecutionContext> | null = null;
  try {
    context = resolveCodeExecutionContext({
      statefulSessions: true,
      environment: 'user',
      environmentId: configured?.id ?? environmentId ?? undefined,
      environments,
      userId,
      agentId,
      conversationId,
    });
  } catch {
    context = null;
  }
  const effectiveBaseUrl = context?.baseUrl ?? baseUrl;
  if (effectiveBaseUrl == null || effectiveBaseUrl.trim().length === 0) return null;
  const runtimeSessionHint =
    context?.runtimeSessionHint ??
    `v2:user:${createHash('sha256')
      .update(JSON.stringify([userId, effectiveBaseUrl.replace(/\/+$/, '')]))
      .digest('hex')
      .slice(0, 32)}`;
  const executionProfile = context?.executionProfile ?? 'stateful';
  const workerId = context?.bridgeWorkerId ?? configured?.workerId ?? configured?.pairing?.workerId;
  return createStatefulCodeEnvironmentBridge({
    baseUrl: effectiveBaseUrl,
    runtimeSessionHint,
    headers: async () => ({
      ...(typeof authHeaders === 'function' ? await authHeaders() : (authHeaders ?? {})),
      'X-CodeAPI-Expected-Profile': executionProfile,
      ...(workerId ? { 'X-LibreChat-Code-Worker-ID': workerId } : {}),
    }),
    fetchImpl,
  });
}
