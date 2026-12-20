import { memo, useCallback, lazy, Suspense, useEffect, useState } from 'react';
import { useRecoilValue } from 'recoil';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, Settings, SquarePen, Wrench } from 'lucide-react';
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
const TOOLS_EXPANDED_KEY = 'side:tools-expanded';

function getInitialToolsExpanded(): boolean {
  try {
    return localStorage.getItem(TOOLS_EXPANDED_KEY) !== 'false';
  } catch {
    return true;
  }
}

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
          className="flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:bg-surface-hover"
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
            'h-9 w-9 rounded-lg',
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
  const [toolsExpanded, setToolsExpanded] = useState(getInitialToolsExpanded);
  const { primary, tools } = buildSidebarGroups(links);

  useEffect(() => {
    try {
      localStorage.setItem(TOOLS_EXPANDED_KEY, String(toolsExpanded));
    } catch {
      /** Private mode: the group still toggles for this session. */
    }
  }, [toolsExpanded]);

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
    <div className="flex h-full flex-shrink-0 flex-col gap-1.5 border-r border-border-light bg-surface-primary-alt px-2 py-2">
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
            className="h-9 w-9 rounded-lg"
            onClick={toggleClick}
          >
            <Sidebar aria-hidden="true" className="h-5 w-5 text-text-primary" />
          </Button>
        }
      />
      <NewChatButton setActive={setActive} />
      <div className="mx-2 border-b border-border-light" />
      <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
        <div className="flex flex-col gap-1" data-testid="sidebar-primary-group">
          {primary.map(renderDestination)}
        </div>
        {tools.length > 0 && (
          <>
            <div className="mx-2 border-b border-border-light" />
            <TooltipAnchor
              side="right"
              description={localize('com_ui_tools')}
              render={
                <Button
                  size="icon"
                  variant="ghost"
                  data-testid="nav-tools-toggle"
                  aria-label={localize('com_ui_tools')}
                  aria-expanded={toolsExpanded}
                  aria-controls="sidebar-tools-group"
                  className={cn(
                    'h-9 w-9 rounded-lg text-text-secondary',
                    toolsExpanded && 'bg-surface-active-alt text-text-primary',
                  )}
                  onClick={() => setToolsExpanded((value) => !value)}
                >
                  <span className="relative flex items-center justify-center">
                    <Wrench className="h-4 w-4" aria-hidden="true" />
                    <ChevronDown
                      className={cn(
                        'absolute -bottom-1.5 -right-2 h-2.5 w-2.5 transition-transform',
                        toolsExpanded ? 'rotate-180' : '',
                      )}
                      aria-hidden="true"
                    />
                  </span>
                </Button>
              }
            />
            {toolsExpanded && (
              <div
                id="sidebar-tools-group"
                data-testid="sidebar-tools-group"
                className="flex flex-col gap-0.5"
              >
                {tools.map(renderDestination)}
                <TooltipAnchor
                  side="right"
                  description={localize('com_nav_settings')}
                  render={
                    <Button
                      size="icon"
                      variant="ghost"
                      data-testid="sidebar-settings-button"
                      aria-label={localize('com_nav_settings')}
                      className="h-9 w-9 rounded-lg text-text-secondary"
                      onClick={() => openSettingsDialog()}
                    >
                      <Settings className="h-5 w-5" aria-hidden="true" />
                    </Button>
                  }
                />
              </div>
            )}
          </>
        )}
      </div>

      <div className="mt-auto">
        <Suspense fallback={<Skeleton className="h-9 w-9 rounded-lg" />}>
          <AccountSettings collapsed />
        </Suspense>
      </div>
    </div>
  );
}

export default memo(ExpandedPanel);
