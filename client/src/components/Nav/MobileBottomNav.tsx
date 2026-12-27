import { memo } from 'react';
import { useSetAtom } from 'jotai';
import { Link, useLocation } from 'react-router-dom';
import { Folder, LibraryBig, MessagesSquare, Search, Wrench } from 'lucide-react';
import type { ComponentType } from 'react';
import type { TranslationKeys } from '~/hooks';
import { commandPaletteOpenAtom, commandPaletteTabAtom } from '~/components/CommandPalette/state';
import useSidebarState from '~/hooks/Nav/useSidebarState';
import BaanzonMark from '~/components/ui/BaanzonMark';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

/**
 * B25 (masterblueprint §72, "Mobile UI"): the bottom bar carries the surfaces
 * that survive a one-handed reach — chat, projects, the agent marketplace
 * (Explore) and the knowledge library. Profile and settings stay secondary
 * surfaces in the drawer, per the same section, so the bar holds exactly these
 * destinations; search is the one trailing action, opening the command palette
 * without spending a fifth destination slot.
 *
 * Home — the first destination §72 lists — is deliberately not a separate tab:
 * `/home` is a redirect alias of `/c/new` (routes/index.tsx), so a Home tab and
 * a Chats tab would be two labels for one URL. The Chats tab carries the
 * landing surface instead, and is active on `/`, `/home` and `/c/*`.
 */
/** 56px touch row (h-14) + 1px top border, above the 44px touch floor. */
export const MOBILE_BOTTOM_NAV_HEIGHT = 57;

/** Portal target for the mobile Activity Center trigger, rendered as a nav item. */
export const MOBILE_NAV_ACTIVITY_SLOT_ID = 'mobile-nav-activity-slot';

/** Hosts without a home indicator resolve this to 0px. */
const SAFE_AREA_INSET = 'env(safe-area-inset-bottom, 0px)';

/**
 * How much vertical room the chat pane must reserve while the bar is mounted,
 * so the composer and every route's footer are never occluded by it. Read by
 * `Root`, which owns the pane.
 */
export const MOBILE_BOTTOM_NAV_RESERVATION = `calc(${MOBILE_BOTTOM_NAV_HEIGHT}px + ${SAFE_AREA_INSET})`;

type Destination = {
  id: string;
  to: string;
  title: TranslationKeys;
  icon: ComponentType<{ className?: string }>;
  isActive: (pathname: string) => boolean;
};

/**
 * Routes over labels: every destination targets a route that already exists
 * (see routes/index.tsx) and the icon mirrors what the desktop rail shows for
 * the same surface (useUnifiedSidebarLinks / useSideNavLinks).
 */
const DESTINATIONS: Destination[] = [
  {
    id: 'chats',
    to: '/c/new',
    title: 'com_ui_chats',
    icon: MessagesSquare,
    isActive: (pathname) => pathname === '/' || pathname === '/home' || pathname.startsWith('/c/'),
  },
  {
    id: 'projects',
    to: '/projects',
    title: 'com_ui_projects',
    icon: Folder,
    isActive: (pathname) => pathname.startsWith('/projects'),
  },
  {
    id: 'explore',
    to: '/agents',
    title: 'com_ui_explore',
    icon: BaanzonMark,
    isActive: (pathname) => pathname.startsWith('/agents'),
  },
  {
    id: 'library',
    to: '/library',
    title: 'com_ui_library',
    icon: LibraryBig,
    isActive: (pathname) => pathname.startsWith('/library') || pathname.startsWith('/knowledge'),
  },
  {
    id: 'tools',
    to: '/tools',
    title: 'com_ui_tools',
    icon: Wrench,
    isActive: (pathname) =>
      pathname.startsWith('/tools') ||
      pathname.startsWith('/study') ||
      pathname.startsWith('/office') ||
      pathname.startsWith('/tasks') ||
      pathname.startsWith('/connectors') ||
      pathname.startsWith('/audio-overviews') ||
      pathname.startsWith('/image-editor') ||
      pathname.startsWith('/browser-agent') ||
      pathname.startsWith('/collaboration') ||
      pathname.startsWith('/data-lab') ||
      pathname.startsWith('/deep-research') ||
      pathname.startsWith('/canvas') ||
      pathname.startsWith('/voice') ||
      pathname.startsWith('/workflow') ||
      pathname.startsWith('/developer'),
  },
];

function MobileBottomNav() {
  const localize = useLocalize();
  const { pathname } = useLocation();
  const setPaletteOpen = useSetAtom(commandPaletteOpenAtom);
  const setPaletteTab = useSetAtom(commandPaletteTabAtom);
  /** The same shared reader the drawer uses, so the bar and the drawer can
   *  never disagree about which shell is up. */
  const { isSmallScreen, expanded } = useSidebarState();

  if (!isSmallScreen) {
    return null;
  }

  return (
    <nav
      data-testid="mobile-bottom-nav"
      aria-label={localize('com_nav_mobile_navigation')}
      /** Under the drawer (`DRAWER_Z_INDEX` = 110) and its scrim (109) so the
       *  open drawer layers over the bar; above the `relative z-0` shell. */
      className={cn(
        'fixed inset-x-0 bottom-0 z-40 flex border-t border-border-light bg-surface-primary',
        expanded && 'invisible',
      )}
      style={{ paddingBottom: SAFE_AREA_INSET }}
      /** With the drawer open on top of the bar, the covered tabs must leave
       *  the tab order — the same bracket the pane's own `inert` uses. */
      inert={expanded ? '' : undefined}
    >
      {DESTINATIONS.map(({ id, to, title, icon: Icon, isActive }) => {
        const active = isActive(pathname);
        return (
          <Link
            key={id}
            to={to}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-xs font-medium transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-text-primary',
              active ? 'text-text-primary' : 'text-text-secondary hover:text-text-primary',
            )}
          >
            <Icon className="size-5" aria-hidden="true" />
            <span className="max-w-full truncate px-0.5">{localize(title)}</span>
          </Link>
        );
      })}
      <button
        type="button"
        data-testid="mobile-command-palette-trigger"
        aria-label={localize('com_ui_search')}
        onClick={() => {
          setPaletteTab('all');
          setPaletteOpen(true);
        }}
        className={cn(
          'flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-xs font-medium text-text-secondary transition-colors hover:text-text-primary',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-text-primary',
        )}
      >
        <Search className="size-5" aria-hidden="true" />
        <span className="max-w-full truncate px-0.5">{localize('com_ui_search')}</span>
      </button>
      {/* Activity Center portals its trigger here when the mobile shell is up,
          so it sits in the bar instead of floating over Search / the composer. */}
      <div id={MOBILE_NAV_ACTIVITY_SLOT_ID} className="flex min-w-0 flex-1 empty:hidden" />
    </nav>
  );
}

export default memo(MobileBottomNav);
