import { apiBaseUrl, request } from 'librechat-data-provider';
import type { BrowserAgentStatus, BrowserRunPlanInput, BrowserRunRecord } from './types';

/**
 * The single transport seam between the Browser Agent workspace and the
 * backend. The view receives an implementation as a prop, so tests can supply
 * a deterministic fake and production uses `createBackendBrowserAgentClient`.
 */
export interface BrowserAgentClient {
  getStatus(signal?: AbortSignal): Promise<BrowserAgentStatus>;
  createRun(input: BrowserRunPlanInput, signal?: AbortSignal): Promise<BrowserRunRecord>;
  listRuns(signal?: AbortSignal): Promise<BrowserRunRecord[]>;
  getRun(id: string, signal?: AbortSignal): Promise<BrowserRunRecord>;
  approveRun(id: string, note?: string, signal?: AbortSignal): Promise<BrowserRunRecord>;
  rejectRun(id: string, note?: string, signal?: AbortSignal): Promise<BrowserRunRecord>;
  cancelRun(id: string, reason?: string, signal?: AbortSignal): Promise<BrowserRunRecord>;
  executeStep(id: string, stepId: string, signal?: AbortSignal): Promise<BrowserRunRecord>;
  getScreenshot(path: string, signal?: AbortSignal): Promise<Blob>;
}

export class BrowserAgentClientError extends Error {
  readonly code?: string;
  readonly status?: number;

  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.name = 'BrowserAgentClientError';
    this.status = status;
    this.code = code;
  }
}

function base(): string {
  return `${apiBaseUrl()}/api/browser-agent`;
}

async function readError(response: Response): Promise<BrowserAgentClientError> {
  let payload: { error?: unknown; code?: unknown } = {};
  try {
    payload = (await response.json()) as { error?: unknown; code?: unknown };
  } catch {
    payload = {};
  }
  const message =
    typeof payload.error === 'string' && payload.error
      ? payload.error
      : `Browser agent request failed (${response.status})`;
  const code = typeof payload.code === 'string' ? payload.code : undefined;
  return new BrowserAgentClientError(message, response.status, code);
}

async function jsonRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await request.authenticatedFetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    throw await readError(response);
  }
  return (await response.json()) as T;
}

export function createBackendBrowserAgentClient(): BrowserAgentClient {
  const runUrl = (id: string) => `${base()}/runs/${encodeURIComponent(id)}`;

  return {
    async getStatus(signal) {
      return await jsonRequest<BrowserAgentStatus>(`${base()}/status`, { signal });
    },
    async createRun(input, signal) {
      return await jsonRequest<BrowserRunRecord>(`${base()}/runs`, {
        method: 'POST',
        body: JSON.stringify(input),
        signal,
      });
    },
    async listRuns(signal) {
      const payload = await jsonRequest<{ runs: BrowserRunRecord[] }>(`${base()}/runs`, {
        signal,
      });
      return Array.isArray(payload.runs) ? payload.runs : [];
    },
    async getRun(id, signal) {
      return await jsonRequest<BrowserRunRecord>(runUrl(id), { signal });
    },
    async approveRun(id, note, signal) {
      return await jsonRequest<BrowserRunRecord>(`${runUrl(id)}/approve`, {
        method: 'POST',
        body: JSON.stringify(note ? { note } : {}),
        signal,
      });
    },
    async rejectRun(id, note, signal) {
      return await jsonRequest<BrowserRunRecord>(`${runUrl(id)}/reject`, {
        method: 'POST',
        body: JSON.stringify(note ? { note } : {}),
        signal,
      });
    },
    async cancelRun(id, reason, signal) {
      return await jsonRequest<BrowserRunRecord>(`${runUrl(id)}/cancel`, {
        method: 'POST',
        body: JSON.stringify(reason ? { reason } : {}),
        signal,
      });
    },
    async executeStep(id, stepId, signal) {
      return await jsonRequest<BrowserRunRecord>(
        `${runUrl(id)}/steps/${encodeURIComponent(stepId)}/execute`,
        { method: 'POST', body: JSON.stringify({}), signal },
      );
    },
    async getScreenshot(path, signal) {
      const url = path.startsWith('/api/') ? `${apiBaseUrl()}${path}` : `${base()}${path}`;
      const response = await request.authenticatedFetch(url, { signal });
      if (!response.ok) {
        throw await readError(response);
      }
      return await response.blob();
    },
  };
}
