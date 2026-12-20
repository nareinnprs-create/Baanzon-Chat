import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { RecoilRoot, type MutableSnapshot } from 'recoil';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ContentTypes,
  EModelEndpoint,
  type TConversation,
  type TMessage,
} from 'librechat-data-provider';
import { hasCopyableText } from '~/hooks/Messages/useCopyToClipboard';
import HoverButtons from '~/components/Chat/Messages/HoverButtons';
import store from '~/store';

const conversation = {
  conversationId: 'convo-1',
  endpoint: EModelEndpoint.agents,
  title: 'Test',
} as TConversation;

const userMessage = {
  messageId: 'user-1',
  conversationId: 'convo-1',
  parentMessageId: null,
  isCreatedByUser: true,
  text: 'tell me a long story',
} as TMessage;

function renderHoverButtons({
  isSubmitting,
  message = userMessage,
  conversation: targetConversation = conversation,
  isLast = false,
  latestMessageId = 'assistant-1',
  getCanCopy = () => hasCopyableText({ text: message.text, content: message.content }),
  handleFeedback,
}: {
  isSubmitting: boolean;
  message?: TMessage;
  conversation?: TConversation;
  isLast?: boolean;
  latestMessageId?: string;
  getCanCopy?: () => boolean;
  handleFeedback?: () => void;
}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const initializeState = ({ set }: MutableSnapshot) => set(store.textToSpeech, false);

  const { container } = render(
    <QueryClientProvider client={queryClient}>
      <RecoilRoot initializeState={initializeState}>
        <MemoryRouter>
          <HoverButtons
            index={0}
            isLast={isLast}
            isEditing={false}
            message={message}
            conversation={targetConversation}
            isSubmitting={isSubmitting}
            enterEdit={jest.fn()}
            regenerate={jest.fn()}
            handleContinue={jest.fn()}
            copyToClipboard={jest.fn()}
            getCanCopy={getCanCopy}
            latestMessageId={latestMessageId}
            handleFeedback={handleFeedback}
          />
        </MemoryRouter>
      </RecoilRoot>
    </QueryClientProvider>,
  );

  return container;
}

