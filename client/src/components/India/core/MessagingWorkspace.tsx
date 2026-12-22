import { useState, type FormEvent } from 'react';
import { MessageSquare } from 'lucide-react';
import { Alert, Button, Input, Label, Textarea } from '@librechat/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Conversation, Message } from '~/components/India/shared/types';
import {
  EmptyMessage,
  ErrorAlert,
  LoadingState,
  SectionCard,
  StatusBadge,
  itemText,
} from '~/components/India/shared/ui';
import { localizeOrFallback } from '~/components/India/shared/localize';
import { errorMessage, indiaApi } from '~/components/India/shared/api';
import { WorkspaceShell } from '~/components/Workspace';
import { useLocalize } from '~/hooks';

function conversationId(conversation: Conversation): string {
  return String(conversation.id ?? conversation._id ?? conversation.conversationId ?? '');
}

function conversationTitle(conversation: Conversation): string {
  return String(
    conversation.name ??
      conversation.contactName ??
      conversation.contact ??
      conversation.title ??
      conversation.phone ??
      conversation.contactId ??
      conversation.channel ??
      'Conversation',
  );
}

function messageText(message: Message): string {
  const value = message.text ?? message.body ?? message.content ?? '';
  return typeof value === 'string' ? value : itemText(value);
}

export default function MessagingWorkspace() {
  const localize = useLocalize();
  const l = (key: string, fallback: string) => localizeOrFallback(localize, key, fallback);
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [channel, setChannel] = useState('whatsapp');
  const [to, setTo] = useState('');
  const [text, setText] = useState('');
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendResult, setSendResult] = useState<{
    ok: boolean;
    messageId?: string | null;
    mode?: string;
    error?: string;
  } | null>(null);

  const statusQuery = useQuery(
    ['india', 'messaging', 'status'],
    () => indiaApi.getMessagingStatus(),
    {
      staleTime: 30_000,
    },
  );
  const conversationsQuery = useQuery(
    ['india', 'messaging', 'conversations'],
    () => indiaApi.getConversations(),
    { staleTime: 30_000 },
  );
  const messagesQuery = useQuery(
    ['india', 'messaging', 'messages', selectedId],
    () => indiaApi.getConversationMessages(selectedId as string),
    { enabled: selectedId != null, staleTime: 15_000 },
  );

  const sendMutation = useMutation(
    (payload: { channel: string; to: string; text: string }) => indiaApi.sendMessage(payload),
    {
      onSuccess: (result) => {
        setSendResult(result);
        setSendError(null);
        setText('');
        void queryClient.invalidateQueries(['india', 'messaging', 'conversations']);
      },
      onError: (error) => {
        setSendResult(null);
        setSendError(
          errorMessage(error, l('com_ui_india_messaging_send_error', 'Could not send message.')),
        );
      },
    },
  );

  const channels = statusQuery.data?.channels ?? [];
  const channelOptions =
    channels.length > 0 ? channels.map((item) => item.channel) : ['whatsapp', 'telegram'];
  const conversations = conversationsQuery.data?.conversations ?? [];
  const messages = messagesQuery.data?.messages ?? [];

  const handleSend = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (to.trim() === '' || text.trim() === '') {
      return;
    }
    sendMutation.mutate({ channel, to: to.trim(), text: text.trim() });
  };

  return (
    <WorkspaceShell
      title={l('com_ui_india_messaging_title', 'Messaging')}
      description={l(
        'com_ui_india_messaging_description',
        'Connect WhatsApp and Telegram, inspect conversations and send test messages.',
      )}
      icon={<MessageSquare className="size-4" aria-hidden="true" />}
      contentClassName="p-4 sm:p-6"
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
        <SectionCard title={l('com_ui_india_messaging_channels_title', 'Channels')}>
          {statusQuery.isLoading ? (
            <LoadingState label={l('com_ui_india_messaging_loading', 'Loading channels...')} />
          ) : statusQuery.isError ? (
            <ErrorAlert
              message={errorMessage(
                statusQuery.error,
                l('com_ui_india_messaging_status_error', 'Could not load channel status.'),
              )}
              onRetry={() => void statusQuery.refetch()}
              retryLabel={l('com_ui_india_retry', 'Retry')}
            />
          ) : channels.length === 0 ? (
            <EmptyMessage>
              {l('com_ui_india_messaging_channels_empty', 'No messaging channels reported.')}
            </EmptyMessage>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {channels.map((item) => (
                <li
                  key={item.channel}
                  className="flex flex-col gap-2 rounded-lg border border-border-light bg-surface-secondary p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-semibold capitalize text-text-primary">
                      {item.channel}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge tone={item.configured === true ? 'success' : 'warning'}>
                        {item.configured === true
                          ? l('com_ui_india_messaging_configured', 'Configured')
                          : l('com_ui_india_messaging_not_configured', 'Not configured')}
                      </StatusBadge>
                      {item.mode != null && <StatusBadge tone="info">{item.mode}</StatusBadge>}
                    </div>
                  </div>
                  <p className="text-xs text-text-secondary">
                    {l('com_ui_india_messaging_webhook', 'Webhook path')}:{' '}
                    <code className="break-all rounded bg-surface-primary px-1 py-0.5 text-[11px] text-text-primary">
                      {item.webhookPath ?? '—'}
                    </code>
                  </p>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title={l('com_ui_india_messaging_send_title', 'Send test message')}>
          <form onSubmit={handleSend} className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              <div className="flex w-40 flex-col gap-1">
                <Label htmlFor="india-messaging-channel" className="text-xs text-text-secondary">
                  {l('com_ui_india_messaging_channel_label', 'Channel')}
                </Label>
                <select
                  id="india-messaging-channel"
                  value={channel}
                  onChange={(event) => setChannel(event.target.value)}
                  className="h-9 rounded-lg border border-border-medium bg-surface-primary px-3 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary"
                >
                  {channelOptions.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex min-w-[12rem] flex-1 flex-col gap-1">
                <Label htmlFor="india-messaging-to" className="text-xs text-text-secondary">
                  {l('com_ui_india_messaging_to_label', 'Recipient')}
                </Label>
                <Input
                  id="india-messaging-to"
                  value={to}
                  onChange={(event) => setTo(event.target.value)}
                  placeholder={l(
                    'com_ui_india_messaging_to_placeholder',
                    '+91 98765 43210 or chat id',
                  )}
                />
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="india-messaging-text" className="text-xs text-text-secondary">
                {l('com_ui_india_messaging_text_label', 'Message')}
              </Label>
              <Textarea
                id="india-messaging-text"
                value={text}
                onChange={(event) => setText(event.target.value)}
                rows={2}
              />
            </div>
            <Button
              type="submit"
              variant="default"
              size="sm"
              disabled={sendMutation.isLoading || to.trim() === '' || text.trim() === ''}
              className="self-start"
            >
              {l('com_ui_india_messaging_send_button', 'Send test message')}
            </Button>
          </form>
          {sendError != null && <ErrorAlert message={sendError} />}
          {sendResult != null && (
            <Alert variant={sendResult.ok ? 'success' : 'warning'}>
              {sendResult.ok
                ? l('com_ui_india_messaging_send_ok', 'Message sent')
                : l('com_ui_india_messaging_send_failed', 'Message not sent')}
              {sendResult.messageId != null ? ` · ${sendResult.messageId}` : ''}
              {sendResult.mode != null ? ` · ${sendResult.mode}` : ''}
              {sendResult.error != null ? ` · ${sendResult.error}` : ''}
            </Alert>
          )}
        </SectionCard>

        <SectionCard title={l('com_ui_india_messaging_conversations_title', 'Conversations')}>
          {conversationsQuery.isLoading ? (
            <LoadingState
              label={l('com_ui_india_messaging_conversations_loading', 'Loading conversations...')}
            />
          ) : conversationsQuery.isError ? (
            <ErrorAlert
              message={errorMessage(
                conversationsQuery.error,
                l('com_ui_india_messaging_conversations_error', 'Could not load conversations.'),
              )}
              onRetry={() => void conversationsQuery.refetch()}
              retryLabel={l('com_ui_india_retry', 'Retry')}
            />
          ) : conversations.length === 0 ? (
            <EmptyMessage>
              {l('com_ui_india_messaging_conversations_empty', 'No conversations yet.')}
            </EmptyMessage>
          ) : (
            <div className="grid gap-3 md:grid-cols-[16rem_1fr]">
              <ul className="flex flex-col gap-1.5">
                {conversations.map((conversation) => {
                  const id = conversationId(conversation);
                  const active = id === selectedId;
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelectedId(id)}
                        className={`flex w-full flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text-primary ${
                          active
                            ? 'border-border-medium bg-surface-tertiary'
                            : 'border-border-light bg-surface-secondary hover:bg-surface-hover'
                        }`}
                      >
                        <span className="truncate text-sm font-medium text-text-primary">
                          {conversationTitle(conversation)}
                        </span>
                        <span className="text-xs text-text-secondary">
                          {[
                            conversation.channel,
                            conversation.lastMessageAt ?? conversation.updatedAt,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                        {typeof conversation.lastMessage === 'string' &&
                          conversation.lastMessage !== '' && (
                            <span className="truncate text-xs text-text-secondary">
                              {conversation.lastMessage}
                            </span>
                          )}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className="min-w-0 rounded-lg border border-border-light bg-surface-secondary p-3">
                {selectedId == null ? (
                  <EmptyMessage>
                    {l(
                      'com_ui_india_messaging_select_conversation',
                      'Select a conversation to view messages.',
                    )}
                  </EmptyMessage>
                ) : messagesQuery.isLoading ? (
                  <LoadingState
                    label={l('com_ui_india_messaging_messages_loading', 'Loading messages...')}
                  />
                ) : messagesQuery.isError ? (
                  <ErrorAlert
                    message={errorMessage(
                      messagesQuery.error,
                      l('com_ui_india_messaging_messages_error', 'Could not load messages.'),
                    )}
                    onRetry={() => void messagesQuery.refetch()}
                    retryLabel={l('com_ui_india_retry', 'Retry')}
                  />
                ) : messages.length === 0 ? (
                  <EmptyMessage>
                    {l(
                      'com_ui_india_messaging_messages_empty',
                      'No messages in this conversation.',
                    )}
                  </EmptyMessage>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {messages.map((message, index) => (
                      <li
                        key={String(message.id ?? message._id ?? index)}
                        className="rounded-lg border border-border-light bg-surface-primary p-2.5"
                      >
                        <div className="mb-1 flex flex-wrap items-center gap-1.5">
                          {(message.direction ?? message.sender ?? message.from) != null && (
                            <StatusBadge tone="neutral">
                              {String(message.direction ?? message.sender ?? message.from)}
                            </StatusBadge>
                          )}
                          {message.createdAt != null && (
                            <span className="text-[11px] text-text-secondary">
                              {String(message.createdAt)}
                            </span>
                          )}
                        </div>
                        <p className="whitespace-pre-wrap break-words text-sm text-text-primary">
                          {messageText(message)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </SectionCard>
      </div>
    </WorkspaceShell>
  );
}
