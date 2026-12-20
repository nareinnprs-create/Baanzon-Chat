import { ShieldEllipsis } from 'lucide-react';
import { Button, useToastContext } from '@librechat/client';
import { Permissions, PermissionTypes } from 'librechat-data-provider';
import type { PermissionConfig } from '~/components/ui';
import { AdminLayout, localizeKey, useIsAdmin } from '~/components/Admin';
import { useUpdateMarketplacePermissionsMutation } from '~/data-provider';
import { AdminSettingsDialog } from '~/components/ui';
import { useLocalize } from '~/hooks';

const permissions: PermissionConfig[] = [
  { permission: Permissions.USE, labelKey: 'com_ui_marketplace_allow_use' },
];

const MarketplaceAdminSettings = ({
  compact = false,
  panel = false,
}: {
  compact?: boolean;
  panel?: boolean;
}) => {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const isAdmin = useIsAdmin();

  const mutation = useUpdateMarketplacePermissionsMutation({
    onSuccess: () => {
      showToast({ status: 'success', message: localize('com_ui_saved') });
    },
    onError: () => {
      showToast({ status: 'error', message: localize('com_ui_error_save_admin_settings') });
    },
  });

  if (panel && !isAdmin) {
    return null;
  }

  const renderTrigger = () => {
    if (panel) {
      return (
        <Button variant="outline" aria-label={localize('com_ui_admin_settings')}>
          <ShieldEllipsis className="size-4" aria-hidden="true" />
          {localize('com_ui_admin_settings')}
        </Button>
      );
    }
    if (compact) {
      return (
        <Button
          size="icon"
          variant="outline"
          className="rounded-xl bg-presentation duration-0 hover:bg-surface-active-alt"
          aria-label={localize('com_ui_admin_settings')}
        >
          <ShieldEllipsis className="icon-md" aria-hidden="true" />
        </Button>
      );
    }
    return (
      <Button
        variant="outline"
        className="relative h-12 rounded-xl border-border-medium font-medium"
        aria-label={localize('com_ui_admin_settings')}
      >
        <ShieldEllipsis className="cursor-pointer" aria-hidden="true" />
      </Button>
    );
  };

  const trigger = renderTrigger();

  const dialog = (
    <AdminSettingsDialog
      permissionType={PermissionTypes.MARKETPLACE}
      sectionKey="com_ui_marketplace"
      permissions={permissions}
      menuId="marketplace-role-dropdown"
      mutation={mutation}
      trigger={trigger}
      showAdminWarning={false}
    />
  );

  if (panel) {
    return (
      <AdminLayout
        title={localize('com_ui_marketplace')}
        description={localizeKey(localize, 'com_ui_marketplace_admin_desc')}
        icon={ShieldEllipsis}
        actions={dialog}
      />
    );
  }

  return dialog;
};

export default MarketplaceAdminSettings;
