import { useEffect, useState } from 'react';
import { dataService } from 'librechat-data-provider';
import { Button, Label, Switch, useToastContext } from '@librechat/client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { TNotificationPreferences, TNotificationType } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import i18n from '~/locales/i18n';

const TYPES: readonly TNotificationType[] = [
  'system',
  'agent_run',
  'mention',
  'share',
  'schedule',
  'knowledge',
];
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

/**
 * Per-event notification preferences: which event types to mute, quiet hours in
 * the viewer's local time, and the daily email digest.
 */
export default function NotificationPreferences() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const queryClient = useQueryClient();
  const [muted, setMuted] = useState<TNotificationType[]>([]);
  const [quietEnabled, setQuietEnabled] = useState(false);
  const [quietStart, setQuietStart] = useState(22);
  const [quietEnd, setQuietEnd] = useState(7);
  const [digest, setDigest] = useState<'off' | 'daily'>('off');

  const { data } = useQuery({
    queryKey: ['notification-preferences'],
    queryFn: () => dataService.getNotificationPreferences(),
  });

  const {
    data: digestPreview,
    isLoading: digestLoading,
    isError: digestError,
  } = useQuery({
    queryKey: ['notification-digest'],
    queryFn: () => dataService.getNotificationDigest(),
    enabled: data != null,
    retry: false,
  });

  useEffect(() => {
    const prefs = data?.preferences;
    if (!prefs) {
      return;
    }
    setMuted(prefs.mutedTypes ?? []);
    setQuietEnabled(prefs.quietHours != null);
    if (prefs.quietHours) {
      setQuietStart(prefs.quietHours.start);
      setQuietEnd(prefs.quietHours.end);
    }
    setDigest(prefs.digest === 'daily' ? 'daily' : 'off');
  }, [data]);

  const mutation = useMutation({
    mutationFn: (payload: TNotificationPreferences) =>
      dataService.updateNotificationPreferences(payload),
    onSuccess: (result) => {
      queryClient.setQueryData(['notification-preferences'], result);
      showToast({ message: localize('com_ui_preferences_updated'), status: 'success' });
    },
    onError: () => {
      showToast({ message: localize('com_ui_error_updating_preferences'), status: 'error' });
    },
  });

  const toggleMuted = (type: TNotificationType, mutedNow: boolean) => {
    setMuted((prev) => (mutedNow ? [...new Set([...prev, type])] : prev.filter((t) => t !== type)));
  };

  const save = () => {
    mutation.mutate({
      mutedTypes: muted,
      quietHours: quietEnabled ? { start: quietStart, end: quietEnd } : null,
      timezoneOffset: new Date().getTimezoneOffset() * -1,
      digest,
      locale: i18n.language || 'en',
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="text-sm font-medium text-text-primary">
          {localize('com_ui_notification_mute_title')}
        </h3>
        <p className="text-xs text-text-secondary">
          {localize('com_ui_notification_mute_description')}
        </p>
        <div className="mt-2 flex flex-col gap-2">
          {TYPES.map((type) => (
            <label key={type} className="flex items-center gap-2 text-sm text-text-primary">
              <input
                type="checkbox"
                checked={muted.includes(type)}
                onChange={(event) => toggleMuted(type, event.target.checked)}
              />
              {localize(`com_ui_notification_type_${type}`)}
            </label>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-4">
          <div>
            <Label htmlFor="quiet-hours-switch" className="text-sm font-medium text-text-primary">
              {localize('com_ui_notification_quiet_hours')}
            </Label>
            <p className="text-xs text-text-secondary">
              {localize('com_ui_notification_quiet_hours_description')}
            </p>
          </div>
          <Switch
            id="quiet-hours-switch"
            checked={quietEnabled}
            onCheckedChange={setQuietEnabled}
            aria-label={localize('com_ui_notification_quiet_hours')}
          />
        </div>
        {quietEnabled && (
          <div className="flex items-center gap-2 text-sm text-text-primary">
            <label className="flex items-center gap-1">
              {localize('com_ui_notification_quiet_start')}
              <select
                aria-label={localize('com_ui_notification_quiet_start')}
                value={quietStart}
                onChange={(event) => setQuietStart(Number(event.target.value))}
                className="rounded-md border border-border-light bg-surface-primary px-2 py-1"
              >
                {HOURS.map((hour) => (
                  <option key={hour} value={hour}>
                    {String(hour).padStart(2, '0')}:00
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-1">
              {localize('com_ui_notification_quiet_end')}
              <select
                aria-label={localize('com_ui_notification_quiet_end')}
                value={quietEnd}
                onChange={(event) => setQuietEnd(Number(event.target.value))}
                className="rounded-md border border-border-light bg-surface-primary px-2 py-1"
              >
                {HOURS.map((hour) => (
                  <option key={hour} value={hour}>
                    {String(hour).padStart(2, '0')}:00
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor="notification-digest" className="text-sm font-medium text-text-primary">
          {localize('com_ui_notification_digest')}
        </Label>
        <select
          id="notification-digest"
          value={digest}
          onChange={(event) => setDigest(event.target.value === 'daily' ? 'daily' : 'off')}
          className="w-fit rounded-md border border-border-light bg-surface-primary px-2 py-1 text-sm text-text-primary"
        >
          <option value="off">{localize('com_ui_notification_digest_off')}</option>
          <option value="daily">{localize('com_ui_notification_digest_daily')}</option>
        </select>
      </div>

      {data != null && (
        <section
          aria-labelledby="notification-digest-preview-heading"
          className="flex flex-col gap-1 rounded-md border border-border-light bg-surface-secondary p-3"
        >
          <h4
            id="notification-digest-preview-heading"
            className="text-sm font-medium text-text-primary"
          >
            {localize('com_ui_notification_digest_preview')}
          </h4>
          {(() => {
            if (digestLoading) {
              return (
                <p role="status" aria-live="polite" className="text-xs text-text-secondary">
                  {localize('com_ui_notification_digest_preview_loading')}
                </p>
              );
            }
            if (digestError) {
              return (
                <p role="alert" className="text-xs text-text-secondary">
                  {localize('com_ui_notification_digest_preview_error')}
                </p>
              );
            }
            if (digestPreview?.digest == null) {
              return (
                <p className="text-xs text-text-secondary">
                  {localize('com_ui_notification_digest_preview_empty')}
                </p>
              );
            }
            return (
              <div className="flex flex-col gap-1" data-testid="notification-digest-preview">
                <p className="text-sm font-medium text-text-primary">
                  {digestPreview.digest.title}
                </p>
                <p className="whitespace-pre-wrap text-xs text-text-secondary">
                  {digestPreview.digest.body}
                </p>
                {digestPreview.due && digestPreview.preferences.digest === 'daily' && (
                  <p className="text-xs text-text-tertiary">
                    {localize('com_ui_notification_digest_due')}
                  </p>
                )}
              </div>
            );
          })()}
        </section>
      )}

      <Button
        type="button"
        variant="submit"
        size="sm"
        className="w-fit"
        onClick={save}
        disabled={mutation.isLoading}
        data-testid="save-notification-preferences"
      >
        {localize('com_ui_save')}
      </Button>
    </div>
  );
}
