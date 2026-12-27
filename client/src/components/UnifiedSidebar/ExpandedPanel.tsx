import { memo, useCallback, lazy, Suspense } from 'react';
import { useRecoilValue } from 'recoil';
import { Settings, SquarePen } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Skeleton, Sidebar, Button, TooltipAnchor } from '@librechat/client';
import type { NavLink } from '~/common';
import {
  buildSidebarGroups,
  isSidebarDestinationActive,
  openSettingsDialog,
  type SidebarDestination,
} from './sidebarNav';
import { useShortcutAriaKey, useShortcutHint } from '~/hooks/useKeyboardShortcuts';
import { useActivePanel, resolveActivePanel, DEFAULT_PANEL } from '~/Providers';
import { CLOSE_SIDEBAR_ID } from '~/components/Chat/Menus/OpenSidebar';
import useNewChat from '~/hooks/Chat/useNewChat';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import store from '~/store';

const AccountSettings = lazy(() => import('~/components/Nav/AccountSettings'));

const NewChatButton = memo(function NewChatButton({
  setActive,
}: {
  setActive: (id: string) => void;
}) {
  const localize = useLocalize();
  const switchToHistory = useRecoilValue(store.newChatSwitchToHistory);
  const tooltipDescription = useShortcutHint('newChat', localize('com_ui_new_chat'));
  const ariaKey = useShortcutAriaKey('newChat');

  const handlePanelSwitch = useCallback(() => {
    if (switchToHistory) {
      setActive(DEFAULT_PANEL);
    }
  }, [switchToHistory, setActive]);

  const { handleNewChatClick } = useNewChat({ onNewChat: handlePanelSwitch });

  return (
    <TooltipAnchor
      side="right"
      description={tooltipDescription}
      render={
        <a
          href="/c/new"
          data-testid="new-chat-button"
          aria-label={localize('com_ui_new_chat')}
          aria-keyshortcuts={ariaKey}
          className="flex h-11 w-11 items-center justify-center rounded-xl transition-colors hover:bg-surface-hover"
          onClick={handleNewChatClick}
        >
          <SquarePen className="h-5 w-5 text-text-primary" />
        </a>
      }
    />
  );
});

const NavIconButton = memo(function NavIconButton({
  link,
  isActive,
  expanded,
  setActive,
  onExpand,
  onCollapse,
  onNavigate,
  onLeaveInsights,
}: {
  link: SidebarDestination;
  isActive: boolean;
  expanded: boolean;
  setActive: (id: string) => void;
  onExpand?: () => void;
  onCollapse?: () => void;
  onNavigate?: () => void;
  onLeaveInsights?: () => void;
}) {
  const localize = useLocalize();
  const navigate = useNavigate();

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      if (link.onClick) {
        link.onClick(e);
        onNavigate?.();
        return;
      }
      if (link.route != null) {
        navigate(link.route);
        onNavigate?.();
        return;
      }
      if (isActive && expanded) {
        onCollapse?.();
        return;
      }
      if (!isActive) {
        setActive(link.id);
      }
      if (!expanded) {
        onExpand?.();
      } else {
        onLeaveInsights?.();
      }
    },
    [
      link,
      isActive,
      setActive,
      expanded,
      onExpand,
      onCollapse,
      onNavigate,
      onLeaveInsights,
      navigate,
    ],
  );

  return (
    <TooltipAnchor
      description={localize(link.title)}
      side="right"
      render={
        <Button
          size="icon"
          variant="ghost"
          aria-label={localize(link.title)}
          aria-pressed={isActive}
          aria-current={link.route != null && isActive ? 'page' : undefined}
          disabled={link.disabled}
          data-testid={`nav-panel-${link.id}`}
          className={cn(
            'h-11 w-11 rounded-xl',
            isActive ? 'bg-surface-active-alt text-text-primary' : 'text-text-secondary',
          )}
          onClick={handleClick}
        >
          <link.icon className="h-5 w-5" aria-hidden="true" />
        </Button>
      }
    />
  );
});

function ExpandedPanel({
  links,
  expanded = true,
  onCollapse,
  onExpand,
  onNavigate,
  onLeaveInsights,
}: {
  links: NavLink[];
  expanded?: boolean;
  onCollapse?: () => void;
  onExpand?: () => void;
  onNavigate?: () => void;
  onLeaveInsights?: () => void;
}) {
  const localize = useLocalize();
  const location = useLocation();
  const { active, setActive } = useActivePanel();
  const effectiveActive = resolveActivePanel(active, links);
  const isInsightsRoute = location.pathname.startsWith('/insights');
  const { primary } = buildSidebarGroups(links);

  const toggleLabel = expanded ? 'com_nav_close_sidebar' : 'com_nav_open_sidebar';
  const toggleClick = expanded ? onCollapse : onExpand;
  const toggleSidebarHint = useShortcutHint('toggleSidebar', localize(toggleLabel));
  const toggleSidebarAriaKey = useShortcutAriaKey('toggleSidebar');

  const renderDestination = (destination: SidebarDestination) => (
    <NavIconButton
      key={destination.id}
      link={destination}
      isActive={isSidebarDestinationActive(destination, effectiveActive, location.pathname)}
      expanded={expanded ?? true}
      setActive={setActive}
      onExpand={onExpand}
      onCollapse={onCollapse}
      onNavigate={onNavigate}
      onLeaveInsights={isInsightsRoute ? onLeaveInsights : undefined}
    />
  );

  return (
    <div className="flex h-full flex-shrink-0 flex-col gap-2 border-r border-border-light bg-surface-primary-alt px-2 py-3">
      <TooltipAnchor
        side="right"
        description={toggleSidebarHint}
        render={
          <Button
            id={expanded ? CLOSE_SIDEBAR_ID : undefined}
            data-testid={expanded ? 'close-sidebar-button' : 'open-sidebar-button'}
            size="icon"
            variant="ghost"
            aria-label={localize(toggleLabel)}
            aria-expanded={expanded}
            aria-keyshortcuts={toggleSidebarAriaKey}
            className="h-11 w-11 rounded-xl"
            onClick={toggleClick}
          >
            <Sidebar aria-hidden="true" className="h-5 w-5 text-text-primary" />
          </Button>
        }
      />
      <NewChatButton setActive={setActive} />
      <div className="mx-2 border-b border-border-light" aria-hidden="true" />
      <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
        <div className="flex flex-col gap-1" data-testid="sidebar-primary-group">
          {primary.map(renderDestination)}
        </div>
      </div>

      <div className="mt-auto flex flex-col gap-1">
        <TooltipAnchor
          side="right"
          description={localize('com_nav_settings')}
          render={
            <Button
              size="icon"
              variant="ghost"
              data-testid="sidebar-settings-button"
              aria-label={localize('com_nav_settings')}
              className="h-11 w-11 rounded-xl text-text-secondary"
              onClick={() => openSettingsDialog()}
            >
              <Settings className="h-5 w-5" aria-hidden="true" />
            </Button>
          }
        />
        <Suspense fallback={<Skeleton className="h-11 w-11 rounded-xl" />}>
          <div className="[&_[data-testid=nav-user]]:h-11 [&_[data-testid=nav-user]]:w-11 [&_[data-testid=nav-user]]:rounded-xl">
            <AccountSettings collapsed />
          </div>
        </Suspense>
      </div>
    </div>
  );
}

export default memo(ExpandedPanel);
