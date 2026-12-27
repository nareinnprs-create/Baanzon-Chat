import { useMemo, useCallback } from 'react';
import { useAtomValue } from 'jotai';
import { EModelEndpoint, Constants, getChatFirstRolePreset } from 'librechat-data-provider';
import {
  useGetAssistantDocsQuery,
  useGetEndpointsQuery,
  useGetStartupConfig,
} from '~/data-provider';
import { useChatContext, useAgentsMapContext, useAssistantsMapContext } from '~/Providers';
import { getIconEndpoint, getEntity, getModelSpec } from '~/utils';
import { localizeOrFallback } from '~/components/ChatFirst/utils';
import { chatFirstRoleAtom } from '~/components/ChatFirst/state';
import { useLocalize, useSubmitMessage } from '~/hooks';

const ConversationStarters = () => {
  const { conversation } = useChatContext();
  const agentsMap = useAgentsMapContext();
  const assistantMap = useAssistantsMapContext();
  const localize = useLocalize();
  const chatFirstRole = useAtomValue(chatFirstRoleAtom);
  const { data: endpointsConfig } = useGetEndpointsQuery();
  const { data: startupConfig } = useGetStartupConfig();

  const endpointType = useMemo(() => {
    let ep = conversation?.endpoint ?? '';
    if (ep === EModelEndpoint.azureOpenAI) {
      ep = EModelEndpoint.openAI;
    }
    return getIconEndpoint({
      endpointsConfig,
      iconURL: conversation?.iconURL,
      endpoint: ep,
    });
  }, [conversation?.endpoint, conversation?.iconURL, endpointsConfig]);

  const { data: documentsMap = new Map() } = useGetAssistantDocsQuery(endpointType, {
    select: (data) => new Map(data.map((dbA) => [dbA.assistant_id, dbA])),
  });

  const { entity, isAgent } = getEntity({
    endpoint: endpointType,
    agentsMap,
    assistantMap,
    agent_id: conversation?.agent_id,
    assistant_id: conversation?.assistant_id,
  });

  const modelSpec = useMemo(
    () => getModelSpec({ specName: conversation?.spec, startupConfig }),
    [conversation?.spec, startupConfig],
  );

  const rolePreset = chatFirstRole != null ? getChatFirstRolePreset(chatFirstRole) : undefined;

  const conversation_starters = useMemo(() => {
    if (entity?.conversation_starters?.length) {
      return entity.conversation_starters;
    }

    if (modelSpec?.conversation_starters?.length) {
      return modelSpec.conversation_starters;
    }

    if (isAgent) {
      return [];
    }

    const configured = documentsMap.get(entity?.id ?? '')?.conversation_starters ?? [];
    if (configured.length > 0) {
      return configured;
    }

    if (rolePreset != null) {
      return rolePreset.starterPrompts.map((starter) =>
        localizeOrFallback(localize, starter.key, starter.fallback),
      );
    }

    /**
     * Nothing configured: three defaults, in the interface language, so a first
     * chat is never a blank composer with no example of what this product does.
     */
    return [
      localize('com_ui_starter_1'),
      localize('com_ui_starter_2'),
      localize('com_ui_starter_3'),
    ];
  }, [documentsMap, entity, isAgent, localize, modelSpec, rolePreset]);

  const roleHome =
    rolePreset != null
      ? {
          titleKey: rolePreset.titleKey,
          fallbackTitle: rolePreset.fallbackTitle,
          descriptionKey: rolePreset.descriptionKey,
          fallbackDescription: rolePreset.fallbackDescription,
          workspacePath: rolePreset.workspacePath,
        }
      : undefined;

  const { submitMessage } = useSubmitMessage();
  const sendConversationStarter = useCallback(
    (text: string) => submitMessage({ text }),
    [submitMessage],
  );

  if (!conversation_starters.length) {
    return null;
  }

  return (
    <div
      data-testid="conversation-starters"
      data-role={chatFirstRole ?? 'default'}
      className="mb-2 mt-2 flex w-full flex-nowrap items-stretch justify-start gap-2 overflow-x-auto px-4 pb-1 sm:mb-8 sm:flex-wrap sm:justify-center sm:overflow-visible sm:pb-0"
    >
      {roleHome != null && (
        <div data-testid="conversation-starters-role-home" className="mb-1 w-full text-center">
          <h2 className="text-base font-semibold text-text-primary">
            {localizeOrFallback(localize, roleHome.titleKey, roleHome.fallbackTitle)}
          </h2>
          <p className="mt-0.5 text-xs text-text-secondary">
            {localizeOrFallback(localize, roleHome.descriptionKey, roleHome.fallbackDescription)}
          </p>
          <a
            href={roleHome.workspacePath}
            className="mt-1 inline-block text-xs font-medium text-text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          >
            {localizeOrFallback(localize, 'com_ui_open', 'Open')}{' '}
            {localizeOrFallback(localize, roleHome.titleKey, roleHome.fallbackTitle)}
          </a>
        </div>
      )}
      {conversation_starters
        .slice(0, Constants.MAX_CONVO_STARTERS)
        .map((text: string, index: number) => (
          <button
            key={index}
            type="button"
            data-testid={`conversation-starter-${index}`}
            onClick={() => sendConversationStarter(text)}
            style={{ animationDelay: `${index * 75}ms`, animationFillMode: 'backwards' }}
            className="flex min-h-11 max-w-[16rem] shrink-0 cursor-pointer items-center justify-center rounded-2xl border border-border-medium bg-surface-secondary px-4 py-2.5 text-center text-sm text-text-secondary shadow-sm transition-colors duration-200 fade-in hover:border-border-heavy hover:bg-surface-tertiary hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
          >
            <span className="line-clamp-2 text-balance break-words">{text}</span>
          </button>
        ))}
    </div>
  );
};

export default ConversationStarters;
