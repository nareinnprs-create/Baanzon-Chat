import { useContext } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { buildLoginRedirectUrl } from 'librechat-data-provider';
import { AuthContext, AuthContextProvider, useAuthContext } from '~/hooks/AuthContext';
import { localizeOrFallback } from '~/components/ChatFirst/utils';
import useLocalize from '~/hooks/useLocalize';
import ShareTargetHandler, { parseShareParams } from './ShareTargetHandler';

function ShareTargetRouteContent() {
  const localize = useLocalize();
  const copy = (key: string, fallback: string): string =>
    localizeOrFallback(localize, key, fallback);
  const { isAuthenticated, isAuthReady } = useAuthContext();
  const location = useLocation();
  const navigate = useNavigate();

  if (!isAuthReady) {
    return (
      <div className="grid min-h-[100dvh] place-items-center bg-surface-primary px-4">
        <p role="status" className="text-sm text-text-secondary">
          {copy('com_ui_loading', 'Loading...')}
        </p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <Navigate
        to={buildLoginRedirectUrl(location.pathname, location.search, location.hash)}
        replace
      />
    );
  }

  if (parseShareParams(location.search) == null) {
    return <Navigate to="/c/new" replace />;
  }

  return (
    <main className="mx-auto flex min-h-[100dvh] w-full max-w-xl flex-col justify-center gap-4 px-4 py-8">
      <h1 className="text-lg font-semibold text-text-primary">
        {copy('com_ui_share_target', 'Shared with Baanzon')}
      </h1>
      <ShareTargetHandler
        search={location.search}
        onDismiss={() => navigate('/c/new', { replace: true })}
        className="rounded-xl border border-border-light"
      />
    </main>
  );
}

/**
 * Landing route for the manifest `share_target` (`/share`). Self-contained so it
 * can be mounted as a top-level public route (adds an optional auth context) or
 * inside the authenticated shell; unauthenticated visitors go to `/login` with
 * `redirect_to` preserving the shared query so the payload survives sign-in.
 */
export default function ShareTargetRoute() {
  const existingAuth = useContext(AuthContext);
  if (existingAuth != null) {
    return <ShareTargetRouteContent />;
  }
  return (
    <AuthContextProvider authConfig={{ loginRedirect: '/login', optional: true }}>
      <ShareTargetRouteContent />
    </AuthContextProvider>
  );
}
