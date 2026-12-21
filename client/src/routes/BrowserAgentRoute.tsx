import { BrowserAgentView, createBackendBrowserAgentClient } from '~/components/BrowserAgent';

/**
 * Route shell for Browser Agent / Agent Mode. The backend client talks to
 * `/api/browser-agent` with the session's bearer token; the view owns its own
 * per-mount Jotai store.
 */
const client = createBackendBrowserAgentClient();

export default function BrowserAgentRoute() {
  return <BrowserAgentView client={client} />;
}
