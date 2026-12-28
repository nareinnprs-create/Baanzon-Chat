import { CameraScanButton, OfflineSettings } from '~/components/Offline';
import { localizeOrFallback } from '~/components/ChatFirst/utils';
import { WorkspaceShell } from '~/components/Workspace';
import useLocalize from '~/hooks/useLocalize';

/** Route shell for offline/low-data settings, camera scan and cache controls. */
export default function OfflineRoute() {
  const localize = useLocalize();
  const copy = (key: string, fallback: string): string =>
    localizeOrFallback(localize, key, fallback);
  return (
    <WorkspaceShell
      title={copy('com_ui_offline_settings_title', 'Offline & low-data')}
      description={copy(
        'com_ui_offline_route_description',
        'Queue actions offline, clear cached workspace data and reduce data usage on 2G or Save-Data connections.',
      )}
      contentClassName="p-4 sm:p-6"
    >
      <div className="mx-auto flex max-w-2xl flex-col gap-4">
        <section
          aria-label={copy('com_ui_scan_document', 'Scan document')}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-light bg-surface-primary p-4"
        >
          <p className="text-xs text-text-secondary">
            {copy(
              'com_ui_offline_scan_hint',
              'Capture a document photo with your camera to scan it on this device.',
            )}
          </p>
          <CameraScanButton />
        </section>
        <OfflineSettings />
      </div>
    </WorkspaceShell>
  );
}