describe('HoverButtons edit affordance', () => {
  it('keeps edit available on an earlier message while a generation is in flight', () => {
    const container = renderHoverButtons({ isSubmitting: true });
    const editButton = container.querySelector<HTMLButtonElement>(`#edit-${userMessage.messageId}`);

    expect(editButton).not.toBeNull();
    expect(editButton).toBeEnabled();
    expect(editButton).not.toHaveClass('pointer-events-none', 'opacity-0', '!opacity-0');
  });

  it('reveals on row hover once the generation settles', () => {
    const container = renderHoverButtons({ isSubmitting: false });
    const editButton = container.querySelector<HTMLButtonElement>(`#edit-${userMessage.messageId}`);

    expect(editButton).not.toBeNull();
    expect(editButton).toBeEnabled();
    expect(editButton).toHaveClass('group-hover:opacity-100');
    expect(editButton).not.toHaveClass('pointer-events-none', 'opacity-0', '!opacity-0');
  });

  it('offers no actions at all on the actively streaming assistant message', () => {
    const assistantMessage = {
      ...userMessage,
      messageId: 'assistant-1',
      isCreatedByUser: false,
      text: 'Partial response',
    } as TMessage;

    const container = renderHoverButtons({
      isSubmitting: true,
      message: assistantMessage,
      isLast: true,
      latestMessageId: assistantMessage.messageId,
    });

    /** Copying, forking or editing half a sentence all act on text that is about
     *  to change, so the response carries nothing until it settles. */
    expect(container.querySelector(`#edit-${assistantMessage.messageId}`)).toBeNull();
    expect(screen.queryByTestId('copy-response-button')).toBeNull();
    expect(container.querySelectorAll('button')).toHaveLength(0);
  });

  it('offers copy for an error response', () => {
    const errorMessage = {
      ...userMessage,
      messageId: 'assistant-error',
      isCreatedByUser: false,
      error: true,
      text: 'Tool execution failed',
    } as TMessage;

    renderHoverButtons({
      isSubmitting: false,
      message: errorMessage,
      isLast: true,
      latestMessageId: errorMessage.messageId,
    });

    expect(screen.getByTestId('copy-response-button')).toBeEnabled();
  });

  it('disables copy when the response serializes to nothing', () => {
    const errorPartMessage = {
      ...userMessage,
      messageId: 'assistant-error-part',
      isCreatedByUser: false,
      error: true,
      text: '',
      content: [{ type: ContentTypes.ERROR, error: 'Deployment lookup failed' }],
    } as TMessage;

    renderHoverButtons({
      isSubmitting: false,
      message: errorPartMessage,
      isLast: true,
      latestMessageId: errorPartMessage.messageId,
    });

    expect(screen.getByTestId('copy-response-button')).toBeDisabled();
  });

  it('never inspects a response that is still streaming', () => {
    const streamingMessage = {
      ...userMessage,
      messageId: 'assistant-1',
      isCreatedByUser: false,
      text: 'partial resp',
    } as TMessage;
    const getCanCopy = jest.fn(() => true);

    renderHoverButtons({
      isSubmitting: true,
      message: streamingMessage,
      isLast: true,
      latestMessageId: streamingMessage.messageId,
      getCanCopy,
    });

    expect(screen.queryByTestId('copy-response-button')).toBeNull();
    expect(getCanCopy).not.toHaveBeenCalled();
  });

  it('keeps child-thread history readable without model-turn controls', () => {
    const assistantMessage = {
      ...userMessage,
      messageId: 'assistant-child',
      isCreatedByUser: false,
      text: 'Completed child result',
    } as TMessage;
    const childConversation = {
      ...conversation,
      conversationId: 'child-thread',
      subagentThread: {
        rootConversationId: 'parent-thread',
        parentConversationId: 'parent-thread',
        parentMessageId: 'parent-message',
        parentToolCallId: 'parent-tool-call',
        parentAgentId: 'parent-agent',
        subagentType: 'researcher',
        subagentKind: 'agent',
        depth: 1,
      },
    } as TConversation;

    const container = renderHoverButtons({
      isSubmitting: false,
      message: assistantMessage,
      conversation: childConversation,
      isLast: true,
      latestMessageId: assistantMessage.messageId,
    });

    expect(screen.getByTestId('copy-response-button')).toBeEnabled();
    expect(container.querySelector(`#edit-${assistantMessage.messageId}`)).toBeNull();
    expect(screen.queryByTestId('regenerate-generation-button')).toBeNull();
    expect(screen.queryByTestId('continue-generation-button')).toBeNull();
  });
});

describe('HoverButtons overflow menu', () => {
  const assistantMessage = {
    ...userMessage,
    messageId: 'assistant-1',
    isCreatedByUser: false,
    text: 'Here is the answer',
  } as TMessage;

  it('keeps copy, feedback and regenerate inline and opens secondary actions in a menu', async () => {
    const user = userEvent.setup();
    renderHoverButtons({
      isSubmitting: false,
      message: assistantMessage,
      isLast: true,
      latestMessageId: 'assistant-2',
      handleFeedback: jest.fn(),
    });

    expect(screen.getByTestId('copy-response-button')).toBeInTheDocument();
    expect(screen.getByTitle('Love this')).toBeInTheDocument();
    expect(screen.getByTestId('regenerate-generation-button')).toBeInTheDocument();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    const trigger = screen.getByTestId('message-actions-menu');
    expect(trigger).toHaveAttribute('aria-label', 'More options');

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const menu = await screen.findByRole('menu');
    expect(menu).toBeInTheDocument();
    expect(screen.getByTestId('copy-menuitem')).toBeInTheDocument();
    expect(screen.getByTestId('edit-menuitem')).toBeInTheDocument();
    expect(screen.getByTestId('fork-menuitem')).toBeInTheDocument();
    expect(screen.getByTestId('regenerate-menuitem')).toBeInTheDocument();
    expect(screen.getByTestId('feedback-positive-menuitem')).toBeInTheDocument();
    expect(screen.getByTestId('feedback-negative-menuitem')).toBeInTheDocument();
    expect(screen.getByTestId('report-response-button')).toBeInTheDocument();
  });

  it('supports keyboard navigation and closes on Escape', async () => {
    const user = userEvent.setup();
    renderHoverButtons({
      isSubmitting: false,
      message: assistantMessage,
      isLast: true,
      latestMessageId: 'assistant-2',
    });

    await user.click(screen.getByTestId('message-actions-menu'));
    await screen.findByRole('menu');

    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toHaveAttribute('role', 'menuitem');
    expect(screen.getByRole('menu').contains(document.activeElement)).toBe(true);

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  });

  it('keeps user edit inline and exposes copy in the menu', async () => {
    const user = userEvent.setup();
    const container = renderHoverButtons({ isSubmitting: false });

    expect(container.querySelector(`#edit-${userMessage.messageId}`)).not.toBeNull();
    await user.click(screen.getByTestId('message-actions-menu'));
    expect(await screen.findByTestId('copy-menuitem')).toBeInTheDocument();
    expect(screen.getByTestId('edit-menuitem')).toBeInTheDocument();
    expect(screen.queryByTestId('report-response-button')).toBeNull();
  });
});

