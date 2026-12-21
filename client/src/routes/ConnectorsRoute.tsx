import { Provider } from 'jotai';
import { ConnectorsView } from '~/components/Connectors';

/**
 * Route shell for the Connectors workspace. The per-mount Jotai store isolates
 * selection, filter and tool-run state from the rest of the app.
 */
export default function ConnectorsRoute() {
  return (
    <Provider>
      <ConnectorsView />
    </Provider>
  );
}
