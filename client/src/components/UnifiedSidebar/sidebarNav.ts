import { Folder } from 'lucide-react';
import type { NavLink } from '~/common';
import BaanzonMark from '~/components/ui/BaanzonMark';

export type SidebarDestination = NavLink & { route?: string };

/** Routes that exist as standalone surfaces rather than side-panel components. */
const ROUTE_BY_ID: Record<string, string> = {
  projects: '/projects',
  'agents-marketplace': '/agents',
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

const ROUTE_LINK_IDS = new Set([
  'knowledge',
  'insights',
  'data-lab',
  'deep-research',
  'canvas',
  'voice',
  'workflow',
  'connectors',
  'study',
  'tasks',
  'office',
  'audio-overviews',
  'image-editor',
  'browser-agent',
  'collaboration',
  'developer',
]);

/**
 * Groups the hook-produced links into the four primary destinations and the
 * secondary Tools group. The links themselves still come from
 * `useUnifiedSidebarLinks`/`useSideNavLinks`, so permission gating is untouched.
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

  const knowledge = links.find((link) => link.id === 'knowledge');
  const primaryIds = new Set<string>(['conversations']);

  primary.push({
    id: 'projects',
    title: 'com_ui_projects',
    label: '',
    icon: Folder,
    route: ROUTE_BY_ID.projects,
  });
  primary.push({
    id: 'agents-marketplace',
    title: 'com_ui_agents',
    label: '',
    icon: BaanzonMark,
    route: ROUTE_BY_ID['agents-marketplace'],
  });
  if (knowledge != null) {
    primaryIds.add(knowledge.id);
    primary.push({ ...knowledge, route: ROUTE_BY_ID.knowledge });
  }

  const tools = links
    .filter((link) => !primaryIds.has(link.id))
    .map((link): SidebarDestination => {
      const destination: SidebarDestination = link;
      if (ROUTE_LINK_IDS.has(destination.id) && destination.route == null) {
        return { ...destination, route: ROUTE_BY_ID[destination.id] };
      }
      return destination;
    });

  return { primary, tools };
}

/** Route-backed destinations win on the current path; panel links follow the active panel. */
export function isSidebarDestinationActive(
  destination: SidebarDestination,
  effectiveActive: string,
  pathname: string,
): boolean {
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
