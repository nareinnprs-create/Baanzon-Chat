import { logger } from '@librechat/data-schemas';
import { EModelEndpoint } from 'librechat-data-provider';
import { HumanMessage, initializeModel, Providers, SystemMessage } from '@librechat/agents';
import type { AppConfig } from '@librechat/data-schemas';
import type { ClientOptions } from '@librechat/agents';
import type { EndpointDbMethods, ServerRequest } from '~/types';
import type { EvalTargetInvokers } from './types';
import { getProviderConfig } from '~/endpoints/config/providers';
import { omitTitleOptions } from '~/agents/client';

export const DEFAULT_EVAL_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const DEFAULT_EVAL_TIMEOUT_MS = 60000;
export const DEFAULT_WORKFLOW_EVAL_TIMEOUT_MS = 60000;

export function parseEvalTimeoutMs(raw: unknown, fallback: number): number {
  let parsed = Number.NaN;
  if (typeof raw === 'string') {
    parsed = parseInt(raw, 10);
  } else if (typeof raw === 'number') {
    parsed = raw;
  }
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export interface EvalAgentRecord {
  provider?: string | null;
  model?: string | null;
  instructions?: string | null;
}

export interface EvalWorkflowRecord {
  enabled?: boolean | null;
  createdBy?: unknown;
}

export interface EvalWorkflowRunRecord {
  status?: string | null;
  error?: string | null;
  variables?: Record<string, unknown>;
  steps?: Record<string, unknown>;
}

export interface EvalModelDbMethods extends EndpointDbMethods {
  getAgent: (search: { id: string }) => Promise<EvalAgentRecord | null>;
  getWorkflow: (id: string) => Promise<EvalWorkflowRecord | null>;
  getWorkflowRun: (userId: string, runId: string) => Promise<EvalWorkflowRunRecord | null>;
}

export interface EvalModelRunner {
  invoke: (input: unknown, config?: unknown) => Promise<unknown>;
}

export interface BuildEvalModelParams {
  req: ServerRequest;
  endpoint: string;
  model: string;
  db: EndpointDbMethods;
}

/**
 * Builds a minimal one-shot model for an agent's configured endpoint+model,
 * following the same resolution path as rewrite/title generation: provider
 * config -> initialize -> sanitized client options -> `initializeModel`.
 */
export async function buildEvalModel(
  params: BuildEvalModelParams,
): Promise<{ run: EvalModelRunner }> {
  const { req, endpoint, model, db } = params;
  const appConfig = req.config as AppConfig | undefined;
  const providerConfig = getProviderConfig({ provider: endpoint, appConfig });
  const options = await providerConfig.getOptions({
    req,
    endpoint,
    model_parameters: { model },
    db,
  });

  let provider = (options.provider ?? providerConfig.overrideProvider) as Providers;
  const llmConfig = options.llmConfig as Record<string, unknown> | undefined;
  if (endpoint === EModelEndpoint.azureOpenAI && llmConfig?.azureOpenAIApiInstanceName == null) {
    provider = Providers.OPENAI;
  } else if (endpoint === EModelEndpoint.azureOpenAI && provider !== Providers.AZURE) {
    provider = Providers.AZURE;
  }

  const rawOptions = { ...(llmConfig ?? {}) } as Record<string, unknown> & {
    maxTokens?: number;
    modelKwargs?: Record<string, unknown>;
    clientOptions?: Record<string, unknown>;
  };
  delete rawOptions.maxTokens;
  if (rawOptions.modelKwargs != null) {
    const modelKwargs = { ...rawOptions.modelKwargs };
    delete modelKwargs.max_completion_tokens;
    delete modelKwargs.max_output_tokens;
    rawOptions.modelKwargs = modelKwargs;
  }
  const clientOptionsCarrier = rawOptions.clientOptions;
  const clientOptions = Object.fromEntries(
    Object.entries(rawOptions).filter(([key]) => !omitTitleOptions.has(key)),
  ) as ClientOptions & {
    clientOptions?: Record<string, unknown>;
    configuration?: unknown;
  };
  if (clientOptionsCarrier != null) {
    clientOptions.clientOptions = clientOptionsCarrier;
  }
  if (options.configOptions != null) {
    clientOptions.configuration = options.configOptions;
  }
  clientOptions.streaming = false;

  const model_ = initializeModel({ provider, clientOptions });
  return { run: model_ as EvalModelRunner };
}

function extractEvalOutput(response: unknown): string {
  const content = (response as { content?: unknown })?.content;
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        const text = (part as { text?: unknown })?.text;
        return typeof text === 'string' ? text : '';
      })
      .join('');
  }
  return '';
}

export interface CloudflareEvalModelParams {
  system?: string;
  input: string;
}

export interface CloudflareEvalModelOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  model?: string;
  timeoutMs?: number;
}

/** Calls the deployment's Cloudflare text model (used for eval fallback and skill samples). */
export async function callCloudflareEvalModel(
  params: CloudflareEvalModelParams,
  options: CloudflareEvalModelOptions = {},
): Promise<string> {
  const env = options.env ?? process.env;
  const account = env.CF_ACCOUNT_ID;
  const token = env.CF_API_TOKEN;
  if (!account || !token) {
    throw new Error('eval model is not configured (CF_ACCOUNT_ID / CF_API_TOKEN missing)');
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  const model = options.model ?? env.EVAL_MODEL ?? DEFAULT_EVAL_MODEL;
  const timeoutMs =
    options.timeoutMs ?? parseEvalTimeoutMs(env.EVAL_TIMEOUT_MS, DEFAULT_EVAL_TIMEOUT_MS);
  const response = await fetchImpl(
    `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1/chat/completions`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      body: JSON.stringify({
        model,
        messages: [
          ...(params.system ? [{ role: 'system', content: params.system }] : []),
          { role: 'user', content: params.input },
        ],
      }),
    },
  );
  if (!response.ok) {
    throw new Error(`eval model answered ${response.status}`);
  }
  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  const content = payload?.choices?.[0]?.message?.content;
  return typeof content === 'string' ? content : '';
}

