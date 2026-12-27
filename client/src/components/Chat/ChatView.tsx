import { memo, useMemo } from 'react';
import { useAtomValue } from 'jotai';
import { useRecoilValue } from 'recoil';
import { useForm } from 'react-hook-form';
import { AlertCircle } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { Constants, buildTree } from 'librechat-data-provider';
import { Button, Spinner, useMediaQuery } from '@librechat/client';
import type { TChatProject } from 'librechat-data-provider';
import type { ChatFormValues } from '~/common';
import {
  useAddedResponse,
  useResumeOnLoad,
  useAdaptiveSSE,
  useChatHelpers,
  useQueueDrain,
  useLocalize,
} from '~/hooks';
import { ChatContext, AddedChatContext, ChatFormProvider, useFileMapContext } from '~/Providers';
import { useAuroraPulseHost } from '~/hooks/Chat/useAuroraPulseHost';
import ApprovalProvider from './Messages/Content/ApprovalContext';
import ConversationStarters from './Input/ConversationStarters';
import { pendingApprovalActionFamily } from './approval/state';
import { useGetMessagesByConvoId } from '~/data-provider';
import { AskAnswerHostProvider } from './ask/state';
import MessagesView from './Messages/MessagesView';
import Presentation from './Presentation';
import ChatForm from './Input/ChatForm';
import Landing from './Landing';
import Header from './Header';
import Footer from './Footer';
import { cn } from '~/utils';
import store from '~/store';

function LoadingSpinner() {
  return (
    <div className="relative flex-1 overflow-hidden overflow-y-auto">
      <div className="relative flex h-full items-center justify-center">
        <Spinner className="text-text-primary" />
      </div>
    </div>
  );
}

/** A failed message fetch used to sit on the spinner forever; this names the
 *  failure and gives the reader the one action that can fix it. */
function MessageLoadError({ onRetry }: { onRetry: () => void }) {
  const localize = useLocalize();
  return (
    <div className="relative flex flex-1 items-center justify-center px-6">
      <div className="max-w-sm text-center">
        <AlertCircle className="mx-auto size-6 text-text-secondary" aria-hidden="true" />
        <p className="mt-3 text-sm font-medium text-text-primary">
          {localize('com_ui_convo_load_failed')}
        </p>
        <p className="mt-1 text-sm text-text-secondary">
          {localize('com_ui_convo_load_failed_hint')}
        </p>
        <Button variant="outline" onClick={onRetry} className="mt-4">
          {localize('com_ui_retry')}
        </Button>
      </div>
    </div>
  );
}

