import { Folder, LibraryBig, Wrench } from 'lucide-react';
import { CHAT_FIRST_TOOLS } from 'librechat-data-provider';
import type { NavLink } from '~/common';
import BaanzonMark from '~/components/ui/BaanzonMark';

export type SidebarDestination = NavLink & { route?: string };

/** Routes that exist as standalone surfaces rather than side-panel components. */
const ROUTE_BY_ID: Record<string, string> = {
  projects: '/projects',
  library: '/library',
  'agents-marketplace': '/agents',
  'tools-hub': '/tools',
  knowledge: '/knowledge',
  insights: '/insights',
  'data-lab': '/data-lab',
  'deep-research': '/deep-research',
  canvas: '/canvas',
  voice: '/voice',
  workflow: '/workflow',
  connectors: '/connectors',
  study: '/study',
  tasks: '/tasks',
  office: '/office',
  'audio-overviews': '/audio-overviews',
  'image-editor': '/image-editor',
  'browser-agent': '/browser-agent',
  collaboration: '/collaboration',
  developer: '/developer',
};

const CHAT_FIRST_ROUTES = new Set(CHAT_FIRST_TOOLS.map((tool) => tool.route));

/**
 * Collapses the rail to five primary destinations: Chat, Projects, Library,
 * Agents and the Tools Hub. Every individual tool lives inside the hub (or is
 * reached from chat), so adding a feature no longer adds a rail icon.
 */
export function buildSidebarGroups(links: NavLink[]): {
  primary: SidebarDestination[];
  tools: SidebarDestination[];
} {
  const primary: SidebarDestination[] = [];
  const conversations = links.find((link) => link.id === 'conversations');
  if (conversations != null) {
    primary.push(conversations);
  }

  primary.push(
    {
      id: 'projects',
      title: 'com_ui_projects',
      label: '',
      icon: Folder,
      route: ROUTE_BY_ID.projects,
    },
    {
      id: 'library',
      title: 'com_ui_library',
      label: '',
      icon: LibraryBig,
      route: ROUTE_BY_ID.library,
    },
    {
      id: 'agents-marketplace',
      title: 'com_ui_agents',
      label: '',
      icon: BaanzonMark,
      route: ROUTE_BY_ID['agents-marketplace'],
    },
    {
      id: 'tools-hub',
      title: 'com_ui_tools',
      label: '',
      icon: Wrench,
      route: ROUTE_BY_ID['tools-hub'],
    },
  );

  return { primary, tools: [] };
}

/** Route-backed destinations win on the current path; panel links follow the active panel. */
export function isSidebarDestinationActive(
  destination: SidebarDestination,
  effectiveActive: string,
  pathname: string,
): boolean {
  if (destination.id === 'tools-hub') {
    return (
      pathname === ROUTE_BY_ID['tools-hub'] ||
      pathname.startsWith(`${ROUTE_BY_ID['tools-hub']}/`) ||
      Array.from(CHAT_FIRST_ROUTES).some(
        (route) => pathname === route || pathname.startsWith(`${route}/`),
      )
    );
  }
  if (destination.id === 'library') {
    return (
      pathname === ROUTE_BY_ID.library ||
      pathname.startsWith(`${ROUTE_BY_ID.library}/`) ||
      pathname.startsWith('/knowledge')
    );
  }
  if (destination.route != null) {
    return pathname === destination.route || pathname.startsWith(`${destination.route}/`);
  }
  if (pathname.startsWith('/insights')) {
    return destination.id === 'insights';
  }
  return destination.id === effectiveActive;
}

export function getActiveRouteId(pathname: string): string | undefined {
  if (pathname === '/projects' || pathname.startsWith('/projects/')) {
    return 'projects';
  }
  if (pathname === '/agents' || pathname.startsWith('/agents/')) {
    return 'agents-marketplace';
  }
  if (pathname === '/knowledge' || pathname.startsWith('/knowledge/')) {
    return 'knowledge';
  }
  return undefined;
}

/**
 * Opens the existing settings dialog through the same account-menu triggers
 * the keyboard shortcuts and command palette use, so there is one opener.
 */
export function openSettingsDialog(): void {
  const trigger = document.querySelector<HTMLElement>('[data-testid="nav-user"]');
  if (trigger == null) {
    return;
  }
  if (trigger.getAttribute('aria-expanded') !== 'true') {
    trigger.click();
    window.setTimeout(() => {
      document.querySelector<HTMLElement>('[data-testid="nav-settings"]')?.click();
    }, 150);
    return;
  }
  document.querySelector<HTMLElement>('[data-testid="nav-settings"]')?.click();
}
