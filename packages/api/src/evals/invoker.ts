import { logger } from '@librechat/data-schemas';
import { EModelEndpoint } from 'librechat-data-provider';
import { AIMessage, ToolMessage } from '@librechat/agents/langchain/messages';
import { HumanMessage, initializeModel, Providers, SystemMessage } from '@librechat/agents';
import type { BaseMessage } from '@librechat/agents/langchain/messages';
import type { ClientOptions, GraphTools } from '@librechat/agents';
import type { AppConfig } from '@librechat/data-schemas';
import type { EvalTargetInvokers, EvalTraceStep } from './types';
import type { EndpointDbMethods, ServerRequest } from '~/types';
import { getProviderConfig } from '~/endpoints/config/providers';
import { omitTitleOptions } from '~/agents/client';

export const DEFAULT_EVAL_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const DEFAULT_EVAL_TIMEOUT_MS = 60000;
export const DEFAULT_WORKFLOW_EVAL_TIMEOUT_MS = 60000;
export const DEFAULT_EVAL_MAX_TOOL_ITERATIONS = 5;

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
  id?: string;
  name?: string;
  provider?: string | null;
  model?: string | null;
  instructions?: string | null;
  tools?: string[] | null;
  tool_options?: Record<string, unknown> | null;
  tool_resources?: Record<string, unknown> | null;
  skills?: unknown[] | null;
  skills_enabled?: boolean | null;
  skills_scope?: string | null;
  memory?: boolean | null;
  memory_scope?: string | null;
  subagents?: unknown;
  run_in_background?: boolean | null;
  ask_user_question?: boolean | null;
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

export interface EvalAgentToolCall {
  id?: string;
  name: string;
  args: Record<string, unknown>;
  signal: AbortSignal;
}

export interface EvalAgentToolset {
  /** LangChain tools (or provider tool definitions) bound to the model. */
  tools: unknown[];
  /** Executes one model-requested tool call and returns its raw result. */
  execute: (call: EvalAgentToolCall) => Promise<unknown>;
  /** Optional request-scoped cleanup, called after the invocation. */
  dispose?: () => Promise<void> | void;
}

export interface LoadEvalAgentToolsParams {
  req: ServerRequest;
  agentId: string;
  agent: EvalAgentRecord;
  provider: string;
  model: string;
  signal: AbortSignal;
}

export type EvalLoadAgentTools = (
  params: LoadEvalAgentToolsParams,
) => Promise<EvalAgentToolset | null>;

export interface BuildEvalModelParams {
  req: ServerRequest;
  endpoint: string;
  model: string;
  db: EndpointDbMethods;
  /** Agent tools bound to the model via `bindTools`. */
  tools?: unknown[];
}

/**
 * Builds a minimal one-shot model for an agent's configured endpoint+model,
 * following the same resolution path as rewrite/title generation: provider
 * config -> initialize -> sanitized client options -> `initializeModel`.
 */
