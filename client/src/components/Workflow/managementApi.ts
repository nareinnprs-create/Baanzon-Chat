/**
 * Transport adapter for the workflow management surfaces (approvals inbox,
 * persisted run history, triggers). Components take a `WorkflowManagementApi`
 * prop so tests can inject a fake; `createWorkflowManagementApi()` is the
 * default implementation over the authenticated `request` client.
 */

export type WorkflowTriggerKind = 'once' | 'interval' | 'cron' | 'webhook';

export interface PendingWorkflowApproval {
  runId: string;
  workflowId?: string | null;
  workflowName?: string | null;
  stepId: string;
  prompt?: string;
  requestedAt?: string;
  state?: string;
}

export interface PersistedWorkflowRun {
  runId: string;
  workflowId: string;
  status: 'pending' | 'running' | 'paused' | 'succeeded' | 'failed' | 'cancelled';
  error?: string;
  nextStepId?: string;
  startedAt?: string;
  finishedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface WorkflowTriggerSummary {
  _id?: string;
  id?: string;
  workflowId: string;
  name?: string;
  type: WorkflowTriggerKind;
  enabled: boolean;
  at?: string;
  everyMs?: number;
  anchor?: string;
  expression?: string;
  timezone?: string;
  nextRunAt?: string | null;
  lastRunAt?: string;
  lastRunId?: string;
  lastError?: string;
}

export interface CreateWorkflowTriggerInput {
  type: WorkflowTriggerKind;
  name?: string;
  at?: string;
  everyMs?: number;
  anchor?: string;
  expression?: string;
  timezone?: string;
  enabled?: boolean;
}

export interface UpdateWorkflowTriggerInput extends Partial<CreateWorkflowTriggerInput> {
  rotateToken?: boolean;
}

export interface WorkflowTriggerMutationResult {
  trigger: WorkflowTriggerSummary;
  token?: string;
  webhookPath?: string;
}

export interface WorkflowUpdateInput {
  name?: string;
  description?: string;
  definition?: Record<string, unknown>;
  enabled?: boolean;
}

export interface WorkflowManagementApi {
  findWorkflowIdBySlug?(slug: string): Promise<string | null>;
  updateWorkflow(workflowId: string, patch: WorkflowUpdateInput): Promise<void>;
  deleteWorkflow(workflowId: string): Promise<void>;
  listPendingApprovals(): Promise<PendingWorkflowApproval[]>;
  listRuns(options?: { status?: string; limit?: number }): Promise<PersistedWorkflowRun[]>;
  listTriggers(workflowId?: string): Promise<WorkflowTriggerSummary[]>;
  createTrigger(
    workflowId: string,
    input: CreateWorkflowTriggerInput,
  ): Promise<WorkflowTriggerMutationResult>;
  updateTrigger(
    triggerId: string,
    patch: UpdateWorkflowTriggerInput,
  ): Promise<WorkflowTriggerMutationResult>;
  deleteTrigger(triggerId: string): Promise<void>;
  approveRun(runId: string): Promise<void>;
  rejectRun(runId: string, reason?: string): Promise<void>;
}

async function transport() {
  const { apiBaseUrl, request } = await import('librechat-data-provider');
  return { request, base: `${apiBaseUrl()}/api/workflows` };
}

export function triggerIdOf(trigger: WorkflowTriggerSummary): string {
  return trigger._id ?? trigger.id ?? '';
}

export function createWorkflowManagementApi(): WorkflowManagementApi {
  return {
    async findWorkflowIdBySlug(slug) {
      const { request, base } = await transport();
      const response = (await request.get(base)) as {
        workflows?: Array<{ _id?: string; id?: string; slug?: string }>;
      };
      const match = (response.workflows ?? []).find((workflow) => workflow.slug === slug);
      return match?._id ?? match?.id ?? null;
    },
    async updateWorkflow(workflowId, patch) {
      const { request, base } = await transport();
      await request.patch(`${base}/${encodeURIComponent(workflowId)}`, patch);
    },
    async deleteWorkflow(workflowId) {
      const { request, base } = await transport();
      await request.delete(`${base}/${encodeURIComponent(workflowId)}`);
    },
    async listPendingApprovals() {
      const { request, base } = await transport();
      const response = (await request.get(`${base}/approvals/inbox`)) as {
        approvals?: PendingWorkflowApproval[];
      };
      return response.approvals ?? [];
    },
    async listRuns(options) {
      const { request, base } = await transport();
      const params = new URLSearchParams();
      if (options?.status) {
        params.set('status', options.status);
      }
      if (options?.limit != null) {
        params.set('limit', String(options.limit));
      }
      const query = params.toString();
      const response = (await request.get(`${base}/runs${query ? `?${query}` : ''}`)) as {
        runs?: PersistedWorkflowRun[];
      };
      return response.runs ?? [];
    },
    async listTriggers(workflowId) {
      const { request, base } = await transport();
      const query = workflowId ? `?workflowId=${encodeURIComponent(workflowId)}` : '';
      const response = (await request.get(`${base}/triggers${query}`)) as {
        triggers?: WorkflowTriggerSummary[];
      };
      return response.triggers ?? [];
    },
    async createTrigger(workflowId, input) {
      const { request, base } = await transport();
      const response = (await request.post(
        `${base}/${encodeURIComponent(workflowId)}/triggers`,
        input,
      )) as WorkflowTriggerMutationResult;
      return response;
    },
    async updateTrigger(triggerId, patch) {
      const { request, base } = await transport();
      const response = (await request.patch(
        `${base}/triggers/${encodeURIComponent(triggerId)}`,
        patch,
      )) as WorkflowTriggerMutationResult;
      return response;
    },
    async deleteTrigger(triggerId) {
      const { request, base } = await transport();
      await request.delete(`${base}/triggers/${encodeURIComponent(triggerId)}`);
    },
    async approveRun(runId) {
      const { request, base } = await transport();
      await request.post(`${base}/runs/${encodeURIComponent(runId)}/approve`, {});
    },
    async rejectRun(runId, reason) {
      const { request, base } = await transport();
      await request.post(`${base}/runs/${encodeURIComponent(runId)}/reject`, {
        ...(reason ? { reason } : {}),
      });
    },
  };
}
