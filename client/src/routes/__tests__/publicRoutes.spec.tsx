import type { ReactNode } from 'react';

jest.mock('~/components/Auth', () => ({
  Login: () => null,
  VerifyEmail: () => null,
  Registration: () => null,
  ResetPassword: () => null,
  ApiErrorWatcher: () => null,
  TwoFactorScreen: () => null,
  RequestPasswordReset: () => null,
}));
jest.mock('~/components/Agents/MarketplaceContext', () => ({
  MarketplaceProvider: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('~/components/Agents/Marketplace', () => () => null);
jest.mock('~/components/OAuth', () => ({
  OAuthSuccess: () => null,
  OAuthError: () => null,
}));
jest.mock('~/hooks/AuthContext', () => ({
  AuthContextProvider: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('../RouteErrorBoundary', () => () => null);
jest.mock('../Layouts/Startup', () => () => null);
jest.mock('../Layouts/Login', () => () => null);
jest.mock('../Dashboard', () => ({
  __esModule: true,
  default: { path: 'dashboard', element: null },
}));
jest.mock('../ShareRoute', () => ({ __esModule: true, default: () => null }));
jest.mock('../ChatRoute', () => ({ __esModule: true, default: () => null }));
jest.mock('../Search', () => ({ __esModule: true, default: () => null }));
jest.mock('../Root', () => ({ __esModule: true, default: () => null }));

import { router } from '../index';

type RouteNode = {
  path?: string;
  lazy?: () => Promise<{ Component: unknown }>;
  children?: RouteNode[];
};

const routeTable = (router as unknown as { routes: RouteNode[] }).routes;

function flatten(nodes: RouteNode[] = routeTable): RouteNode[] {
  return nodes.flatMap((node) => [node, ...flatten(node.children ?? [])]);
}

function findRoute(path: string): RouteNode {
  const node = flatten().find((entry) => entry.path === path);
  if (node == null) {
    throw new Error(`route "${path}" is not registered`);
  }
  return node;
}

describe('public and new page route wiring', () => {
  it.each([
    '/help',
    '/docs',
    '/status',
    '/changelog',
    '/trust-center',
    '/dpa',
    '/subprocessors',
    '/sla',
    '/support',
    '/share',
    'notifications',
    'onboarding',
    'admin/flags',
    'admin/console',
  ])('registers %s as a lazy route', (path) => {
    expect(typeof findRoute(path).lazy).toBe('function');
  });

  it('places authenticated pages inside the shell and keeps trust pages public', () => {
    const topLevelPaths = routeTable.map((route) => route.path);
    for (const path of ['notifications', 'onboarding', 'admin/flags', 'admin/console']) {
      expect(findRoute(path)).toBeDefined();
      expect(topLevelPaths).not.toContain(path);
    }
    for (const path of ['/trust-center', '/dpa', '/subprocessors', '/sla', '/support']) {
      expect(topLevelPaths).toContain(path);
    }
  });

  it('keeps /share/:shareId alongside the new /share share-target route', () => {
    expect(findRoute('share/:shareId')).toBeDefined();
    expect(findRoute('/share')).toBeDefined();
  });
});
