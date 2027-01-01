import { useEffect, useState } from 'react';
import { Switch, useToastContext } from '@librechat/client';
import { getPushSubscription, subscribeToPush, unsubscribeFromPush } from '~/lib/webPush';
import { useGetPushConfig } from '~/data-provider';
import { useLocalize } from '~/hooks';

/**
 * Web Push toggle for the General settings tab. Self-gating: renders nothing
 * unless the server reports the feature available (`/api/push` enabled + key).
 */
export default function PushNotificationsToggle() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const { data: pushConfig, isLoading } = useGetPushConfig();
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const pushAvailable = pushConfig?.enabled === true && Boolean(pushConfig.publicKey);
  const pushSupported =
    typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window;
  const permissionDenied =
    typeof Notification !== 'undefined' && Notification.permission === 'denied';

  useEffect(() => {
    if (!pushAvailable) {
      return;
    }
    let cancelled = false;
    void getPushSubscription().then((subscription) => {
      if (!cancelled) {
        setEnabled(subscription != null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pushAvailable]);

  if (isLoading || pushConfig?.enabled !== true || !pushConfig.publicKey) {
    return null;
  }

  const onToggle = async (checked: boolean) => {
    setBusy(true);
    try {
      if (checked) {
        await subscribeToPush(pushConfig.publicKey!);
        setEnabled(true);
        showToast({ message: localize('com_ui_push_enabled'), status: 'success' });
      } else {
        await unsubscribeFromPush();
        setEnabled(false);
        showToast({ message: localize('com_ui_push_disabled'), status: 'success' });
      }
    } catch (err) {
      const denied = err instanceof Error && err.message === 'Notification permission denied';
      showToast({
        message: localize(
          denied ? 'com_ui_push_permission_denied' : 'com_ui_error_updating_preferences',
        ),
        status: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  let disabledReason: string | null = null;
  if (!pushSupported) {
    disabledReason = localize('com_ui_push_notifications_unsupported');
  } else if (permissionDenied) {
    disabledReason = localize('com_ui_push_permission_denied');
  }

  return (
    <div className="flex items-center justify-between">
      <div>
        <div id="push-notifications-label">{localize('com_ui_push_notifications')}</div>
        <div id="push-notifications-description" className="mt-1 text-xs text-text-secondary">
          {disabledReason ?? localize('com_ui_push_notifications_description')}
        </div>
      </div>
      <Switch
        checked={enabled}
        onCheckedChange={onToggle}
        disabled={busy || disabledReason != null}
        aria-labelledby="push-notifications-label"
        aria-describedby="push-notifications-description"
      />
    </div>
  );
}