export async function buildEvalModel(
  params: BuildEvalModelParams,
): Promise<{ run: EvalModelRunner }> {
  const { req, endpoint, model, db, tools } = params;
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

  const model_ = initializeModel({
    provider,
    clientOptions,
    ...(tools != null && tools.length > 0 ? { tools: tools as GraphTools } : {}),
  });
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
  /** Loads an agent's configured built-in/MCP tools; wired by the eval route. */
  loadAgentTools?: EvalLoadAgentTools;
  /** Optional capability hooks (skills, memory, HITL, background/subagent graph). */
  loadAgentSkills?: (params: {
    req: ServerRequest;
    agentId: string;
    agent: EvalAgentRecord;
    signal: AbortSignal;
  }) => Promise<Array<{ name: string; instructions: string }> | null>;
  loadAgentMemories?: (params: {
    req: ServerRequest;
    agentId: string;
    agent: EvalAgentRecord;
    signal: AbortSignal;
  }) => Promise<string | Array<{ content?: string; text?: string }> | null>;
  resolveHitl?: (params: {
    req: ServerRequest;
    agentId: string;
    toolName: string;
    args: Record<string, unknown>;
    signal: AbortSignal;
  }) => Promise<{ approved?: boolean; answer?: string } | null>;
  runBackgroundTask?: (params: {
    req: ServerRequest;
    agentId: string;
    toolName: string;
    args: Record<string, unknown>;
    signal: AbortSignal;
  }) => Promise<unknown>;
  runAgentGraph?: (params: {
    req: ServerRequest;
    agentId: string;
    input: string;
    signal: AbortSignal;
  }) => Promise<{ output: string; steps?: EvalTraceStep[] }>;
  /** Maximum tool-call rounds before failing the invocation (default 5). */
  maxToolIterations?: number;
  agentTimeoutMs?: number;
  workflowTimeoutMs?: number;
  pollIntervalMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

interface NormalizedEvalToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

function parseToolCallArgs(raw: unknown, toolName: string): Record<string, unknown> {
  if (raw == null || raw === '') {
    return {};
  }
  if (typeof raw === 'string') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`agent tool call "${toolName}" has invalid JSON arguments: ${reason}`);
    }
    if (!isRecord(parsed)) {
      throw new Error(`agent tool call "${toolName}" arguments must be a JSON object`);
    }
    return parsed;
  }
  if (isRecord(raw)) {
    return raw;
  }
  throw new Error(`agent tool call "${toolName}" arguments must be an object`);
}

function extractToolCalls(response: unknown): NormalizedEvalToolCall[] {
  if (!isRecord(response)) {
    return [];
  }
  const direct = Array.isArray(response.tool_calls) ? response.tool_calls : undefined;
  const additional =
    isRecord(response.additional_kwargs) && Array.isArray(response.additional_kwargs.tool_calls)
      ? response.additional_kwargs.tool_calls
      : undefined;
  const rawCalls = direct ?? additional ?? [];
  return rawCalls.map((entry, index) => {
    const call = isRecord(entry) ? entry : {};
    const fn = isRecord(call.function) ? call.function : {};
    let name = '';
    if (typeof call.name === 'string') {
      name = call.name;
    } else if (typeof fn.name === 'string') {
      name = fn.name;
    }
    if (!name) {
      throw new Error('agent model returned a tool call without a name');
    }
    const rawArgs = call.args !== undefined ? call.args : fn.arguments;
    const id =
      typeof call.id === 'string' && call.id.length > 0 ? call.id : `eval-tool-${index + 1}`;
    return { id, name, args: parseToolCallArgs(rawArgs, name) };
  });
}

function stringifyEvalToolResult(result: unknown): string {
  if (result == null) {
    return '';
  }
  if (typeof result === 'string') {
    return result;
  }
  if (Array.isArray(result) && result.length === 2) {
    return stringifyEvalToolResult(result[0]);
  }
  if (
    isRecord(result) &&
    result.content !== undefined &&
    (typeof (result as { _getType?: unknown })._getType === 'function' || 'tool_call_id' in result)
  ) {
    return stringifyEvalToolResult(result.content);
  }
  if (Array.isArray(result)) {
    const parts = result.map((part) => {
      if (typeof part === 'string') return part;
      if (isRecord(part) && typeof part.text === 'string') return part.text;
      return '';
    });
    if (parts.some((part) => part !== '')) {
      return parts.join('');
    }
  }
  try {
    return JSON.stringify(result) ?? String(result);
  } catch {
    return String(result);
  }
}

function raceWithTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  if (timeoutMs <= 0) {
    return Promise.reject(new Error(message));
  }
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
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

