import React, { useState, useMemo, useRef, memo, useCallback } from 'react';
import { Copy, Check } from 'lucide';
import { useRecoilState } from 'recoil';
import * as Ariakit from '@ariakit/react';
import { getTagByKey } from 'librechat-data-provider';
import { Flag, GitFork, MoreHorizontal } from 'lucide-react';
import {
  Button,
  EditIcon,
  MorphIcon,
  ContinueIcon,
  TooltipAnchor,
  RegenerateIcon,
  ThumbUpIcon,
  ThumbDownIcon,
} from '@librechat/client';
import type { TConversation, TMessage, TFeedback } from 'librechat-data-provider';
import { ReportContentDialog } from '~/components/Feedback/ReportContentDialog';
import { useGenerationsByLatest, useLocalize, TranslationKeys } from '~/hooks';
import { hoverButtonClasses } from './styles';
import MessageAudio from './MessageAudio';
import { useForkMessage } from './Fork';
import Feedback from './Feedback';
import { cn } from '~/utils';
import store from '~/store';

type THoverButtons = {
  isEditing: boolean;
  enterEdit: (cancel?: boolean) => void;
  copyToClipboard: (setIsCopied: React.Dispatch<React.SetStateAction<boolean>>) => void;
  getCanCopy: () => boolean;
  conversation: TConversation | null;
  isSubmitting: boolean;
  message: TMessage;
  regenerate: () => void;
  handleContinue: (e: React.MouseEvent<HTMLButtonElement>) => void;
  latestMessageId?: string;
  isLast: boolean;
  index: number;
  handleFeedback?: ({ feedback }: { feedback: TFeedback | undefined }) => void;
};

type HoverButtonProps = {
  id?: string;
  onClick: (e?: React.MouseEvent<HTMLButtonElement>) => void;
  title: string;
  icon: React.ReactNode;
  isActive?: boolean;
  isLast?: boolean;
  className?: string;
  buttonStyle?: string;
  dataTestId?: string;
  disabled?: boolean;
};

type ReadAloudButton = {
  onClick: (e?: React.MouseEvent<HTMLButtonElement>) => void;
  title: string;
  icon: React.ReactNode;
  isActive?: boolean;
  isDisabled?: boolean;
};

const extractMessageContent = (message: TMessage): string => {
  if (typeof message.content === 'string') {
    return message.content;
  }

  if (Array.isArray(message.content)) {
    return message.content
      .map((part) => {
        if (part == null) {
          return '';
        }
        if (typeof part === 'string') {
          return part;
        }
        if ('text' in part) {
          return part.text || '';
        }
        if ('think' in part) {
          const think = part.think;
          if (typeof think === 'string') {
            return think;
          }
          return think && 'text' in think ? think.text || '' : '';
        }
        return '';
      })
      .join('');
  }

  return message.text || '';
};

const HoverButton = memo(
  ({
    id,
    onClick,
    title,
    icon,
    isActive = false,
    isLast = false,
    className = '',
    dataTestId,
    disabled = false,
  }: HoverButtonProps) => {
    const buttonStyle = hoverButtonClasses({ isActive, isLast, className });

    return (
      <TooltipAnchor
        description={title}
        render={
          <Button
            variant="ghost"
            size="icon"
            id={id}
            data-testid={dataTestId}
            aria-label={title}
            className={buttonStyle}
            onClick={onClick}
            disabled={disabled}
          >
            {icon}
          </Button>
        }
      />
    );
  },
);

HoverButton.displayName = 'HoverButton';

type ActionMenuItemProps = {
  icon: React.ReactNode;
  label: string;
  onClick: (e: React.MouseEvent<HTMLElement>) => void;
  testId?: string;
  disabled?: boolean;
  danger?: boolean;
};

const ActionMenuItem = memo(
  ({ icon, label, onClick, testId, disabled = false, danger = false }: ActionMenuItemProps) => (
    <Ariakit.MenuItem
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm outline-none transition-colors',
        'hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary data-[active-item]:bg-surface-hover',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
        '[@media(pointer:coarse)]:min-h-11',
        danger ? 'text-text-destructive' : 'text-text-primary',
      )}
    >
      <span
        className={cn(
          'flex size-4 shrink-0 items-center justify-center',
          danger ? 'text-text-destructive' : 'text-text-secondary',
        )}
        aria-hidden="true"
      >
        {icon}
      </span>
      <span className="min-w-0 truncate">{label}</span>
    </Ariakit.MenuItem>
  ),
);

ActionMenuItem.displayName = 'ActionMenuItem';

/** Reads the TTS handler captured by MessageAudio when the menu opens, since
 *  the menu content mounts lazily and the parent's render predates TTS setup. */
