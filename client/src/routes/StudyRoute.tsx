import { Provider } from 'jotai';
import { createBackendStudyExecutor, StudyView } from '~/components/Study';

/**
 * Route shell for Study Mode. The backend executor talks to `/api/study` with
 * the session's authenticated `request` client; a per-mount Jotai store keeps
 * the workspace state isolated.
 */
const executor = createBackendStudyExecutor();

export default function StudyRoute() {
  return (
    <Provider>
      <StudyView executor={executor} />
    </Provider>
  );
}
