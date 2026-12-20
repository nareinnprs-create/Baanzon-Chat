import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pin, PinOff } from 'lucide';
import { useQueryClient } from '@tanstack/react-query';
import { Ban, Flag, Link, MessageSquare, ThumbsDown, ThumbsUp, Wrench } from 'lucide-react';
import {
  Button,
  MorphIcon,
  TooltipAnchor,
  OGDialogContent,
  useToastContext,
} from '@librechat/client';
import {
  QueryKeys,
  Constants,
  EModelEndpoint,
  PermissionBits,
  LocalStorageKeys,
  AgentListResponse,
  dataService,
} from 'librechat-data-provider';
import type { AgentRatingSummary } from 'librechat-data-provider';
import type t from 'librechat-data-provider';
import type { TranslationKeys } from '~/hooks';
import { renderAgentAvatar, clearMessagesCache, specDisplayFieldReset } from '~/utils';
import { ReportContentDialog } from '~/components/Feedback/ReportContentDialog';
import { useLocalize, useDefaultConvo, useFavorites } from '~/hooks';
import { useChatContext } from '~/Providers';
import AgentContact from './AgentContact';

interface AgentDetailContentProps {
  agent: t.Agent;
}

/**
 * Dialog content for displaying agent details
 * Used inside OGDialog with OGDialogTrigger for proper focus management
 */