describe('HoverButtons feedback affordance', () => {
  const assistantMessage = {
    ...userMessage,
    messageId: 'assistant-1',
    isCreatedByUser: false,
    text: 'Here is the answer',
  } as TMessage;

  const renderSettledResponse = (handleFeedback?: () => void) =>
    renderHoverButtons({
      isSubmitting: false,
      message: assistantMessage,
      isLast: true,
      latestMessageId: 'assistant-2',
      handleFeedback,
    });

  it('offers feedback on a settled response when a handler is supplied', () => {
    renderSettledResponse(jest.fn());

    expect(screen.getByTitle('Love this')).toBeInTheDocument();
    expect(screen.getByTitle('Needs improvement')).toBeInTheDocument();
  });

  /** `useMessageActions` withholds the handler when `interface.feedback` is false, so
   *  this is how a deployment that disabled feedback reaches the action row. */
  it('hides feedback when no handler is supplied', () => {
    renderSettledResponse();

    expect(screen.queryByTitle('Love this')).toBeNull();
    expect(screen.queryByTitle('Needs improvement')).toBeNull();
    expect(screen.getByTestId('copy-response-button')).toBeInTheDocument();
  });

  it('offers report on a settled assistant response but not on user, streaming or error messages', async () => {
    const user = userEvent.setup();
    const openOverflowMenu = async (container: HTMLElement) => {
      const trigger = container.querySelector<HTMLButtonElement>(
        '[data-testid="message-actions-menu"]',
      );
      if (trigger != null) {
        await user.click(trigger);
      }
      return trigger;
    };

    const settled = renderHoverButtons({
      isSubmitting: false,
      message: assistantMessage,
      isLast: true,
      latestMessageId: 'assistant-2',
    });
    expect(await openOverflowMenu(settled)).not.toBeNull();
    expect(await screen.findByTestId('report-response-button')).toBeInTheDocument();
    cleanup();

    const userTurn = renderHoverButtons({
      isSubmitting: false,
      message: userMessage,
      isLast: true,
      latestMessageId: userMessage.messageId,
    });
    await openOverflowMenu(userTurn);
    expect(screen.queryByTestId('report-response-button')).toBeNull();
    cleanup();

    const streaming = renderHoverButtons({
      isSubmitting: true,
      message: assistantMessage,
      isLast: true,
      latestMessageId: assistantMessage.messageId,
    });
    expect(await openOverflowMenu(streaming)).toBeNull();
    expect(screen.queryByTestId('report-response-button')).toBeNull();
    cleanup();

    const errorMessage = {
      ...assistantMessage,
      messageId: 'assistant-error',
      error: true,
    } as TMessage;
    const error = renderHoverButtons({
      isSubmitting: false,
      message: errorMessage,
      isLast: true,
      latestMessageId: errorMessage.messageId,
    });
    await openOverflowMenu(error);
    expect(screen.queryByTestId('report-response-button')).toBeNull();
  });
});