function hasConfiguredSubagents(agent: EvalAgentRecord): boolean {
  const raw = agent.subagents as unknown;
  if (!raw) {
    return false;
  }
  if (Array.isArray(raw)) {
    return raw.length > 0;
  }
  if (isRecord(raw)) {
    if (raw.enabled === false) {
      return false;
    }
    return (
      raw.enabled === true ||
      (Array.isArray(raw.agent_ids) && raw.agent_ids.length > 0) ||
      raw.allowSelf === true
    );
  }
  return false;
}

function formatMemoryContext(memories: unknown): string {
  if (!memories) {
    return '';
  }
  if (typeof memories === 'string') {
    return memories.trim();
  }
  if (!Array.isArray(memories)) {
    return '';
  }
  return memories
    .map((item) => {
      if (typeof item === 'string') {
        return item;
      }
      if (isRecord(item)) {
        if (typeof item.content === 'string') return item.content;
        if (typeof item.text === 'string') return item.text;
      }
      return '';
    })
    .filter((part) => part.trim() !== '')
    .join('\n');
}

function traceResult(result: unknown): string {
  return stringifyEvalToolResult(result).slice(0, 2000);
}

/**
 * Creates the agent/workflow transports for one eval request. Agents run on
 * their configured provider/model with their instructions as the system
 * message and, when the agent has configured tools, a bounded tool-calling
 * loop over the agent's loaded built-in/MCP tools. Skills, memory, HITL and
 * background/subagent capabilities go through optional injected hooks and
 * fail explicitly when configured but not wired. An agent with no provider
 * configured falls back to the deployment's Cloudflare text model; a configured
 * provider or toolset that cannot be resolved fails explicitly instead of
 * silently swapping models or faking tool results.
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
  const maxToolIterations =
    typeof deps.maxToolIterations === 'number' &&
    Number.isFinite(deps.maxToolIterations) &&
    deps.maxToolIterations >= 0
      ? Math.floor(deps.maxToolIterations)
      : DEFAULT_EVAL_MAX_TOOL_ITERATIONS;

  return {
    async invokeAgent({ agentId, input, includeTrace }) {
      const agent = await deps.db.getAgent({ id: agentId });
      if (!agent) {
        throw new Error(`agent not found: ${agentId}`);
      }
      const provider = typeof agent.provider === 'string' ? agent.provider.trim() : '';
      const model = typeof agent.model === 'string' ? agent.model.trim() : '';
      const instructions = typeof agent.instructions === 'string' ? agent.instructions : '';
      const configuredTools = Array.isArray(agent.tools)
        ? agent.tools.filter(
            (tool): tool is string => typeof tool === 'string' && tool.trim() !== '',
          )
        : [];
      const hasConfiguredTools = configuredTools.length > 0;
      const configuredSkills = Array.isArray(agent.skills)
        ? agent.skills.filter(
            (skill) =>
              (typeof skill === 'string' && skill.trim() !== '') ||
              (isRecord(skill) && typeof skill.name === 'string' && skill.name.trim() !== ''),
          )
        : [];
      const hasConfiguredSkills =
        agent.skills_enabled !== false &&
        (configuredSkills.length > 0 ||
          agent.skills_enabled === true ||
          agent.skills_scope === 'all');
      const wantsMemory = agent.memory === true;
      const hasSubagents = hasConfiguredSubagents(agent);
      const wantsBackground = agent.run_in_background === true;

      const loadCapabilities = async (
        signal: AbortSignal,
        deadline: number,
        timeoutMessage: string,
      ): Promise<{ parts: string[]; steps: EvalTraceStep[] }> => {
        const parts: string[] = [];
        const steps: EvalTraceStep[] = [];
        if (hasConfiguredSkills) {
          const loadAgentSkills = deps.loadAgentSkills;
          if (!loadAgentSkills) {
            throw new Error(
              `agent ${agentId} configures skills but skill loading is not wired for evals`,
            );
          }
          const started = now();
          let loadedSkills: Array<{ name: string; instructions: string }> | null = null;
          try {
            loadedSkills = await raceWithTimeout(
              Promise.resolve(loadAgentSkills({ req: deps.req, agentId, agent, signal })),
              deadline - now(),
              timeoutMessage,
            );
          } catch (error) {
            if (signal.aborted || (error instanceof Error && error.message === timeoutMessage)) {
              throw new Error(timeoutMessage);
            }
            const reason = error instanceof Error ? error.message : String(error);
            throw new Error(`agent skills are not available for agent ${agentId}: ${reason}`);
          }
          const skills = Array.isArray(loadedSkills) ? loadedSkills : [];
          if (skills.length === 0) {
            throw new Error(`agent ${agentId} configures skills but none are available`);
          }
          const durationMs = now() - started;
          for (const skill of skills) {
            if (skill && typeof skill.instructions === 'string' && skill.instructions.trim()) {
              parts.push(`Skill: ${skill.name || 'unnamed'}\n${skill.instructions}`);
            }
            steps.push({
              type: 'skill',
              name: skill?.name,
              durationMs,
            });
          }
        }
        if (wantsMemory) {
          const loadAgentMemories = deps.loadAgentMemories;
          if (!loadAgentMemories) {
            throw new Error(
              `agent ${agentId} has memory enabled but memory loading is not wired for evals`,
            );
          }
          const started = now();
          let memories: string | Array<{ content?: string; text?: string }> | null = null;
          try {
            memories = await raceWithTimeout(
              Promise.resolve(loadAgentMemories({ req: deps.req, agentId, agent, signal })),
              deadline - now(),
              timeoutMessage,
            );
          } catch (error) {
            if (signal.aborted || (error instanceof Error && error.message === timeoutMessage)) {
              throw new Error(timeoutMessage);
            }
            const reason = error instanceof Error ? error.message : String(error);
            throw new Error(`agent memories are not available for agent ${agentId}: ${reason}`);
          }
          const memoryText = formatMemoryContext(memories);
          if (memoryText) {
            parts.push(`Memory:\n${memoryText}`);
          }
          steps.push({
            type: 'memory',
            result: memoryText.slice(0, 2000),
            durationMs: now() - started,
          });
        }
        return { parts, steps };
      };

      if (hasSubagents || wantsBackground) {
        const runAgentGraph = deps.runAgentGraph;
        if (!runAgentGraph) {
          throw new Error(
            `agent ${agentId} requires graph execution (${hasSubagents ? 'subagents' : 'background tasks'}) but graph transport is not wired for evals`,
          );
        }
        const signal = AbortSignal.timeout(agentTimeoutMs);
        const timeoutMessage = `agent eval timed out after ${agentTimeoutMs}ms`;
        const started = now();
        let graph: { output: string; steps?: EvalTraceStep[] };
        try {
          graph = await raceWithTimeout(
            Promise.resolve(runAgentGraph({ req: deps.req, agentId, input, signal })),
            agentTimeoutMs,
            timeoutMessage,
          );
        } catch (error) {
          if (signal.aborted || (error instanceof Error && error.message === timeoutMessage)) {
            throw new Error(timeoutMessage);
          }
          throw error;
        }
        const steps = Array.isArray(graph.steps) && graph.steps.length > 0 ? graph.steps : [];
        return {
          output: graph.output,
          ...(includeTrace && steps.length > 0 ? { steps } : {}),
          ...(includeTrace ? { durationMs: now() - started } : {}),
        };
      }

      if (provider || model) {
        if (!provider || !model) {
          throw new Error(`agent ${agentId} is missing provider or model configuration`);
        }
        const signal = AbortSignal.timeout(agentTimeoutMs);
        const deadline = now() + agentTimeoutMs;
        const timeoutMessage = `agent eval timed out after ${agentTimeoutMs}ms`;
        const trace: EvalTraceStep[] = [];
        let loaded: EvalAgentToolset | null = null;
        try {
          const capability = await loadCapabilities(signal, deadline, timeoutMessage);
          const systemParts = capability.parts;
          trace.push(...capability.steps);

          if (hasConfiguredTools) {
            if (!deps.loadAgentTools) {
              throw new Error(
                `agent ${agentId} is configured with tools but tool execution is not wired for evals`,
              );
            }
            try {
              loaded = await raceWithTimeout(
                deps.loadAgentTools({
                  req: deps.req,
                  agentId,
                  agent,
                  provider,
                  model,
                  signal,
                }),
                deadline - now(),
                timeoutMessage,
              );
            } catch (error) {
              if (signal.aborted || (error instanceof Error && error.message === timeoutMessage)) {
                throw new Error(timeoutMessage);
              }
              const reason = error instanceof Error ? error.message : String(error);
              throw new Error(`agent tools are not available for agent ${agentId}: ${reason}`);
            }
            if (!loaded || !Array.isArray(loaded.tools) || loaded.tools.length === 0) {
              throw new Error(`agent ${agentId} is configured with tools but none are available`);
            }
          }

          let run: EvalModelRunner;
          try {
            ({ run } = await buildModel({
              req: deps.req,
              endpoint: provider,
              model,
              db: deps.db,
              ...(loaded ? { tools: loaded.tools } : {}),
            }));
          } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            throw new Error(`agent provider "${provider}" is not available: ${reason}`);
          }

          const systemMessages: BaseMessage[] = [];
          for (const part of systemParts) {
            systemMessages.push(new SystemMessage(part));
          }
          if (instructions.trim().length > 0) {
            systemMessages.push(new SystemMessage(instructions));
          }
          const messages: BaseMessage[] = [...systemMessages, new HumanMessage(input)];

          for (let iteration = 0; iteration <= maxToolIterations; iteration++) {
            let response: unknown;
            const modelStarted = now();
            try {
              response = await raceWithTimeout(
                run.invoke(messages, { signal }),
                deadline - now(),
                timeoutMessage,
              );
            } catch (error) {
              if (signal.aborted || (error instanceof Error && error.message === timeoutMessage)) {
                throw new Error(timeoutMessage);
              }
              throw error;
            }
            trace.push({ type: 'model', iteration, durationMs: now() - modelStarted });

            const toolCalls = extractToolCalls(response);
            if (toolCalls.length === 0) {
              return {
                output: extractEvalOutput(response),
                ...(includeTrace && trace.length > 0 ? { steps: trace } : {}),
              };
            }
            const isBackgroundCall = (call: NormalizedEvalToolCall) =>
              /background/i.test(call.name) ||
              (isRecord(call.args) && call.args.run_in_background === true);
            const virtualTool = (call: NormalizedEvalToolCall) =>
              (/^ask_user/i.test(call.name) &&
                (Boolean(deps.resolveHitl) || agent.ask_user_question === true)) ||
              (isBackgroundCall(call) && Boolean(deps.runBackgroundTask));
            if (!loaded && !toolCalls.every((call) => virtualTool(call))) {
              throw new Error(
                `agent model requested tool "${toolCalls[0].name}" but no tools are available`,
              );
            }
            if (iteration === maxToolIterations) {
              throw new Error(`agent exceeded maximum tool iterations (${maxToolIterations})`);
            }

            const isMessageLike =
              isRecord(response) &&
              typeof (response as { _getType?: unknown })._getType === 'function';
            messages.push(
              isMessageLike
                ? (response as BaseMessage)
                : new AIMessage({
                    content: extractEvalOutput(response),
                    tool_calls: toolCalls.map((call) => ({
                      id: call.id,
                      name: call.name,
                      args: call.args,
                    })),
                  }),
            );

            for (const call of toolCalls) {
              const toolStarted = now();
              const isHitlTool = /^ask_user/i.test(call.name);
              const isBackgroundTool = isBackgroundCall(call);
              const resolveHitl = deps.resolveHitl;
              const runBackgroundTask = deps.runBackgroundTask;
              if (isHitlTool && !resolveHitl && agent.ask_user_question === true) {
                throw new Error(
                  `agent ${agentId} requested human input via "${call.name}" but HITL resolution is not wired for evals`,
                );
              }
              let result: unknown;
              try {
                if (isHitlTool && resolveHitl) {
                  const hitl = await raceWithTimeout(
                    Promise.resolve(
                      resolveHitl({
                        req: deps.req,
                        agentId,
                        toolName: call.name,
                        args: call.args,
                        signal,
                      }),
                    ),
                    deadline - now(),
                    timeoutMessage,
                  );
                  result = hitl?.answer ?? JSON.stringify({ approved: hitl?.approved ?? false });
                  trace.push({
                    type: 'hitl',
                    name: call.name,
                    args: call.args,
                    result: traceResult(result),
                    durationMs: now() - toolStarted,
                    iteration,
                  });
                } else if (isBackgroundTool && runBackgroundTask) {
                  result = await raceWithTimeout(
                    Promise.resolve(
                      runBackgroundTask({
                        req: deps.req,
                        agentId,
                        toolName: call.name,
                        args: call.args,
                        signal,
                      }),
                    ),
                    deadline - now(),
                    timeoutMessage,
                  );
                  trace.push({
                    type: 'background',
                    name: call.name,
                    args: call.args,
                    result: traceResult(result),
                    durationMs: now() - toolStarted,
                    iteration,
                  });
                } else {
                  if (!loaded) {
                    throw new Error(`tool "${call.name}" is not available`);
                  }
                  result = await raceWithTimeout(
                    Promise.resolve(
                      loaded.execute({
                        id: call.id,
                        name: call.name,
                        args: call.args,
                        signal,
                      }),
                    ),
                    deadline - now(),
                    timeoutMessage,
                  );
                  trace.push({
                    type: 'tool',
                    name: call.name,
                    args: call.args,
                    result: traceResult(result),
                    durationMs: now() - toolStarted,
                    iteration,
                  });
                }
              } catch (error) {
                if (
                  signal.aborted ||
                  (error instanceof Error && error.message === timeoutMessage)
                ) {
                  throw new Error(timeoutMessage);
                }
                const reason = error instanceof Error ? error.message : String(error);
                throw new Error(`agent tool "${call.name}" failed: ${reason}`);
              }
              messages.push(
                new ToolMessage({
                  content: stringifyEvalToolResult(result),
                  tool_call_id: call.id,
                  name: call.name,
                }),
              );
            }
          }
          throw new Error(`agent exceeded maximum tool iterations (${maxToolIterations})`);
        } finally {
          if (loaded?.dispose) {
            try {
              await loaded.dispose();
            } catch (error) {
              logger.warn('[evals] Failed to dispose agent tools after eval invocation', error);
            }
          }
        }
      }

      if (hasConfiguredTools) {
        throw new Error(
          `agent ${agentId} is configured with tools but has no provider or model configured`,
        );
      }

      const fallbackSignal = AbortSignal.timeout(agentTimeoutMs);
      const fallbackDeadline = now() + agentTimeoutMs;
      const fallbackTimeoutMessage = `agent eval timed out after ${agentTimeoutMs}ms`;
      const capability = await loadCapabilities(
        fallbackSignal,
        fallbackDeadline,
        fallbackTimeoutMessage,
      );
      const systemText = [...capability.parts, instructions].filter((part) => part.trim() !== '');
      const started = now();
      const output = await callCloudflareEvalModel(
        { system: systemText.length > 0 ? systemText.join('\n\n') : undefined, input },
        { env, fetchImpl: deps.fetchImpl, timeoutMs: agentTimeoutMs },
      );
      return {
        output,
        ...(includeTrace && capability.steps.length > 0
          ? { steps: capability.steps, durationMs: now() - started }
          : {}),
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
