import { logger } from '@librechat/data-schemas';
import { EModelEndpoint } from 'librechat-data-provider';
import { HumanMessage, initializeModel, Providers, SystemMessage } from '@librechat/agents';
import type { AppConfig, IUser } from '@librechat/data-schemas';
import type { ClientOptions } from '@librechat/agents';
import type { EndpointDbMethods } from '~/types';
import type { DailyBriefData } from './brief';
import { getProviderConfig } from '~/endpoints/config/providers';
import { resolveLatestEndpointModel } from '../rewrite';
import { omitTitleOptions } from '~/agents/client';
import { buildBriefSummaryPrompt } from './brief';

export const TASKS_BRIEF_LLM_TIMEOUT_MS = 45_000;

export interface TaskBriefLlmDeps {
  getAppConfig: (userId: string) => Promise<AppConfig | undefined>;
  getUser: (userId: string) => Promise<IUser | null>;
  db: EndpointDbMethods & {
    getRecentConversations: (
      userId: string,
      options: { limit: number },
    ) => Promise<{
      conversations: Array<{ endpoint?: string; model?: string; agent_id?: string }>;
    }>;
    getAgent?: (searchParameter: {
      id: string;
    }) => Promise<{ provider?: string; model?: string } | null>;
  };
  timeoutMs?: number;
}

function extractText(response: unknown): string {
  const content = (response as { content?: unknown })?.content;
  if (typeof content === 'string') {
    return content.trim();
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') {
          return part;
        }
        const text = (part as { text?: unknown })?.text;
        return typeof text === 'string' ? text : '';
      })
      .join('')
      .trim();
  }
  return '';
}

/**
 * Request-free LLM summarizer for the daily brief, reusing the same provider
 * resolution and one-shot model path as rewrite/title generation. Any failure
 * returns null so the caller falls back to the deterministic brief.
 */
export function createTaskBriefLlmSummarizer(
  deps: TaskBriefLlmDeps,
): (userId: string, data: DailyBriefData) => Promise<string | null> {
  return async (userId, data) => {
    try {
      const [user, appConfig] = await Promise.all([
        deps.getUser(userId),
        deps.getAppConfig(userId).catch(() => undefined),
      ]);
      if (user == null) {
        return null;
      }
      const latest = await resolveLatestEndpointModel(
        deps.db.getRecentConversations,
        userId,
        deps.db.getAgent,
      );
      if (latest == null) {
        return null;
      }
      const providerConfig = getProviderConfig({ provider: latest.endpoint, appConfig });
      const options = await providerConfig.getOptions({
        runtime: { appConfig, user, requestBody: {} },
        endpoint: latest.endpoint,
        model_parameters: { model: latest.model },
        db: deps.db,
      });

      let provider = (options.provider ?? providerConfig.overrideProvider) as Providers;
      const llmConfig = options.llmConfig as Record<string, unknown> | undefined;
      if (
        latest.endpoint === EModelEndpoint.azureOpenAI &&
        llmConfig?.azureOpenAIApiInstanceName == null
      ) {
        provider = Providers.OPENAI;
      } else if (latest.endpoint === EModelEndpoint.azureOpenAI && provider !== Providers.AZURE) {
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
      ) as ClientOptions & { clientOptions?: Record<string, unknown>; configuration?: unknown };
      if (clientOptionsCarrier != null) {
        clientOptions.clientOptions = clientOptionsCarrier;
      }
      if (options.configOptions != null) {
        clientOptions.configuration = options.configOptions;
      }
      clientOptions.streaming = false;

      const model = initializeModel({ provider, clientOptions }) as {
        invoke: (input: unknown, config?: unknown) => Promise<unknown>;
      };
      const prompt = buildBriefSummaryPrompt(data);
      const response = await model.invoke(
        [new SystemMessage(prompt.system), new HumanMessage(prompt.user)],
        { signal: AbortSignal.timeout(deps.timeoutMs ?? TASKS_BRIEF_LLM_TIMEOUT_MS) },
      );
      const output = extractText(response);
      return output.length > 0 ? output : null;
    } catch (error) {
      logger.warn(
        '[tasks] daily brief summarizer unavailable:',
        (error as Error)?.message ?? error,
      );
      return null;
    }
  };
}
