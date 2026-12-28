import { apiBaseUrl, request } from 'librechat-data-provider';
import type {
  CodingAgentStatus,
  CodingAgentTaskResult,
  CodingAgentTaskStepInput,
  CodingAgentToolResult,
} from './types';

export interface CodingAgentClient {
  getStatus(signal?: AbortSignal): Promise<CodingAgentStatus>;
  executeTool(
    tool: string,
    input?: Record<string, unknown>,
    approved?: boolean,
    signal?: AbortSignal,
  ): Promise<CodingAgentToolResult>;
  runTask(
    steps: CodingAgentTaskStepInput[],
    approved?: boolean,
    signal?: AbortSignal,
  ): Promise<CodingAgentTaskResult>;
}

export class CodingAgentClientError extends Error {
  readonly code?: string;
  readonly status?: number;

  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.name = 'CodingAgentClientError';
    this.status = status;
    this.code = code;
  }
}

function base(): string {
  return `${apiBaseUrl()}/api/coding-agent`;
}

async function readError(response: Response): Promise<CodingAgentClientError> {
  let payload: { error?: unknown; code?: unknown } = {};
  try {
    payload = (await response.json()) as { error?: unknown; code?: unknown };
  } catch {
    payload = {};
  }
  const message =
    typeof payload.error === 'string' && payload.error
      ? payload.error
      : `Coding agent request failed (${response.status})`;
  const code = typeof payload.code === 'string' ? payload.code : undefined;
  return new CodingAgentClientError(message, response.status, code);
}

async function jsonRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await request.authenticatedFetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const payload = (await response.json().catch(() => ({}))) as T & {
    ok?: boolean;
    error?: string;
    code?: string;
  };
  if (!response.ok) {
    if (typeof payload.error === 'string' && payload.error) {
      throw new CodingAgentClientError(payload.error, response.status, payload.code);
    }
    throw await readError(response);
  }
  return payload;
}

export function createBackendCodingAgentClient(): CodingAgentClient {
  return {
    async getStatus(signal) {
      return await jsonRequest<CodingAgentStatus>(`${base()}/status`, { signal });
    },
    async executeTool(tool, input = {}, approved = false, signal) {
      return await jsonRequest<CodingAgentToolResult>(`${base()}/tools/execute`, {
        method: 'POST',
        body: JSON.stringify({ tool, input, approved }),
        signal,
      });
    },
    async runTask(steps, approved = false, signal) {
      return await jsonRequest<CodingAgentTaskResult>(`${base()}/run`, {
        method: 'POST',
        body: JSON.stringify({ steps, approved }),
        signal,
      });
    },
  };
}
