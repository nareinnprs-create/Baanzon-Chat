import React, { useState, useEffect, useCallback } from 'react';
import { useRecoilValue } from 'recoil';
import { QRCodeSVG } from 'qrcode.react';
import { useQueryClient } from '@tanstack/react-query';
import { QueryKeys, dataService } from 'librechat-data-provider';
import { useGetSharedLinkQuery } from 'librechat-data-provider/react-query';
import {
  ESide,
  Label,
  Switch,
  Spinner,
  OGDialog,
  InfoHoverCard,
  OGDialogTitle,
  OGDialogHeader,
  OGDialogContent,
  OGDialogDescription,
} from '@librechat/client';
import { useGetLatestMessage, useLatestMessageId } from '~/hooks/Messages/useLatestMessage';
import SharedLinkCopyButton from './SharedLinkCopyButton';
import { useGetStartupConfig } from '~/data-provider';
import SharedLinkButton from './SharedLinkButton';
import { buildShareLinkUrl } from '~/utils';
import { useLocalize } from '~/hooks';
import store from '~/store';

type ShareTargetErrorCode = 'TARGET_MESSAGE_NOT_FOUND' | 'NO_MESSAGES';

const createShareTargetError = (
  code: ShareTargetErrorCode,
): Error & { code: ShareTargetErrorCode } => Object.assign(new Error(code), { code });

