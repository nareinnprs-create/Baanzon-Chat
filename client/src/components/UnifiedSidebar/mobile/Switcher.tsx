import { memo, useId, useMemo, useState } from 'react';
import * as Ariakit from '@ariakit/react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, Settings, Wrench } from 'lucide-react';
import { DropdownPopup, buttonVariants } from '@librechat/client';
import type { NavLink } from '~/common';
import type * as t from '~/common';
import {
  buildSidebarGroups,
  isSidebarDestinationActive,
  openSettingsDialog,
  type SidebarDestination,
} from '../sidebarNav';
import { useActivePanel, resolveActivePanel } from '~/Providers';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/**
 * Doubles as the drawer's title: it names the panel you are in and is also how
 * you leave it. Primary destinations stay at the top; the long tail of tools
 * lives under one labelled submenu so the drawer mirrors the desktop rail.
 */
function Switcher({
  links,
  onLeaveInsights,
  onNavigate,
  routeActiveId,
}: {
  links: NavLink[];
  onLeaveInsights?: () => void;
  onNavigate?: () => void;
  routeActiveId?: string;
}) {
  const localize = useLocalize();
  const menuId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const { active, setActive } = useActivePanel();
  const location = useLocation();
  const navigate = useNavigate();

  const activeId = routeActiveId ?? resolveActivePanel(active, links);
  const { primary, tools } = useMemo(() => buildSidebarGroups(links), [links]);
  const activeLink =
    [...primary, ...tools].find((link) =>
      isSidebarDestinationActive(link, activeId, location.pathname),
    ) ?? links.find((link) => link.id === activeId);

  const items = useMemo<t.MenuItemProps[]>(() => {
    const toItem = (link: SidebarDestination): t.MenuItemProps => {
      const checked = isSidebarDestinationActive(link, activeId, location.pathname);
      return {
        id: `nav-panel-${link.id}`,
        label: localize(link.title),
        ariaChecked: checked,
        disabled: link.disabled,
        className: checked ? 'bg-surface-active-alt' : undefined,
        icon: <link.icon className="size-5 text-text-primary" aria-hidden="true" />,
        onClick: () => {
          if (link.onClick) {
            link.onClick();
            onNavigate?.();
            return;
          }
          if (link.route != null) {
            navigate(link.route);
            onNavigate?.();
            return;
          }
          setActive(link.id);
          if (routeActiveId) {
            onLeaveInsights?.();
          }
        },
      };
    };

    const primaryItems = primary.map(toItem);
    const toolItems: t.MenuItemProps[] = [
      ...tools.map(toItem),
      {
        id: 'nav-panel-settings',
        label: localize('com_nav_settings'),
        icon: <Settings className="size-5 text-text-primary" aria-hidden="true" />,
        onClick: () => {
          openSettingsDialog();
          onNavigate?.();
        },
      },
    ];

    if (toolItems.length === 0) {
      return primaryItems;
    }

    return [
      ...primaryItems,
      { separate: true },
      {
        id: 'nav-tools-menu',
        label: localize('com_ui_tools'),
        icon: <Wrench className="size-5 text-text-primary" aria-hidden="true" />,
        subItems: toolItems,
      },
    ];
  }, [
    primary,
    tools,
    activeId,
    location.pathname,
    localize,
    navigate,
    onNavigate,
    onLeaveInsights,
    routeActiveId,
    setActive,
  ]);

  if (!activeLink) {
    return null;
  }

  return (
    <DropdownPopup
      /**
       * The drawer sets a transform, which makes it the containing block for
       * fixed descendants, so an in-place popup would be positioned and clipped
       * relative to it. Portaling escapes that, and the drawer cannot occlude
       * the menu: its z-index only ranks it inside `Root`'s `relative z-0`
       * stacking context, while this lands on `document.body` outside it.
       */
      portal={true}
      menuId={menuId}
      focusLoop={true}
      unmountOnHide={true}
      isOpen={isOpen}
      setIsOpen={setIsOpen}
      items={items}
      className="min-w-[240px]"
      iconClassName="mr-2 size-5"
      trigger={
        <Ariakit.MenuButton
          data-testid="panel-switcher-button"
          aria-label={localize('com_nav_control_panel')}
          aria-expanded={isOpen}
          /**
           * The drawer's primary navigation control, so it takes the shared
           * button's focus ring and transition rather than restating a hover
           * treatment with no visible focus state of its own. Only the layout
           * — filling the row and left-aligning the label — stays local.
           */
          className={cn(
            buttonVariants({ variant: 'ghost' }),
            'h-10 min-w-0 flex-1 justify-start px-2 text-text-primary',
          )}
        >
          <activeLink.icon className="size-5 flex-shrink-0" aria-hidden="true" />
          {/* Grows so the chevron settles on the trailing edge rather than trailing the label. */}
          <span className="flex-1 truncate text-left text-sm font-medium">
            {localize(activeLink.title)}
          </span>
          <ChevronDown className="size-4 flex-shrink-0 text-text-secondary" aria-hidden="true" />
        </Ariakit.MenuButton>
      }
    />
  );
}

export default memo(Switcher);
