import { Provider } from 'jotai';
import { OfficeWorkspace } from '~/components/Office';
import { useAuthContext } from '~/hooks';

/**
 * Route shell for Docs / Slides / Sheets. A per-account Jotai provider keeps
 * workspace state local to the page and resets when the signed-in user changes.
 */
export default function OfficeRoute() {
  const { user } = useAuthContext();
  return (
    <Provider key={user?.id ?? 'guest'}>
      <div className="h-full w-full">
        <OfficeWorkspace />
      </div>
    </Provider>
  );
}