export default function ShareButton({
  conversationId,
  open,
  onOpenChange,
  triggerRef,
  children,
}: {
  conversationId: string;
  open: boolean;
  onOpenChange: React.Dispatch<React.SetStateAction<boolean>>;
  triggerRef?: React.RefObject<HTMLButtonElement>;
  children?: React.ReactNode;
}) {
  const localize = useLocalize();
  const { data: startupConfig } = useGetStartupConfig();
  const canSnapshotFiles = startupConfig?.sharedLinksSnapshotFilesEnabled === true;
  const queryClient = useQueryClient();
  const [showQR, setShowQR] = useState(true);
  const [sharedLink, setSharedLink] = useState('');
  const [snapshotFiles, setSnapshotFiles] = useState(true);
  const [expiresInHours, setExpiresInHours] = useState<number | null>(null);
  const [password, setPassword] = useState('');
  const [removePassword, setRemovePassword] = useState(false);
  const shareFilesSwitchRef = React.useRef<HTMLButtonElement>(null);
  const activeConversationId = useRecoilValue(store.conversationIdByIndex(0));
  const activeLatestMessageId = useLatestMessageId(0);
  const getActiveLatestMessage = useGetLatestMessage(0);
  /** `useLatestMessageId` resolves the active pane's branch tail, so it only describes
   * this dialog's conversation when the two match. Sharing another conversation from
   * the list sends no target, which shares it in full instead of a foreign message. */
  const isActiveConversation = activeConversationId === conversationId;
  const latestMessageId = isActiveConversation ? activeLatestMessageId : null;
  const resolveTargetMessageId = useCallback(async (): Promise<string> => {
    let selectedMessageId = getActiveLatestMessage()?.messageId ?? latestMessageId;

    if (!selectedMessageId) {
      await queryClient.fetchQuery(
        [QueryKeys.messages, conversationId],
        () => dataService.getMessagesByConvoId(conversationId),
        { staleTime: 0 },
      );
      selectedMessageId = getActiveLatestMessage()?.messageId ?? null;
    }

    if (!selectedMessageId) {
      throw createShareTargetError('NO_MESSAGES');
    }

    const persistedMessages = await dataService.getMessageById(conversationId, selectedMessageId);
    if (!persistedMessages.some((message) => message.messageId === selectedMessageId)) {
      throw createShareTargetError('TARGET_MESSAGE_NOT_FOUND');
    }

    return selectedMessageId;
  }, [conversationId, getActiveLatestMessage, latestMessageId, queryClient]);
  const { data: share, isLoading } = useGetSharedLinkQuery(conversationId);
  const shareId = share?.shareId ?? '';

  // Keyed on the conversation too: this dialog outlives a switch between conversations,
  // so a link built for the previous one must not stay in the copy field.
  useEffect(() => {
    setSharedLink(shareId ? buildShareLinkUrl(shareId) : '');
  }, [conversationId, shareId]);

  // Reflect an existing link's stored "share files" choice so the control isn't
  // misleading, and fall back to the enabled default for a conversation with no link
  // or a legacy link that stored no choice, rather than inheriting the last one.
  useEffect(() => {
    setSnapshotFiles(
      share?.success === true && typeof share.snapshotFiles === 'boolean'
        ? share.snapshotFiles
        : true,
    );
  }, [conversationId, share?.success, share?.snapshotFiles]);

  const linkOptions = {
    expiresInHours,
    password: (() => {
      if (removePassword) {
        return null;
      }
      return password.trim() === '' ? undefined : password;
    })(),
  };

  const button =
    isLoading === true ? null : (
      <SharedLinkButton
        share={share}
        conversationId={conversationId}
        targetMessageId={latestMessageId ?? undefined}
        resolveTargetMessageId={isActiveConversation ? resolveTargetMessageId : undefined}
        showQR={showQR}
        setShowQR={setShowQR}
        sharedLink={sharedLink}
        setSharedLink={setSharedLink}
        snapshotFiles={canSnapshotFiles ? snapshotFiles : undefined}
        linkOptions={linkOptions}
      />
    );

  return (
    <OGDialog open={open} onOpenChange={onOpenChange} triggerRef={triggerRef}>
      {children}
      <OGDialogContent
        className="flex max-h-[90vh] w-11/12 max-w-md flex-col gap-0 overflow-hidden p-0 shadow-2xl"
        onOpenAutoFocus={(event) => {
          if (shareFilesSwitchRef.current) {
            event.preventDefault();
            shareFilesSwitchRef.current.focus();
          }
        }}
      >
        <OGDialogHeader className="shrink-0 px-6 pb-0 pr-14 pt-6 text-left">
          <div className="flex items-center gap-2">
            <OGDialogTitle className="text-xl font-semibold tracking-tight">
              {localize('com_ui_share_link_to_chat')}
            </OGDialogTitle>
            <InfoHoverCard
              icon="info"
              side={ESide.Bottom}
              text={
                share?.success === true
                  ? localize('com_ui_share_update_message')
                  : localize('com_ui_share_create_message')
              }
            />
          </div>
          <OGDialogDescription className="sr-only">
            {share?.success === true
              ? localize('com_ui_share_update_message')
              : localize('com_ui_share_create_message')}
          </OGDialogDescription>
        </OGDialogHeader>

        {isLoading === true ? (
          <div className="flex min-h-72 items-center justify-center px-6 pb-6">
            <Spinner className="size-6" />
          </div>
        ) : (
          <div
            id="share-conversation-dialog"
            className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 pb-6 pt-6"
          >
            {canSnapshotFiles && (
              <div className="flex items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-2">
                  <Label
                    id="share-files-label"
                    htmlFor="share-files-switch"
                    className="cursor-pointer text-sm font-medium text-text-primary"
                  >
                    {localize('com_ui_share_files')}
                  </Label>
                  <InfoHoverCard
                    icon="info"
                    side={ESide.Bottom}
                    text={`${localize('com_ui_share_files_description')}${
                      shareId ? ` ${localize('com_ui_share_files_update_note')}` : ''
                    }`}
                  />
                </div>
                <Switch
                  ref={shareFilesSwitchRef}
                  id="share-files-switch"
                  checked={snapshotFiles}
                  onCheckedChange={setSnapshotFiles}
                  aria-labelledby="share-files-label"
                />
              </div>
            )}

            {showQR && shareId && (
              <div className="flex min-h-56 items-center justify-center py-1">
                <div className="rounded-2xl bg-surface-qr p-3 shadow-sm">
                  <QRCodeSVG
                    value={sharedLink}
                    size={200}
                    marginSize={1}
                    title={localize('com_ui_share_qr_code_description')}
                  />
                </div>
              </div>
            )}

            <div className="space-y-2">
              <Label
                htmlFor="share-expiry-select"
                className="text-sm font-medium text-text-primary"
              >
                {localize('com_ui_share_expiry')}
              </Label>
              <select
                id="share-expiry-select"
                value={expiresInHours === null ? 'never' : String(expiresInHours)}
                onChange={(event) => {
                  const value = event.target.value;
                  setExpiresInHours(value === 'never' ? null : Number(value));
                }}
                className="w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              >
                <option value="never">{localize('com_ui_share_expiry_never')}</option>
                <option value="24">{localize('com_ui_share_expiry_24h')}</option>
                <option value="168">{localize('com_ui_share_expiry_7d')}</option>
                <option value="720">{localize('com_ui_share_expiry_30d')}</option>
              </select>
            </div>

            <div className="space-y-2">
              <Label
                htmlFor="share-password-input"
                className="text-sm font-medium text-text-primary"
              >
                {localize('com_ui_share_password')}
              </Label>
              <input
                id="share-password-input"
                type="password"
                autoComplete="new-password"
                value={password}
                disabled={removePassword}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={
                  share?.passwordProtected === true
                    ? localize('com_ui_share_password_keep')
                    : localize('com_ui_share_password_placeholder')
                }
                className="w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary disabled:opacity-50"
              />
              {share?.passwordProtected === true && (
                <label className="flex items-center gap-2 text-xs text-text-secondary">
                  <input
                    type="checkbox"
                    checked={removePassword}
                    onChange={(event) => setRemovePassword(event.target.checked)}
                  />
                  {localize('com_ui_share_password_remove')}
                </label>
              )}
            </div>

            {shareId && <SharedLinkCopyButton sharedLink={sharedLink} />}

            <div className="pt-1">{button}</div>
          </div>
        )}
      </OGDialogContent>
    </OGDialog>
  );
}
