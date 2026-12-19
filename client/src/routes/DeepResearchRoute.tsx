import { useMemo } from 'react';
import { Provider } from 'jotai';
import { createBackendDeepResearchExecutor, DeepResearchView } from '~/components/DeepResearch';
import { useAuthToken } from '~/hooks/AuthContext';

/**
 * Route shell for Deep Research. `createBackendDeepResearchExecutor` talks to
 * the backend `/api/deep-research` endpoints. When the backend is unavailable
 * it surfaces an error the view can retry; the in-memory demo executor is used
 * only when explicitly enabled for development or tests. The run stream
 * authenticates with the session's Bearer token because `EventSource` cannot
 * carry one. The per-mount Jotai store isolates the flow's state from the rest
 * of the app.
 */
export default function DeepResearchRoute() {
  const token = useAuthToken();
  const executor = useMemo(
    () => createBackendDeepResearchExecutor({ getToken: () => token }),
    [token],
  );
  return (
    <Provider>
      <DeepResearchView executor={executor} />
    </Provider>
  );
}
