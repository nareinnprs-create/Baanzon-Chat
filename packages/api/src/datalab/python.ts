import { createCodeExecutionTool } from '@librechat/agents';
import type { ServerRequest } from '~/types/http';
import type { DataLabTable } from './store';
import { codeExecutionAuthHeaders, resolveCodeExecutionContext } from '~/agents/execution';
import { getCodeApiAuthHeaders } from '~/auth/codeapi';

export interface DataLabPythonResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  timedOut?: boolean;
  truncated?: boolean;
}

export interface DataLabPythonInput {
  code: string;
  userId: string;
  table?: DataLabTable;
  req?: ServerRequest;
}

export type DataLabPythonRunner = (input: DataLabPythonInput) => Promise<DataLabPythonResult>;

/**
 * Whether the existing Code API sandbox has enough configuration to run a
 * snippet. Mirrors the chat-first code runner's check so both report
 * `NOT_CONFIGURED` for the same deployments.
 */
export function isDataLabPythonConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(
    env.LIBRECHAT_CODE_BASEURL?.trim() ||
      env.BAANZON_CODE_BASEURL?.trim() ||
      env.BAANZON_CODE_BASEURL_STATEFUL?.trim() ||
      env.BAANZON_CODE_API_KEY?.trim() ||
      env.CODEAPI_AUTH_PROVIDER === 'librechat-jwt' ||
      env.CODEAPI_AUTH_PROVIDER === 'both' ||
      /^(1|true|yes|on)$/i.test(String(env.CODEAPI_JWT_ENABLED || '').trim()),
  );
}

/**
 * Builds the Python source executed by the sandbox: the table is embedded as
 * base64 JSON so arbitrary cell text cannot break out of the preamble, and the
 * user's snippet sees `DATA`, `COLUMNS` and `ROWS`.
 */
export function buildPythonSource(code: string, table?: DataLabTable): string {
  if (!table) {
    return code;
  }
  const encoded = Buffer.from(JSON.stringify(table), 'utf8').toString('base64');
  return [
    'import base64 as _base64, json as _json',
    `DATA = _json.loads(_base64.b64decode("${encoded}").decode("utf-8"))`,
    'COLUMNS = DATA["columns"]',
    'ROWS = DATA["rows"]',
    '',
    code,
  ].join('\n');
}

function extractToolText(raw: unknown): string {
  if (typeof raw === 'string') {
    return raw;
  }
  if (raw != null && typeof raw === 'object') {
    if ('content' in raw) {
      return extractToolText((raw as { content?: unknown }).content);
    }
    if ('text' in raw && typeof (raw as { text?: unknown }).text === 'string') {
      return (raw as { text: string }).text;
    }
  }
  if (Array.isArray(raw)) {
    return raw.map((part) => extractToolText(part)).join('\n');
  }
  return raw == null ? '' : String(raw);
}

/** Splits the Code API tool's `stdout:\n...\nstderr:\n...` envelope. */
export function parsePythonToolOutput(raw: unknown): DataLabPythonResult {
  const text = extractToolText(raw);
  let rest = text;
  let stdout = '';
  let stderr = '';
  if (rest.startsWith('stdout:\n')) {
    rest = rest.slice('stdout:\n'.length);
    const marker = '\nstderr:\n';
    const index = rest.indexOf(marker);
    if (index === -1) {
      stdout = rest;
    } else {
      stdout = rest.slice(0, index);
      stderr = rest.slice(index + marker.length);
    }
  } else {
    stdout = rest;
  }
  return {
    stdout: stdout.replace(/\s+$/, ''),
    stderr: stderr.replace(/\s+$/, ''),
    exitCode: 0,
  };
}

/**
 * Wires Data Lab Python snippets to the deployment's existing Code API sandbox
 * (the same execution path chat-first `runCode` uses). Returns `undefined`
 * when no sandbox is configured so the route can answer `NOT_CONFIGURED`.
 */
export function createDataLabPythonRunner(
  env: NodeJS.ProcessEnv = process.env,
): DataLabPythonRunner | undefined {
  if (!isDataLabPythonConfigured(env)) {
    return undefined;
  }
  const configuredBaseUrl = (env.LIBRECHAT_CODE_BASEURL || env.BAANZON_CODE_BASEURL || '')
    .trim()
    .replace(/\/+$/, '');
  return async ({ code, userId, table, req }) => {
    const context = resolveCodeExecutionContext({ statefulSessions: false, userId });
    const codeTool = createCodeExecutionTool({
      user_id: userId,
      files: [],
      authHeaders: () =>
        codeExecutionAuthHeaders(
          (bridgeWorkerId) => getCodeApiAuthHeaders(req, bridgeWorkerId),
          context,
        ),
      ...context,
      ...(configuredBaseUrl ? { baseUrl: configuredBaseUrl } : {}),
    });
    const raw = await codeTool.invoke({ lang: 'py', code: buildPythonSource(code, table) });
    return parsePythonToolOutput(raw);
  };
}
