import React, { useState } from 'react';
import { useGetTelemetryOptOut, useUpdateTelemetryOptOutMutation } from '~/data-provider';
import { useLocalize } from '~/hooks';

/**
 * Settings > Privacy: the telemetry opt-out. The checkbox reads as "share usage
 * data", so it is the inverse of the stored flag - a checked box is the default
 * state and means capture is on.
 *
 * The writer reads this flag per record, so a change takes effect on the next
 * turn rather than at the next sign-in.
 */
export default function TelemetryOptOut() {
  const localize = useLocalize();
  const { data } = useGetTelemetryOptOut();
  const [optedOut, setOptedOut] = useState<boolean | null>(null);
  const [saved, setSaved] = useState(false);
  const mutation = useUpdateTelemetryOptOutMutation({
    onSuccess: (result) => {
      setOptedOut(result.telemetryOptOut);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    },
  });

  const currentOptOut = optedOut ?? data?.telemetryOptOut ?? false;
  const sharing = !currentOptOut;

  const toggle = () => {
    setSaved(false);
    mutation.mutate(sharing);
  };

  return (
    <div className="flex flex-col gap-2">
      <label className="flex items-start gap-3" htmlFor="telemetryOptOutToggle">
        <input
          id="telemetryOptOutToggle"
          type="checkbox"
          className="mt-1 size-4 accent-accent-primary"
          checked={sharing}
          onChange={toggle}
          disabled={mutation.isPending}
        />
        <span className="text-sm text-text-primary">
          {localize('com_ui_settings_telemetry_label')}
        </span>
      </label>
      <p className="text-xs text-text-secondary" id="telemetryOptOutHint">
        {localize('com_ui_settings_telemetry_hint')}{' '}
        <a
          href="/privacy"
          target="_blank"
          rel="noreferrer"
          className="text-accent-primary hover:underline"
        >
          {localize('com_ui_privacy_policy')}
        </a>
      </p>
      {mutation.isPending && <p className="text-xs text-text-secondary">…</p>}
      {saved && <p className="text-xs text-accent-primary">{localize('com_ui_saved')}</p>}
    </div>
  );
}
