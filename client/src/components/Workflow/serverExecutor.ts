import { apiBaseUrl, request } from 'librechat-data-provider';
import type { StepResult, WorkflowStartInput, WorkflowStepResultStatus } from './types';
import type { WorkflowExecutor, WorkflowRunCallbacks, WorkflowRunHandle } from './api';

/**
 * Server-backed executor: persists the workflow (`POST /api/workflows`),
 * triggers a detached run (`POST /:id/runs`) and polls the run record
 * (`GET /runs/:runId`), replaying the polled snapshots into the same callbacks
 * the in-memory executor emits. Pause/resume ask the server to pause or resume
 * the detached run while polling continues; `cancel` stops the polling and asks
 * the server to cancel the run.
 */

const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true },
    );
  });

interface WorkflowRecord {
  workflow?: { _id?: string; id?: string };
}

interface WorkflowListItem {
  _id?: string;
  id?: string;
  slug?: string;
}

/**
 * Resolves the persisted workflow id for a draft slug, then updates it in place
 * (PATCH) when it already exists or creates it (POST) on first save. Editing an
 * existing workflow never attempts a duplicate create, and a PATCH failure on a
 * concurrently deleted row falls back to create.
 */
async function persistWorkflow(workflow: WorkflowStartInput): Promise<string | undefined> {
  const payload = {
    name: workflow.name ?? workflow.id,
    slug: workflow.id,
    definition: workflow.definition,
    enabled: true,
  };
  let existingId: string | undefined;
  try {
    const list = (await request.get(`${base()}`)) as { workflows?: WorkflowListItem[] };
    const match = list.workflows?.find(
      (w) => w.slug === workflow.id || w._id === workflow.id || w.id === workflow.id,
    );
    existingId = match?._id ?? match?.id;
  } catch {
    existingId = undefined;
  }
  if (existingId != null) {
    try {
      const updated = (await request.patch(
        `${base()}/${encodeURIComponent(existingId)}`,
        payload,
      )) as WorkflowRecord;
      const id = updated.workflow?._id ?? updated.workflow?.id ?? existingId;
      if (id != null) {
        return id;
      }
    } catch {
      // Row may have been deleted between list and patch; fall through to create.
    }
  }
  try {
    const created = (await request.post(`${base()}`, payload)) as WorkflowRecord;
    return created.workflow?._id ?? created.workflow?.id;
  } catch {
    // Creation is keyed by slug; a repeated name collides, so fall back to listing.
    const list = (await request.get(`${base()}`)) as { workflows?: WorkflowListItem[] };
    const match = list.workflows?.find(
      (w) => w.slug === workflow.id || w._id === workflow.id || w.id === workflow.id,
    );
    return match?._id ?? match?.id ?? list.workflows?.[0]?._id;
  }
}

interface RunRecord {
  run: {
    runId: string;
    status: 'pending' | 'running' | 'paused' | 'succeeded' | 'failed' | 'cancelled';
    steps?: Record<
      string,
      {
        status?: 'succeeded' | 'failed' | 'skipped';
        error?: string;
        attempts?: number;
        startedAt?: string;
        finishedAt?: string;
        durationMs?: number;
        output?: unknown;
        branch?: 'then' | 'else';
      }
    >;
    error?: string;
    nextStepId?: string;
  };
}

