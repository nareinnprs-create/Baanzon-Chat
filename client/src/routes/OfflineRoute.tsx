import { WorkspaceShell } from '~/components/Workspace';
import { OfflineSettings } from '~/components/Offline';

/** Route shell for offline/low-data settings and cache controls. */
export default function OfflineRoute() {
  return (
    <WorkspaceShell
      title="Offline & Low-Data"
      description="Queue actions offline, clear cached workspace data and reduce data usage on 2G or Save-Data connections."
      contentClassName="p-4 sm:p-6"
    >
      <div className="mx-auto max-w-2xl">
        <OfflineSettings />
      </div>
    </WorkspaceShell>
  );
}