function ChatView({ index = 0, project }: { index?: number; project?: TChatProject }) {
  const { conversationId } = useParams();
  const localize = useLocalize();
  const rootSubmission = useRecoilValue(store.submissionByIndex(index));
  const isSubmitting = useRecoilValue(store.isSubmittingFamily(index));
  const saveDrafts = useRecoilValue(store.saveDrafts);
  const centerFormOnLanding = useRecoilValue(store.centerFormOnLanding);
  const pendingAction = useAtomValue(
    pendingApprovalActionFamily(conversationId ?? Constants.NEW_CONVO),
  );

  const methods = useForm<ChatFormValues>({
    defaultValues: { text: '' },
  });

  const fileMap = useFileMapContext();

  const {
    data: messages = null,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useGetMessagesByConvoId(
    conversationId ?? '',
    {
      enabled: !!conversationId && conversationId !== Constants.SEARCH,
      /** Refetch stale caches on mount: navigation invalidates (not removes)
       * messages now, so a warm conversation renders instantly from cache and
       * reconciles in the background instead of unmounting into a spinner. */
      refetchOnMount: true,
    },
    { isStreaming: isSubmitting },
  );
  const messagesTree = useMemo(() => {
    const dataTree = buildTree({ messages, fileMap });
    return dataTree?.length === 0 ? null : (dataTree ?? null);
  }, [messages, fileMap]);

  const chatHelpers = useChatHelpers(index, conversationId);
  useAuroraPulseHost(index);
  const addedChatHelpers = useAddedResponse();

  const activeConversation =
    chatHelpers.conversation?.conversationId === conversationId
      ? chatHelpers.conversation
      : undefined;
  const activeSubagentThread = activeConversation?.subagentThread;

  useAdaptiveSSE(rootSubmission, chatHelpers, false, index);

  // Auto-resume if navigating back to conversation with active job.
  // Wait for messages to load AND the warm-cache background revalidation to
  // settle: a stale invalidated cache mounts with isLoading false while the
  // refetch is in flight, and resume must not build from (or race) it.
  useResumeOnLoad(conversationId, chatHelpers.getMessages, index, !isLoading && !isFetching);

  // Auto-send queued follow-up messages once a run finishes cleanly.
  useQueueDrain(index, conversationId, chatHelpers.ask);

  let content: JSX.Element | null | undefined;
  const isLandingPage =
    (!messagesTree || messagesTree.length === 0) &&
    (conversationId === Constants.NEW_CONVO || !conversationId);
  const isNavigating = (!messagesTree || messagesTree.length === 0) && conversationId != null;
  const isProjectLandingPage = isLandingPage && project != null;

  if (isError && !isLoading) {
    content = <MessageLoadError onRetry={() => void refetch()} />;
  } else if (isLoading && conversationId !== Constants.NEW_CONVO) {
    content = <LoadingSpinner />;
  } else if ((isLoading || isNavigating) && !isLandingPage) {
    content = <LoadingSpinner />;
  } else if (!isLandingPage) {
    content = <MessagesView messagesTree={messagesTree} messages={messages} />;
  } else {
    content = (
      <Landing centerFormOnLanding={centerFormOnLanding} showOnboarding={!isProjectLandingPage} />
    );
  }

  const chatFormPlaceholder =
    isProjectLandingPage && project
      ? localize('com_ui_new_chat_in_project', { name: project.name })
      : undefined;

  // Recoil conversation can lag the route during navigation; only announce a
  // title that belongs to the conversation currently in the URL.
  const conversationTitle =
    chatHelpers.conversation?.conversationId === conversationId
      ? chatHelpers.conversation?.title?.trim()
      : undefined;
  const pageHeading =
    isLandingPage || !conversationTitle ? localize('com_ui_new_chat') : conversationTitle;
  const parentConversationId = activeSubagentThread?.parentConversationId;
  /** Durable child threads are an execution record owned by their parent agent.
   * Human continuation is a separate future fork/promotion flow, never an
   * in-place mutation of this canonical child transcript. */
  const isSubagentThreadReadOnly = activeSubagentThread != null;
  /** Phones and short landscape viewports pin the composer and scroll the
   * landing content above it; wider/taller viewports keep the centered look. */
  const isCompactLanding = useMediaQuery('(max-width: 639px), (max-height: 500px)');

  const composerColumn = (
    /* Named + opaque so a view transition (the ask_user_question
       popover ⇄ chat-card morph) paints the whole composer band
       over the travelling card instead of letting it show
       through below the composer. The background matches the
       page, so normal rendering is unchanged. */
    <div
      className={cn(
        'w-full bg-presentation [view-transition-name:chat-form]',
        !isLandingPage && 'scrollbar-gutter-spacer',
        isLandingPage && 'max-w-3xl transition-all duration-200 xl:max-w-4xl',
        isLandingPage && isCompactLanding && 'shrink-0',
      )}
    >
      {isLandingPage && !isCompactLanding && <ConversationStarters />}
      {isSubagentThreadReadOnly ? (
        <div
          className="mx-auto w-full max-w-3xl px-4 py-3 text-center text-sm text-text-secondary xl:max-w-4xl"
          role="note"
        >
          {localize('com_ui_subagent_thread_read_only')}
        </div>
      ) : (
        <ChatForm
          index={index}
          placeholder={chatFormPlaceholder}
          project={isProjectLandingPage ? project : undefined}
        />
      )}
      {!isLandingPage && !isCompactLanding && <Footer />}
    </div>
  );

  const landingBody = isCompactLanding ? (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        data-testid="landing-scroll"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        {/* pt-14 clears the 56px absolute header; mt-auto pushes the greeting
            toward the composer when there is room, and collapses to 0 so tall
            content starts at the top of the scroll container instead of clipping. */}
        <div className="flex min-h-full w-full flex-col items-center pt-14">
          <div className="mt-auto flex w-full flex-col items-center">
            {content}
            {isLandingPage && (
              <div className="w-full [@media(max-height:500px)]:hidden">
                <ConversationStarters />
              </div>
            )}
          </div>
        </div>
      </div>
      {composerColumn}
    </div>
  ) : (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
      <div className="flex min-h-full w-full flex-col items-center justify-center">
        {content}
        {composerColumn}
      </div>
    </div>
  );

  return (
    <AskAnswerHostProvider saveDrafts={saveDrafts}>
      <ChatFormProvider {...methods}>
        <ChatContext.Provider value={chatHelpers}>
          <AddedChatContext.Provider value={addedChatHelpers}>
            <ApprovalProvider pendingAction={pendingAction}>
              <Presentation>
                <div className="relative flex h-full w-full flex-col">
                  <h1 className="sr-only">{pageHeading}</h1>
                  <Header
                    parentConversationId={parentConversationId}
                    readOnly={isSubagentThreadReadOnly}
                  />
                  <>
                    {isLandingPage ? (
                      landingBody
                    ) : (
                      <div className="flex h-full flex-col overflow-y-auto">
                        {content}
                        {composerColumn}
                      </div>
                    )}
                    {isLandingPage && !isCompactLanding && <Footer />}
                  </>
                </div>
              </Presentation>
            </ApprovalProvider>
          </AddedChatContext.Provider>
        </ChatContext.Provider>
      </ChatFormProvider>
    </AskAnswerHostProvider>
  );
}

export default memo(ChatView);
