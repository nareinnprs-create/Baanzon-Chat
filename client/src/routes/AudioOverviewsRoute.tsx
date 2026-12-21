import { useMemo } from 'react';
import { Provider } from 'jotai';
import { AudioOverviewsView, createAudioOverviewsClient } from '~/components/AudioOverviews';
import { useAuthToken } from '~/hooks/AuthContext';

/**
 * Route shell for Audio Overviews. The client authenticates through the
 * session Bearer token and refreshes on 401 (same transport as Voice); the
 * per-mount Jotai Provider isolates the library and playback state from the
 * rest of the app.
 */
export default function AudioOverviewsRoute() {
  const token = useAuthToken();
  const client = useMemo(() => createAudioOverviewsClient({ token }), [token]);
  return (
    <Provider>
      <AudioOverviewsView client={client} />
    </Provider>
  );
}