export interface EvalInvokerDeps {
  req: ServerRequest;
  db: EvalModelDbMethods;
  startDetachedRun: (params: {
    runId: string;
    workflowId: string;
    userId: string;
    variables: Record<string, unknown>;
    metadata: Record<string, unknown>;
  }) => unknown;
  newRunId: (workflowId: string) => string;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  /** Injectable for tests; defaults to the provider-config resolution path. */
  buildModel?: (params: BuildEvalModelParams) => Promise<{ run: EvalModelRunner }>;
  agentTimeoutMs?: number;
  workflowTimeoutMs?: number;
  pollIntervalMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

function extractWorkflowOutput(run: EvalWorkflowRunRecord): string {
  const variables = run.variables ?? {};
  if (typeof variables.output === 'string' && variables.output.trim() !== '') {
    return variables.output;
  }
  if (variables.output !== undefined) {
    return JSON.stringify(variables.output);
  }
  const steps = run.steps && typeof run.steps === 'object' ? Object.values(run.steps) : [];
  const ordered = steps
    .filter((step): step is Record<string, unknown> => step != null && typeof step === 'object')
    .sort((a, b) => String(a.finishedAt ?? '').localeCompare(String(b.finishedAt ?? '')));
  const last = ordered[ordered.length - 1];
  if (last?.output !== undefined) {
    return typeof last.output === 'string' ? last.output : JSON.stringify(last.output);
  }
  return JSON.stringify(variables);
}

/**
 * Creates the agent/workflow transports for one eval request. Agents run on
 * their configured provider/model with their instructions as the system
 * message; an agent with no provider configured falls back to the deployment's
 * Cloudflare text model. A configured provider that cannot be resolved fails
 * explicitly instead of silently swapping models.
 */
export function createEvalInvokers(deps: EvalInvokerDeps): EvalTargetInvokers {
  const env = deps.env ?? process.env;
  const buildModel = deps.buildModel ?? buildEvalModel;
  const agentTimeoutMs =
    deps.agentTimeoutMs ?? parseEvalTimeoutMs(env.EVAL_TIMEOUT_MS, DEFAULT_EVAL_TIMEOUT_MS);
  const workflowTimeoutMs =
    deps.workflowTimeoutMs ??
    parseEvalTimeoutMs(env.EVAL_WORKFLOW_TIMEOUT_MS, DEFAULT_WORKFLOW_EVAL_TIMEOUT_MS);
  const pollIntervalMs = deps.pollIntervalMs ?? 400;
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));

  return {
    async invokeAgent({ agentId, input }) {
      const agent = await deps.db.getAgent({ id: agentId });
      if (!agent) {
        throw new Error(`agent not found: ${agentId}`);
      }
      const provider = typeof agent.provider === 'string' ? agent.provider.trim() : '';
      const model = typeof agent.model === 'string' ? agent.model.trim() : '';
      const instructions = typeof agent.instructions === 'string' ? agent.instructions : '';

      if (provider || model) {
        if (!provider || !model) {
          throw new Error(`agent ${agentId} is missing provider or model configuration`);
        }
        let run: EvalModelRunner;
        try {
          ({ run } = await buildModel({ req: deps.req, endpoint: provider, model, db: deps.db }));
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          throw new Error(`agent provider "${provider}" is not available: ${reason}`);
        }
        const messages =
          instructions.trim().length > 0
            ? [new SystemMessage(instructions), new HumanMessage(input)]
            : [new HumanMessage(input)];
        const response = await run.invoke(messages, {
          signal: AbortSignal.timeout(agentTimeoutMs),
        });
        return { output: extractEvalOutput(response) };
      }

      return {
        output: await callCloudflareEvalModel(
          { system: instructions || undefined, input },
          { env, fetchImpl: deps.fetchImpl, timeoutMs: agentTimeoutMs },
        ),
      };
    },

    async invokeWorkflow({ workflowId, input }) {
      const workflow = await deps.db.getWorkflow(workflowId);
      if (!workflow) {
        throw new Error(`workflow not found: ${workflowId}`);
      }
      if (workflow.enabled === false) {
        throw new Error(`workflow is disabled: ${workflowId}`);
      }
      const userId = workflow.createdBy != null ? String(workflow.createdBy) : '';
      if (!userId) {
        throw new Error('workflow has no owner to run as');
      }
      const runId = deps.newRunId(workflowId);
      deps.startDetachedRun({
        runId,
        workflowId,
        userId,
        variables: { input },
        metadata: { triggeredBy: 'eval' },
      });
      const deadline = now() + workflowTimeoutMs;
      while (now() < deadline) {
        await sleep(pollIntervalMs);
        const run = await deps.db.getWorkflowRun(userId, runId);
        if (!run) {
          continue;
        }
        if (run.status === 'succeeded') {
          return { output: extractWorkflowOutput(run) };
        }
        if (run.status === 'failed' || run.status === 'cancelled') {
          throw new Error(run.error || `workflow run ${run.status}`);
        }
      }
      logger.warn(`[evals] workflow run timed out after ${workflowTimeoutMs}ms: ${workflowId}`);
      throw new Error('workflow run timed out');
    },
  };
}