const ReadAloudMenuItem = memo(function ReadAloudMenuItem({
  readAloudRef,
}: {
  readAloudRef: React.MutableRefObject<ReadAloudButton | null>;
}) {
  const readAloud = readAloudRef.current;
  if (readAloud == null) {
    return null;
  }
  return (
    <ActionMenuItem
      icon={readAloud.icon}
      label={readAloud.title}
      onClick={(e) => readAloud.onClick(e as React.MouseEvent<HTMLButtonElement>)}
      testId="read-aloud-menuitem"
      disabled={readAloud.isDisabled}
    />
  );
});

const HoverButtons = ({
  index,
  isEditing,
  enterEdit,
  copyToClipboard,
  getCanCopy,
  conversation,
  isSubmitting,
  message,
  regenerate,
  handleContinue,
  latestMessageId,
  isLast,
  handleFeedback,
}: THoverButtons) => {
  const localize = useLocalize();
  const [isCopied, setIsCopied] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [TextToSpeech] = useRecoilState<boolean>(store.textToSpeech);
  const readAloudRef = useRef<ReadAloudButton | null>(null);
  const menuStore = Ariakit.useMenuStore({ placement: 'top-start' });
  const isMenuOpen = Ariakit.useStoreState(menuStore, 'open');

  const endpoint = useMemo(() => {
    if (!conversation) {
      return '';
    }
    return conversation.endpointType ?? conversation.endpoint;
  }, [conversation]);

  const generationCapabilities = useGenerationsByLatest({
    isEditing,
    isSubmitting,
    error: message.error,
    endpoint: endpoint ?? '',
    messageId: message.messageId,
    searchResult: message.searchResult,
    finish_reason: message.finish_reason,
    isCreatedByUser: message.isCreatedByUser,
    latestMessageId: latestMessageId,
  });

  const {
    hideEditButton,
    regenerateEnabled,
    continueSupported,
    forkingSupported,
    isActiveStreamingMessage,
    isEditableEndpoint,
  } = generationCapabilities;

  const { canFork, fork } = useForkMessage({
    messageId: message.messageId,
    conversationId: conversation?.conversationId ?? null,
    forkingSupported,
    latestMessageId,
  });

  const canCopy = useMemo(
    () => !isActiveStreamingMessage && getCanCopy(),
    [isActiveStreamingMessage, getCanCopy],
  );

  const handleCopy = useCallback(
    () => copyToClipboard(setIsCopied),
    [copyToClipboard, setIsCopied],
  );

  if (!conversation) {
    return null;
  }

  const { isCreatedByUser, error } = message;
  const isSubagentThreadReadOnly = conversation.subagentThread != null;

  const onEdit = () => {
    if (isEditing) {
      return enterEdit(true);
    }
    enterEdit();
  };

  const showCopy = !isActiveStreamingMessage;
  const showEdit = !isSubagentThreadReadOnly && isEditableEndpoint && !hideEditButton;
  const showFeedback =
    !error && !isActiveStreamingMessage && !isCreatedByUser && handleFeedback != null;
  const showReport = !error && !isActiveStreamingMessage && !isCreatedByUser;
  const showRegenerate = !isSubagentThreadReadOnly && regenerateEnabled;
  const showContinue = !isSubagentThreadReadOnly && continueSupported;
  const showReadAloud = TextToSpeech && !error && !isActiveStreamingMessage;
  const showFork = canFork && !error && !isActiveStreamingMessage;

  const hasMenuItems =
    showCopy ||
    showEdit ||
    showFork ||
    showFeedback ||
    showReport ||
    showRegenerate ||
    showContinue ||
    showReadAloud;

  return (
    <div className="group visible flex items-center justify-center gap-0.5 self-end focus-within:outline-none lg:justify-start">
      {/* Text to Speech: the visible action lives in the overflow menu; this
          hidden proxy keeps the keyboard shortcut's `read-aloud-button` target
          in the DOM without adding a seventh icon to the row. */}
      {showReadAloud && (
        <MessageAudio
          index={index}
          isLast={isLast}
          messageId={message.messageId}
          content={extractMessageContent(message)}
          renderButton={(props) => {
            readAloudRef.current = props;
            return (
              <button
                type="button"
                hidden
                data-testid={isLast && !isCreatedByUser ? 'read-aloud-button' : undefined}
                onClick={props.onClick}
              />
            );
          }}
        />
      )}

      {/* Copy Button — primary */}
      {showCopy && (
        <HoverButton
          onClick={handleCopy}
          title={
            isCopied ? localize('com_ui_copied_to_clipboard') : localize('com_ui_copy_to_clipboard')
          }
          icon={<MorphIcon icon={isCopied ? Check : Copy} size={19} />}
          isLast={isLast}
          disabled={!canCopy}
          className={cn(
            'ml-0 flex items-center gap-1.5 text-xs',
            isSubmitting && isCreatedByUser
              ? 'group-hover:opacity-100 [@media(hover:hover)]:opacity-0'
              : '',
          )}
          dataTestId={!isCreatedByUser ? 'copy-response-button' : undefined}
        />
      )}

      {/* Edit stays inline on the user's own turn, where it is the primary action */}
      {showEdit && isCreatedByUser && (
        <HoverButton
          id={`edit-${message.messageId}`}
          onClick={onEdit}
          title={localize('com_ui_edit')}
          icon={<EditIcon size="19" />}
          isActive={isEditing}
          isLast={isLast}
        />
      )}

      {/* Feedback Buttons — primary on assistant responses */}
      {showFeedback && handleFeedback != null && (
        <Feedback handleFeedback={handleFeedback} feedback={message.feedback} isLast={isLast} />
      )}

      {/* Regenerate Button — primary */}
      {showRegenerate && (
        <HoverButton
          onClick={() => regenerate()}
          title={localize('com_ui_regenerate')}
          icon={<RegenerateIcon size="19" />}
          isLast={isLast}
          dataTestId={isLast ? 'regenerate-generation-button' : undefined}
          className="active"
        />
      )}

      {/* Hidden proxy so the continue keyboard shortcut still finds its target
          while the visible action lives in the overflow menu. */}
      {showContinue && (
        <button
          type="button"
          hidden
          data-testid={isLast ? 'continue-generation-button' : undefined}
          onClick={(e) => handleContinue(e)}
        />
      )}

      {/* Overflow menu — secondary actions */}
      {hasMenuItems && (
        <Ariakit.MenuProvider store={menuStore}>
          <Ariakit.MenuButton
            data-testid="message-actions-menu"
            aria-label={localize('com_ui_more_options')}
            className={hoverButtonClasses({ isActive: isMenuOpen || reportOpen, isLast })}
          >
            <MoreHorizontal size={19} aria-hidden="true" />
          </Ariakit.MenuButton>
          <Ariakit.Menu
            store={menuStore}
            gutter={8}
            portal
            unmountOnHide
            aria-label={localize('com_ui_more_options')}
            className="popover-animate z-50 flex max-h-[min(24rem,60vh)] w-56 max-w-[calc(100vw-2rem)] flex-col gap-0.5 overflow-y-auto rounded-xl border border-border-medium bg-surface-secondary p-1.5 shadow-lg"
          >
            {showCopy && (
              <ActionMenuItem
                icon={<MorphIcon icon={isCopied ? Check : Copy} size={16} />}
                label={
                  isCopied
                    ? localize('com_ui_copied_to_clipboard')
                    : localize('com_ui_copy_to_clipboard')
                }
                onClick={() => handleCopy()}
                testId="copy-menuitem"
                disabled={!canCopy}
              />
            )}
            {showReadAloud && <ReadAloudMenuItem readAloudRef={readAloudRef} />}
            {showEdit && (
              <ActionMenuItem
                icon={<EditIcon size="16" />}
                label={localize('com_ui_edit')}
                onClick={onEdit}
                testId="edit-menuitem"
              />
            )}
            {showFork && (
              <ActionMenuItem
                icon={<GitFork size={16} aria-hidden="true" />}
                label={localize('com_ui_branch_message')}
                onClick={() => fork()}
                testId="fork-menuitem"
              />
            )}
            {showRegenerate && (
              <ActionMenuItem
                icon={<RegenerateIcon size="16" />}
                label={localize('com_ui_regenerate')}
                onClick={() => regenerate()}
                testId="regenerate-menuitem"
              />
            )}
            {showContinue && (
              <ActionMenuItem
                icon={<ContinueIcon className="size-4 -rotate-180" />}
                label={localize('com_ui_continue')}
                onClick={(e) => handleContinue(e as unknown as React.MouseEvent<HTMLButtonElement>)}
                testId="continue-menuitem"
              />
            )}
            {showFeedback && handleFeedback != null && (
              <>
                <ActionMenuItem
                  icon={<ThumbUpIcon size="16" />}
                  label={localize('com_ui_feedback_positive')}
                  onClick={() =>
                    handleFeedback({
                      feedback: { rating: 'thumbsUp', tag: getTagByKey('accurate_reliable') },
                    })
                  }
                  testId="feedback-positive-menuitem"
                />
                <ActionMenuItem
                  icon={<ThumbDownIcon size="16" />}
                  label={localize('com_ui_feedback_negative')}
                  onClick={() =>
                    handleFeedback({
                      feedback: { rating: 'thumbsDown', tag: getTagByKey('not_helpful') },
                    })
                  }
                  testId="feedback-negative-menuitem"
                />
              </>
            )}
            {showReport && (
              <ActionMenuItem
                icon={<Flag size={16} />}
                label={localize('com_ui_report_content' as TranslationKeys)}
                onClick={() => setReportOpen(true)}
                testId="report-response-button"
              />
            )}
          </Ariakit.Menu>
        </Ariakit.MenuProvider>
      )}

      {reportOpen && (
        <ReportContentDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          targetType="message"
          targetId={message.messageId}
          conversationId={conversation.conversationId ?? undefined}
          contentSnapshot={extractMessageContent(message)}
        />
      )}
    </div>
  );
};

export default memo(HoverButtons);
