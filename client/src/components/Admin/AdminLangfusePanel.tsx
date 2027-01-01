import { Activity } from 'lucide-react';
import LangfuseConnection from '~/components/Nav/SettingsTabs/Integrations/LangfuseConnection';
import { AdminLayout, localizeKey, useIsAdmin } from './index';
import { useLocalize } from '~/hooks';

/**
 * Admin view of the per-tenant Langfuse connection. The underlying component
 * already talks to the admin Langfuse endpoints (`/api/admin/langfuse/connection`
 * and `/test`), so this panel only supplies the admin console frame.
 */
export default function AdminLangfusePanel() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();

  if (!isAdmin) {
    return null;
  }

  return (
    <AdminLayout
      title={localizeKey(localize, 'com_ui_langfuse_title')}
      description={localizeKey(localize, 'com_ui_langfuse_beta_info')}
      icon={Activity}
    >
      <div className="rounded-xl border border-border-light bg-surface-primary p-4">
        <LangfuseConnection />
      </div>
    </AdminLayout>
  );
}