export function createServerExecutor(pollIntervalMs = 1000): WorkflowExecutor {
  return {
    startRun(workflow: WorkflowStartInput, callbacks: WorkflowRunCallbacks): WorkflowRunHandle {
      const controller = new AbortController();
      let serverRunId = '';
      let pendingPause = false;
      let serverPaused = false;
      let approvalStepId: string | null = null;
      const seen = new Set<string>();

      const emit = (stepId: string, raw: NonNullable<RunRecord['run']['steps']>[string]): void => {
        if (seen.has(stepId)) {
          return;
        }
        seen.add(stepId);
        const result: StepResult = {
          stepId,
          status: (raw.status ?? 'succeeded') as WorkflowStepResultStatus,
          output: raw.output,
          branch: raw.branch,
          error: raw.error,
          attempts: raw.attempts ?? 1,
          startedAt: raw.startedAt ?? new Date().toISOString(),
          finishedAt: raw.finishedAt ?? new Date().toISOString(),
          durationMs: raw.durationMs ?? 0,
        };
        if (result.status === 'failed') {
          callbacks.onStepFailed?.(result);
        } else if (result.status === 'skipped') {
          callbacks.onStepSkipped?.(result);
        } else {
          callbacks.onStepSucceeded?.(result);
        }
      };

      const runUrl = (suffix: string): string =>
        `${base()}/runs/${encodeURIComponent(serverRunId)}/${suffix}`;

      void (async () => {
        try {
          const workflowId = await persistWorkflow(workflow);
          if (workflowId == null) {
            throw new Error('Could not resolve the workflow id on the server');
          }

          const started = (await request.post(
            `${base()}/${encodeURIComponent(workflowId)}/runs`,
            {},
          )) as { runId: string };
          serverRunId = started.runId;

          if (pendingPause) {
            pendingPause = false;
            void request
              .post(runUrl('pause'), {})
              .then(() => {
                if (!controller.signal.aborted) {
                  callbacks.onRunPaused?.();
                }
              })
              .catch(() => undefined);
          }

          while (!controller.signal.aborted) {
            await sleep(pollIntervalMs, controller.signal);
            const { run } = (await request.get(
              `${base()}/runs/${encodeURIComponent(serverRunId)}`,
            )) as RunRecord;
            if (controller.signal.aborted) {
              return;
            }
            for (const [stepId, raw] of Object.entries(run.steps ?? {})) {
              emit(stepId, raw);
            }
            if (run.status === 'paused') {
              const pausedStep =
                run.nextStepId != null
                  ? workflow.definition.steps.find((step) => step.id === run.nextStepId)
                  : undefined;
              if (pausedStep?.type === 'approval') {
                if (approvalStepId !== pausedStep.id) {
                  approvalStepId = pausedStep.id;
                  serverPaused = true;
                  callbacks.onApprovalRequested?.(pausedStep);
                }
              } else if (!serverPaused) {
                serverPaused = true;
                callbacks.onRunPaused?.();
              }
              continue;
            }
            if (approvalStepId != null) {
              approvalStepId = null;
            }
            if (serverPaused && (run.status === 'running' || run.status === 'pending')) {
              serverPaused = false;
              callbacks.onRunResumed?.();
            }
            if (run.status === 'succeeded') {
              callbacks.onRunCompleted?.();
              return;
            }
            if (run.status === 'failed') {
              callbacks.onRunFailed?.(run.error ?? 'Workflow run failed');
              return;
            }
            if (run.status === 'cancelled') {
              callbacks.onRunCancelled?.();
              return;
            }
          }
          callbacks.onRunCancelled?.('Polling stopped');
        } catch (error) {
          if (!controller.signal.aborted) {
            callbacks.onRunFailed?.(error instanceof Error ? error.message : String(error));
          }
        }
      })();

      return {
        pause(): void {
          if (serverRunId === '') {
            pendingPause = true;
            return;
          }
          void request
            .post(runUrl('pause'), {})
            .then(() => {
              if (!controller.signal.aborted) {
                callbacks.onRunPaused?.();
              }
            })
            .catch(() => undefined);
        },
        resume(): void {
          if (serverRunId === '') {
            return;
          }
          void request
            .post(runUrl('resume'), {})
            .then(() => {
              if (!controller.signal.aborted) {
                callbacks.onRunResumed?.();
              }
            })
            .catch(() => undefined);
        },
        cancel(reason?: string): void {
          controller.abort();
          if (serverRunId !== '') {
            void request
              .post(runUrl('cancel'), { reason: reason ?? 'Cancelled by user' })
              .catch(() => undefined);
          }
        },
        approve(): void {
          if (serverRunId === '') {
            return;
          }
          void request
            .post(runUrl('approve'), {})
            .then(() => {
              if (!controller.signal.aborted) {
                callbacks.onApprovalResolved?.(true);
              }
            })
            .catch(() => undefined);
        },
        reject(reason?: string): void {
          if (serverRunId === '') {
            return;
          }
          void request
            .post(runUrl('reject'), { reason: reason ?? 'Rejected by user' })
            .then(() => {
              if (!controller.signal.aborted) {
                callbacks.onApprovalResolved?.(false);
              }
            })
            .catch(() => undefined);
        },
      };
    },
  };
}

function base(): string {
  return `${apiBaseUrl()}/api/workflows`;
}
