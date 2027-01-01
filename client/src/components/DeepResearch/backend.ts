import {
  DEEP_RESEARCH_STREAM_EVENT,
  DEEP_RESEARCH_UNAVAILABLE_CODE,
  dataService,
} from 'librechat-data-provider';
import type {
  TDeepResearchEvent,
  TDeepResearchPlan,
  TDeepResearchStep,
} from 'librechat-data-provider';
import type { DeepResearchExecutor, ResearchStepResult, StepProgressCallback } from './api';
import type { ResearchPlan, ResearchReport, ResearchScope, ResearchStep } from './types';
import { RESEARCH_ERROR_UNAVAILABLE } from './state';
import { createInMemoryExecutor } from './api';

/**
 * A `DeepResearchExecutor` that runs against the backend `/api/deep-research`
 * endpoints (POST /plan, GET /run over SSE, POST /report). When the backend is
 * not serving — the `deepResearch.enabled` lever is off, the route answers the
 * wire's unavailable code, or the server itself is unreachable — the flow
 * rejects with an unavailable error so the view shows a retryable failure.
 * The in-memory demo executor is used only when explicitly enabled for
 * development, tests, or via `VITE_DEEP_RESEARCH_DEMO=true`.
 */

const UNAVAILABLE_STATUS_CODES = new Set([404, 501, 503]);

/** Demo fallback is opt-in in production; dev/test keep it for local flows. */
export function isDeepResearchDemoFallbackEnabled(): boolean {
  const flag = import.meta.env.VITE_DEEP_RESEARCH_DEMO;
  if (flag === 'true') {
    return true;
  }
  if (flag === 'false') {
    return false;
  }
  return import.meta.env.DEV === true || import.meta.env.MODE === 'test';
}

function unavailableError(): Error {
  const error = new Error(RESEARCH_ERROR_UNAVAILABLE);
  error.name = 'DeepResearchUnavailableError';
  return error;
}

function unavailableStatus(error: unknown): number | null {
  const status = (
    error as { response?: { status?: unknown; data?: { error?: unknown } | undefined } } | undefined
  )?.response;
  if (!status) {
    return null;
  }
  if (
    typeof status.data?.error === 'string' &&
    status.data.error === DEEP_RESEARCH_UNAVAILABLE_CODE
  ) {
    return 503;
  }
  if (typeof status.status === 'number' && UNAVAILABLE_STATUS_CODES.has(status.status)) {
    return status.status;
  }
  return null;
}

function normalizeError(error: unknown): Error {
  if (error instanceof Error && error.message) {
    return error;
  }
  return new Error('Deep research request failed');
}

function toViewPlan(plan: TDeepResearchPlan): ResearchPlan {
  return {
    id: plan.id,
    topic: plan.topic,
    steps: plan.steps.map(
      (step): ResearchStep => ({
        id: step.id,
        title: step.title,
        query: step.query,
        status: 'pending',
        progress: 0,
      }),
    ),
  };
}

/** The view-plan step dropped down to the wire shape the report endpoint takes. */
function toWireStep(step: ResearchStep): TDeepResearchStep {
  return { id: step.id, title: step.title, query: step.query };
}

function abortError(): Error {
  const error = new Error('Deep research run aborted');
  error.name = 'AbortError';
  return error;
}

/**
 * Runs one step against `GET /run` and parses its SSE stream. The request is a
 * plain `fetch` (not `EventSource`) because the transport must carry the
 * JWT Bearer header — `EventSource` cannot set headers and the route rejects
 * anonymous streams.
 */
function runStepOverStream(
  topic: string,
  step: ResearchStep,
  signal: AbortSignal,
  token: string | undefined,
  onProgress?: StepProgressCallback,
): Promise<ResearchStepResult> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (!settled) {
        settled = true;
        reject(abortError());
      }
    };
    signal.addEventListener('abort', onAbort, { once: true });
    const cleanup = () => signal.removeEventListener('abort', onAbort);
    const finish = (settle: (value: ResearchStepResult) => void, value: ResearchStepResult) => {
      settled = true;
      cleanup();
      settle(value);
    };
    const fail = (message: string) => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(new Error(message));
      }
    };

    const handleEventBlock = (block: string, settle: (value: ResearchStepResult) => void) => {
      let name = '';
      let data = '';
      for (const line of block.split('\n')) {
        if (line.startsWith('event:')) {
          name = line.slice('event:'.length).trim();
        } else if (line.startsWith('data:')) {
          data += line.slice('data:'.length).trim();
        }
      }
      if (name !== DEEP_RESEARCH_STREAM_EVENT) {
        return;
      }
      let payload: TDeepResearchEvent;
      try {
        payload = JSON.parse(data) as TDeepResearchEvent;
      } catch {
        return;
      }
      if (payload.kind === 'progress') {
        onProgress?.(payload.progress ?? 0, payload.detail);
        return;
      }
      if (payload.kind === 'step') {
        finish(settle, { detail: payload.detail });
        return;
      }
      if (payload.kind === 'error') {
        fail(payload.detail ?? payload.code);
      }
    };

    void (async () => {
      try {
        const url = dataService.deepResearchStepRunUrl({
          topic,
          stepId: step.id,
          title: step.title,
          query: step.query,
        });
        const response = await fetch(url, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          signal,
        });
        if (!response.ok) {
          fail(
            UNAVAILABLE_STATUS_CODES.has(response.status)
              ? RESEARCH_ERROR_UNAVAILABLE
              : `Deep research stream failed (${response.status})`,
          );
          return;
        }
        if (!response.body) {
          fail('Deep research stream failed');
          return;
        }
        const settle = (value: ResearchStepResult) => finish(resolve, value);
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { value: chunk, done: finished } = await reader.read();
          if (settled) {
            return;
          }
          if (finished) {
            break;
          }
          buffer += decoder.decode(chunk, { stream: true });
          let boundary = buffer.indexOf('\n\n');
          while (boundary !== -1 && !settled) {
            handleEventBlock(buffer.slice(0, boundary), settle);
            buffer = buffer.slice(boundary + 2);
            boundary = buffer.indexOf('\n\n');
          }
        }
        if (!settled) {
          fail('Deep research stream failed');
        }
      } catch (caught) {
        if (caught instanceof Error && caught.name === 'AbortError') {
          if (!settled) {
            settled = true;
            cleanup();
            reject(abortError());
          }
          return;
        }
        fail(
          caught instanceof Error && caught.message
            ? caught.message
            : 'Deep research stream failed',
        );
      }
    })();
  });
}

