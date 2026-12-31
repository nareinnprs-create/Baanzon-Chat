import { Navigate, useInRouterContext } from 'react-router-dom';
import { Provider } from 'jotai';
import { VoicePanel } from '~/components/Voice';

/**
 * Route shell for Voice.
 *
 * Inside the app router, `/voice` redirects to `/c/new?voice=1` where the
 * unified Diya overlay opens inside the live chat session, so every spoken
 * exchange is recorded in the conversation (and "Continue in chat" lands on
 * the thread). Outside a router (bare route mounts, tests) it renders the full
 * workspace directly with the panel's stateless turn fallback.
 */
export default function VoiceRoute() {
  const inRouter = useInRouterContext();
  if (inRouter) {
    return <Navigate to="/c/new?voice=1" replace={true} />;
  }
  return (
    <Provider>
      <VoicePanel variant="page" />
    </Provider>
  );
}
