import React, { useRef } from 'react';
import { Link } from 'lucide-react';
import { Pin, PinOff } from 'lucide';
import { useQueryClient } from '@tanstack/react-query';
import {
  OGDialog,
  OGDialogContent,
  Button,
  MorphIcon,
  TooltipAnchor,
  useToastContext,
} from '@librechat/client';
import {
  QueryKeys,
  Constants,
  EModelEndpoint,
  PermissionBits,
  LocalStorageKeys,
  AgentListResponse,
} from 'librechat-data-provider';
import type t from 'librechat-data-provider';
import { renderAgentAvatar, clearMessagesCache, specDisplayFieldReset } from '~/utils';
import { useLocalize, useDefaultConvo, useFavorites } from '~/hooks';
import { useChatContext } from '~/Providers';

interface SupportContact {
  name?: string;
  email?: string;
}

interface AgentWithSupport extends t.Agent {
  support_contact?: SupportContact;
}
interface AgentDetailProps {
  agent: AgentWithSupport; // The agent data to display
  isOpen: boolean; // Whether the detail dialog is open
  onClose: () => void; // Callback when dialog is closed
}

/**
 * Dialog for displaying agent details
 */
const AgentDetail: React.FC<AgentDetailProps> = ({ agent, isOpen, onClose }) => {
  const localize = useLocalize();
  const queryClient = useQueryClient();
  const { showToast } = useToastContext();
  const dialogRef = useRef<HTMLDivElement>(null);
  const getDefaultConversation = useDefaultConvo();
  const { conversation, newConversation } = useChatContext();
  const { isFavoriteAgent, toggleFavoriteAgent } = useFavorites();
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

  /**
   * Format contact information with mailto links when appropriate
   */
  const formatContact = () => {
    if (!agent?.support_contact) return null;

    const { name, email } = agent.support_contact;

    if (name && email) {
      return (
        <a href={`mailto:${email}`} className="text-text-primary hover:underline">
          {name}
        </a>
      );
    }

    if (email) {
      return (
        <a href={`mailto:${email}`} className="text-text-primary hover:underline">
          {email}
        </a>
      );
    }

    if (name) {
      return <span>{name}</span>;
    }

    return null;
  };

  return (
    <OGDialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <OGDialogContent
        ref={dialogRef}
        className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-lg overflow-y-auto rounded-2xl border border-border-light bg-surface-dialog p-0 shadow-xl"
      >
        {/* Header */}
        <div className="flex flex-col items-center gap-3 border-b border-border-light bg-surface-secondary/60 px-5 pb-5 pt-7 text-center sm:px-6">
          <div className="overflow-hidden rounded-full ring-2 ring-border-light">
            {renderAgentAvatar(agent, { size: 'xl' })}
          </div>
          <div className="min-w-0">
            <h2 className="break-words text-xl font-semibold tracking-tight text-text-primary sm:text-2xl">
              {agent?.name || localize('com_agents_loading')}
            </h2>
            {/* Contact info */}
            {agent?.support_contact && formatContact() && (
              <div className="mt-1 text-center text-sm text-text-secondary">
                {localize('com_agents_contact')}: {formatContact()}
              </div>
            )}
          </div>
        </div>

        {/* Agent description */}
        <div className="px-5 py-5 sm:px-6">
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-text-primary sm:text-base">
            {agent?.description}
          </p>
        </div>

        {/* Action bar */}
        <div className="sticky bottom-0 flex items-center justify-center gap-2 border-t border-border-light bg-surface-dialog px-5 py-3 sm:px-6">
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
            className="w-full max-w-xs"
            onClick={handleStartChat}
            disabled={!agent}
          >
            {localize('com_agents_start_chat')}
          </Button>
        </div>
      </OGDialogContent>
    </OGDialog>
  );
};

export default AgentDetail;