export type BackendDeepResearchExecutorOptions = {
  /** The executor used when the backend cannot serve the flow. */
  fallback?: DeepResearchExecutor;
  /** Overrides the build-time demo fallback gate (tests). */
  demoFallback?: boolean;
  /** Supplies the current auth token for the run stream's Bearer header. */
  getToken?: () => string | undefined;
};

export function createBackendDeepResearchExecutor(
  options: BackendDeepResearchExecutorOptions = {},
): DeepResearchExecutor {
  const demoFallback = options.demoFallback ?? isDeepResearchDemoFallbackEnabled();
  const fallback = options.fallback ?? (demoFallback ? createInMemoryExecutor() : null);
  const { getToken } = options;
  /** Flipped off the first time the backend answers as unavailable; sticky for the flow. */
  let backendAvailable = true;
  /** The plan topic, remembered so the run stream URL can carry it. */
  let topic = '';

  return {
    async createPlan(
      nextTopic: string,
      signal: AbortSignal,
      templateId?: string,
      scope?: ResearchScope,
    ): Promise<ResearchPlan> {
      topic = nextTopic;
      if (!backendAvailable) {
        if (!fallback) {
          throw unavailableError();
        }
        return fallback.createPlan(nextTopic, signal);
      }
      try {
        const plan = await dataService.createDeepResearchPlan({
          topic: nextTopic,
          ...(templateId ? { templateId } : {}),
          ...(scope ? { scope } : {}),
        });
        return toViewPlan(plan);
      } catch (error) {
        if (unavailableStatus(error) != null) {
          if (fallback) {
            backendAvailable = false;
            return fallback.createPlan(nextTopic, signal);
          }
          throw unavailableError();
        }
        throw normalizeError(error);
      }
    },

    async runStep(
      step: ResearchStep,
      signal: AbortSignal,
      onProgress?: StepProgressCallback,
    ): Promise<ResearchStepResult> {
      if (!backendAvailable) {
        if (!fallback) {
          throw unavailableError();
        }
        return fallback.runStep(step, signal, onProgress);
      }
      return runStepOverStream(topic, step, signal, getToken?.(), onProgress);
    },

    async buildReport(
      plan: ResearchPlan,
      signal: AbortSignal,
      context?: { runId?: string | null },
    ): Promise<ResearchReport> {
      if (!backendAvailable) {
        if (!fallback) {
          throw unavailableError();
        }
        return fallback.buildReport(plan, signal);
      }
      try {
        const payload = {
          plan: { id: plan.id, topic: plan.topic, steps: plan.steps.map(toWireStep) },
          ...(context?.runId ? { runId: context.runId } : {}),
        };
        const report = await dataService.buildDeepResearchReport(
          payload as Parameters<typeof dataService.buildDeepResearchReport>[0],
        );
        return report;
      } catch (error) {
        if (unavailableStatus(error) != null) {
          if (fallback) {
            backendAvailable = false;
            return fallback.buildReport(plan, signal);
          }
          throw unavailableError();
        }
        throw normalizeError(error);
      }
    },

    async askReport(
      report: ResearchReport,
      question: string,
      signal: AbortSignal,
    ): Promise<string> {
      if (!backendAvailable) {
        if (!fallback) {
          throw unavailableError();
        }
        return fallback.askReport(report, question, signal);
      }
      try {
        const result = await dataService.askDeepResearchReport({ report, question });
        return result.answer;
      } catch (error) {
        if (unavailableStatus(error) != null) {
          if (fallback) {
            backendAvailable = false;
            return fallback.askReport(report, question, signal);
          }
          throw unavailableError();
        }
        throw normalizeError(error);
      }
    },
  };
}