const AgentDetailContent: React.FC<AgentDetailContentProps> = ({ agent }) => {
  const localize = useLocalize();
  const queryClient = useQueryClient();
  const { showToast } = useToastContext();
  const getDefaultConversation = useDefaultConvo();
  const { conversation, newConversation } = useChatContext();
  const { isFavoriteAgent, toggleFavoriteAgent } = useFavorites();
  const [rating, setRating] = useState<AgentRatingSummary | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [blockLoading, setBlockLoading] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const agentId = agent?.id;

  useEffect(() => {
    let cancelled = false;
    if (!agentId || typeof dataService?.getAgentRating !== 'function') {
      setRating(null);
      return;
    }
    dataService
      .getAgentRating(agentId)
      .then((summary) => {
        if (!cancelled) {
          setRating(summary);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [agentId]);

  useEffect(() => {
    let cancelled = false;
    if (!agentId || typeof dataService?.getBlockedAgents !== 'function') {
      setBlocked(false);
      return;
    }
    dataService
      .getBlockedAgents()
      .then(({ agentIds }) => {
        if (!cancelled) {
          setBlocked(Array.isArray(agentIds) && agentIds.includes(agentId));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [agentId]);

  const handleToggleBlock = useCallback(async () => {
    if (!agentId || blockLoading || typeof dataService?.blockAgent !== 'function') {
      return;
    }
    setBlockLoading(true);
    try {
      const result = await dataService.blockAgent(agentId, !blocked);
      setBlocked(result.blocked);
      if (QueryKeys.marketplaceAgents != null) {
        queryClient.invalidateQueries([QueryKeys.marketplaceAgents]);
      }
      showToast({
        message: localize(
          (result.blocked
            ? 'com_ui_report_agent_block_success'
            : 'com_ui_report_agent_unblock_success') as TranslationKeys,
        ),
        status: 'success',
      });
    } catch {
      showToast({
        message: localize('com_ui_report_agent_block_error' as TranslationKeys),
        status: 'error',
      });
    } finally {
      setBlockLoading(false);
    }
  }, [agentId, blocked, blockLoading, localize, queryClient, showToast]);

  const handleRate = useCallback(
    async (value: 1 | -1) => {
      if (!agentId) {
        return;
      }
      const next = rating?.mine === value ? 0 : value;
      try {
        setRating(await dataService.rateAgent(agentId, next));
      } catch {
        /** A failed rating is silent; the buttons stay usable. */
      }
    },
    [agentId, rating?.mine],
  );
  const isFavorite = isFavoriteAgent(agent?.id);

  const handleFavoriteClick = () => {
    if (agent) {
      toggleFavoriteAgent(agent.id);
    }
  };

  /**
   * Navigate to chat with the selected agent
   */
  const handleStartChat = () => {
    if (agent) {
      const keys = [QueryKeys.agents, { requiredPermission: PermissionBits.EDIT }];
      const listResp = queryClient.getQueryData<AgentListResponse>(keys);
      if (listResp != null) {
        if (!listResp.data.some((a) => a.id === agent.id)) {
          const currentAgents = [agent, ...JSON.parse(JSON.stringify(listResp.data))];
          queryClient.setQueryData<AgentListResponse>(keys, { ...listResp, data: currentAgents });
        }
      }

      localStorage.setItem(`${LocalStorageKeys.AGENT_ID_PREFIX}0`, agent.id);

      clearMessagesCache(queryClient, conversation?.conversationId);
      queryClient.invalidateQueries([QueryKeys.messages]);

      /** Template with agent configuration */
      const template = {
        conversationId: Constants.NEW_CONVO as string,
        endpoint: EModelEndpoint.agents,
        agent_id: agent.id,
        title: localize('com_agents_chat_with', { name: agent.name || localize('com_ui_agent') }),
        ...specDisplayFieldReset,
      };

      const currentConvo = getDefaultConversation({
        conversation: { ...(conversation ?? {}), ...template },
        preset: template,
      });

      newConversation({
        template: currentConvo,
        preset: template,
      });
    }
  };

  /**
   * Copy the agent's shareable link to clipboard
   */
  const handleCopyLink = () => {
    const baseUrl = new URL(window.location.origin);
    const chatUrl = `${baseUrl.origin}/c/new?agent_id=${agent.id}`;
    navigator.clipboard
      .writeText(chatUrl)
      .then(() => {
        showToast({
          message: localize('com_agents_link_copied'),
        });
      })
      .catch(() => {
        showToast({
          message: localize('com_agents_link_copy_failed'),
        });
      });
  };

  const capabilities = useMemo(() => {
    const tools = Array.isArray(agent?.tools) ? agent.tools.filter(Boolean) : [];
    return {
      model: agent?.model ?? '',
      tools,
    };
  }, [agent?.model, agent?.tools]);

  const hasRating = rating != null && rating.up + rating.down > 0;

  return (
    <OGDialogContent className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-lg overflow-y-auto rounded-2xl border border-border-light bg-surface-dialog p-0 shadow-xl">
      <div className="flex flex-col">
        {/* Header */}
        <div className="flex flex-col items-center gap-3 border-b border-border-light bg-surface-secondary/60 px-5 pb-5 pt-7 text-center sm:px-6">
          <div className="overflow-hidden rounded-full ring-2 ring-border-light">
            {renderAgentAvatar(agent, { size: 'xl' })}
          </div>
          <div className="min-w-0">
            <h2 className="break-words text-xl font-semibold tracking-tight text-text-primary sm:text-2xl">
              {agent?.name || localize('com_agents_loading')}
            </h2>
            <AgentContact agent={agent} className="mt-1 justify-center text-center text-sm" />
          </div>
        </div>

        <div className="flex flex-col gap-4 px-5 py-5 sm:px-6">
          {/* Description */}
          {agent?.description && (
            <section aria-label={localize('com_ui_description')}>
              <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                {localize('com_ui_description')}
              </h3>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-text-primary">
                {agent.description}
              </p>
            </section>
          )}

          {/* Capabilities */}
          {(capabilities.model || capabilities.tools.length > 0) && (
            <section aria-label={localize('com_assistants_capabilities')}>
              <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                {localize('com_assistants_capabilities')}
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {capabilities.model && (
                  <span className="inline-flex items-center rounded-full border border-border-light bg-surface-secondary px-2.5 py-1 text-xs text-text-primary">
                    {capabilities.model}
                  </span>
                )}
                {capabilities.tools.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border-light bg-surface-secondary px-2.5 py-1 text-xs text-text-primary">
                    <Wrench className="size-3" aria-hidden="true" />
                    {localize('com_ui_tools_count', { count: capabilities.tools.length })}
                  </span>
                )}
              </div>
            </section>
          )}

          {/* Ratings */}
          {agentId != null && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border-light bg-surface-secondary/50 px-3 py-2 text-xs text-text-secondary"
              data-testid="agent-rating"
            >
              <span className="font-medium text-text-primary">
                {localize('com_ui_agent_rate_up')}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label={localize('com_ui_agent_rate_up')}
                  aria-pressed={rating?.mine === 1}
                  onClick={() => void handleRate(1)}
                  data-testid="agent-rate-up"
                >
                  <ThumbsUp
                    className={rating?.mine === 1 ? 'size-3.5 text-text-primary' : 'size-3.5'}
                    aria-hidden="true"
                  />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label={localize('com_ui_agent_rate_down')}
                  aria-pressed={rating?.mine === -1}
                  onClick={() => void handleRate(-1)}
                  data-testid="agent-rate-down"
                >
                  <ThumbsDown
                    className={rating?.mine === -1 ? 'size-3.5 text-text-primary' : 'size-3.5'}
                    aria-hidden="true"
                  />
                </Button>
                {hasRating && rating != null && (
                  <span className="ml-1">
                    {localize('com_ui_agent_helpful', {
                      0: Math.round(rating.average * 100),
                      1: rating.up + rating.down,
                    })}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Report and block actions */}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => setReportOpen(true)}
              aria-label={localize('com_ui_report_content' as TranslationKeys)}
              data-testid="agent-report-button"
            >
              <Flag className="size-3.5" aria-hidden="true" />
              {localize('com_ui_report_content' as TranslationKeys)}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => void handleToggleBlock()}
              disabled={!agentId || blockLoading}
              aria-pressed={blocked}
              data-testid="agent-block-button"
            >
              <Ban className="size-3.5" aria-hidden="true" />
              {blocked
                ? localize('com_ui_report_agent_unblock' as TranslationKeys)
                : localize('com_ui_report_agent_block' as TranslationKeys)}
            </Button>
          </div>
          {blocked && (
            <p
              className="rounded-lg border border-status-warning-border bg-status-warning-subtle px-3 py-2 text-xs text-status-warning"
              data-testid="agent-blocked-notice"
              role="status"
            >
              {localize('com_ui_report_agent_blocked' as TranslationKeys)}
            </p>
          )}
          {reportOpen && (
            <ReportContentDialog
              open={reportOpen}
              onOpenChange={setReportOpen}
              targetType="agent"
              targetId={agentId}
              contentSnapshot={[agent?.name, agent?.description].filter(Boolean).join('\n')}
            />
          )}
        </div>

        {/* Action bar */}
        <div className="sticky bottom-0 flex items-center gap-2 border-t border-border-light bg-surface-dialog px-5 py-3 sm:px-6">
          <TooltipAnchor
            description={isFavorite ? localize('com_ui_unpin') : localize('com_ui_pin')}
            render={
              <Button
                variant="outline"
                size="icon"
                className="shrink-0"
                onClick={handleFavoriteClick}
                aria-label={isFavorite ? localize('com_ui_unpin') : localize('com_ui_pin')}
              >
                <MorphIcon icon={isFavorite ? PinOff : Pin} className="h-4 w-4" />
              </Button>
            }
          />
          <TooltipAnchor
            description={localize('com_agents_copy_link')}
            render={
              <Button
                variant="outline"
                size="icon"
                className="shrink-0"
                onClick={handleCopyLink}
                aria-label={localize('com_agents_copy_link')}
              >
                <Link className="h-4 w-4" aria-hidden="true" />
              </Button>
            }
          />
          <Button
            variant="submit"
            className="min-w-0 flex-1 gap-1.5"
            onClick={handleStartChat}
            disabled={!agent || blocked}
          >
            <MessageSquare className="size-4 shrink-0" aria-hidden="true" />
            {localize('com_agents_start_chat')}
          </Button>
        </div>
      </div>
    </OGDialogContent>
  );
};

export default AgentDetailContent;
