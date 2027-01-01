import type { ResearchPlan, ResearchReport } from './types';

export type SavedRunSummary = {
  id: string;
  topic: string;
  status: string;
  templateId?: string;
  createdAt?: string;
  updatedAt?: string;
  sectionCount?: number;
  citationCount?: number;
};

export type SavedRunStepCursor = {
  activeStepId?: string | null;
  completedStepIds?: string[];
  updatedAt?: string;
};

export type SavedRunRecord = {
  id: string;
  topic: string;
  status: string;
  templateId?: string;
  plan?: ResearchPlan;
  report?: ResearchReport;
  stepCursor?: SavedRunStepCursor;
  createdAt?: string;
  updatedAt?: string;
};

export interface DeepResearchHistoryApi {
  list(): Promise<SavedRunSummary[]>;
  get(id: string): Promise<SavedRunRecord>;
  remove(id: string): Promise<boolean>;
  save(payload: {
    topic: string;
    templateId?: string;
    status?: string;
    plan?: ResearchPlan;
    report?: ResearchReport;
    stepCursor?: SavedRunStepCursor;
  }): Promise<SavedRunRecord>;
  update(
    id: string,
    patch: {
      topic?: string;
      templateId?: string;
      status?: string;
      plan?: ResearchPlan;
      report?: ResearchReport;
      stepCursor?: SavedRunStepCursor;
    },
  ): Promise<SavedRunRecord>;
  exportRun(id: string, format: 'markdown' | 'json'): Promise<string>;
}

type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

const BASE = '/api/deep-research/runs';

async function readError(response: Response): Promise<Error> {
  let message = `Request failed (${response.status})`;
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body?.error === 'string' && body.error.trim()) {
      message = body.error;
    }
  } catch {
    // Non-JSON error body; keep the status message.
  }
  return new Error(message);
}

/**
 * Saved-run history client for the Deep Research backend. Kept feature-local
 * (plain fetch + Bearer token) so the view never imports a data-provider hook
 * and tests can inject a fake implementation.
 */
export function createDeepResearchHistoryApi(options: {
  token?: string;
  fetchImpl?: FetchImpl;
}): DeepResearchHistoryApi {
  const doFetch: FetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  const headers = (): Record<string, string> => ({
    'Content-Type': 'application/json',
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
  });

  return {
    async list() {
      const response = await doFetch(BASE, { headers: headers() });
      if (!response.ok) {
        throw await readError(response);
      }
      const body = (await response.json()) as { runs?: SavedRunSummary[] };
      return Array.isArray(body?.runs) ? body.runs : [];
    },
    async get(id) {
      const response = await doFetch(`${BASE}/${encodeURIComponent(id)}`, { headers: headers() });
      if (!response.ok) {
        throw await readError(response);
      }
      const body = (await response.json()) as { run?: SavedRunRecord };
      if (!body?.run) {
        throw new Error('Run not found');
      }
      return body.run;
    },
    async remove(id) {
      const response = await doFetch(`${BASE}/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: headers(),
      });
      if (!response.ok) {
        throw await readError(response);
      }
      return true;
    },
    async save(payload) {
      const response = await doFetch(BASE, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw await readError(response);
      }
      const body = (await response.json()) as { run?: SavedRunRecord };
      if (!body?.run) {
        throw new Error('Run was not saved');
      }
      return body.run;
    },
    async update(id, patch) {
      const response = await doFetch(`${BASE}/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: headers(),
        body: JSON.stringify(patch),
      });
      if (!response.ok) {
        throw await readError(response);
      }
      const body = (await response.json()) as { run?: SavedRunRecord };
      if (!body?.run) {
        throw new Error('Run was not saved');
      }
      return body.run;
    },
    async exportRun(id, format) {
      const response = await doFetch(
        `${BASE}/${encodeURIComponent(id)}/export?format=${format === 'json' ? 'json' : 'markdown'}`,
        { headers: headers() },
      );
      if (!response.ok) {
        throw await readError(response);
      }
      return response.text();
    },
  };
}
