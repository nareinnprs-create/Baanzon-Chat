import { memo, useMemo } from 'react';
import { useRecoilValue } from 'recoil';
import { useParams } from 'react-router-dom';
import { useMediaQuery } from '@librechat/client';
import {
  getConfigDefaults,
  Constants,
  PermissionTypes,
  Permissions,
} from 'librechat-data-provider';
import HeaderVoiceButton from '~/components/Voice/HeaderVoiceButton';
import ModelSelector from './Menus/Endpoints/ModelSelector';
import { MOBILE_SHELL_MEDIA_QUERY } from '~/utils/viewport';
import { OpenSidebar, NewChat, HeaderMenu } from './Menus';
import { TemporaryChatIndicator } from './TemporaryChat';
import { useGetStartupConfig } from '~/data-provider';
import SubagentThreadLink from './SubagentThreadLink';
import { AuroraPulse } from '~/components/Aurora';
import { useHasAccess } from '~/hooks';
import BranchTree from './BranchTree';
import { cn } from '~/utils';
import store from '~/store';

const defaultInterface = getConfigDefaults().interface;

/**
 * Minimal chat header: sidebar toggle (mobile), compact activity + branch tree,
 * model/mode selector, voice, new chat (mobile) and one overflow menu for every
 * secondary action. Secondary actions live in `HeaderMenu` so the bar keeps a
 * predictable footprint on both breakpoints.
 */
function Header({
  parentConversationId,
  readOnly = false,
}: {
  parentConversationId?: string;
  readOnly?: boolean;
}) {
  const { data: startupConfig } = useGetStartupConfig();
  const navVisible = useRecoilValue(store.sidebarExpanded);

  /** The mobile row only offers a new chat when there is one to leave. Read
   *  from the route rather than the context conversation, which still holds the
   *  previous chat for a render after a history or link navigation. An unsaved
   *  conversation has no id in the route yet, so absence counts as new too. */
  const { conversationId: routeConversationId } = useParams();
  const isNewChat = routeConversationId == null || routeConversationId === Constants.NEW_CONVO;

  const interfaceConfig = useMemo(
    () => startupConfig?.interface ?? defaultInterface,
    [startupConfig],
  );

  const hasAccessToTemporaryChat = useHasAccess({
    permissionType: PermissionTypes.TEMPORARY_CHAT,
    permission: Permissions.USE,
  });

  /** Short landscape phones use the mobile shell too, so `md:` width classes
   *  alone would hide the drawer toggle there. */
  const isMobileShell = useMediaQuery(MOBILE_SHELL_MEDIA_QUERY);
  /** The drawer covers the header on mobile; keep its controls out of the tab order. */
  const hiddenBehindNav = navVisible === true && isMobileShell ? 'hidden' : undefined;

  return (
    <div
      data-chat-header="true"
      className="absolute top-0 z-10 flex h-14 w-full items-center gap-1.5 border-b border-border-light bg-surface-primary/85 px-2 py-1.5 font-semibold text-text-primary backdrop-blur-md md:gap-2"
    >
      <div className={cn('flex flex-shrink-0 items-center', !isMobileShell && 'md:hidden')}>
        <OpenSidebar testId="header-open-sidebar-button" className="size-11" />
      </div>

      <div
        className={cn(
          'flex min-w-0 flex-1 items-center gap-1.5 md:gap-2 md:pl-3 md:transition-all md:duration-200 md:ease-in-out',
          hiddenBehindNav,
        )}
      >
        {parentConversationId != null && (
          <SubagentThreadLink threadId={parentConversationId} labelClassName="hidden lg:inline" />
        )}
        <AuroraPulse />
        <div className="hidden items-center sm:flex">
          <BranchTree readOnly={readOnly} />
        </div>
        {!readOnly && <ModelSelector startupConfig={startupConfig} />}
      </div>

      <div className={cn('flex flex-shrink-0 items-center gap-1.5 md:gap-2', hiddenBehindNav)}>
        {hasAccessToTemporaryChat === true && <TemporaryChatIndicator />}
        {!readOnly && <HeaderVoiceButton />}
        {!isNewChat && <NewChat className={isMobileShell ? undefined : 'md:hidden'} />}
        <HeaderMenu
          startupConfig={startupConfig}
          readOnly={readOnly}
          showPresets={
            !readOnly && interfaceConfig.presets === true && interfaceConfig.modelSelect === true
          }
        />
      </div>
    </div>
  );
}

const MemoizedHeader = memo(Header);
MemoizedHeader.displayName = 'Header';

export default MemoizedHeader;
