/* eslint-disable no-nested-ternary */
import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Laptop, ShieldCheck } from 'lucide-react';
import { Alert, Button, Label, Spinner, Switch, useToastContext } from '@librechat/client';
import type { TranslationKeys } from '~/hooks';
import {
  getLoginAlertPreference,
  getPasskeyRegistrationOptions,
  getPasskeyStatus,
  listUserDevices,
  listUserSessions,
  revokeAllUserSessions,
  revokeUserDevice,
  revokeUserSession,
  setLoginAlertPreference,
  verifyPasskeyRegistration,
  type PasskeyStatus,
  type UserDevice,
  type UserSession,
} from '~/data-provider/AccountSecurity';
import { createPasskey, isPasskeyCancelled, isPasskeySupported } from '~/utils/passkeys';
import { useLocalize } from '~/hooks';

function formatTimestamp(value: string | undefined, unknownLabel: string): string {
  if (!value) {
    return unknownLabel;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? unknownLabel : date.toLocaleString();
}

/**
 * Account security surface: active sessions and registered devices can be
 * reviewed and revoked here. Login alerts persist on the server; passkey
 * registration runs WebAuthn in the browser and verifies the attestation on
 * the server.
 */
export default function SecurityDevices() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [sessions, setSessions] = useState<UserSession[]>([]);
  const [devices, setDevices] = useState<UserDevice[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loginAlerts, setLoginAlerts] = useState(true);
  const [loginAlertsBusy, setLoginAlertsBusy] = useState(false);
  const [passkeyStatus, setPasskeyStatus] = useState<PasskeyStatus | null>(null);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeySupported] = useState(() => isPasskeySupported());

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const [nextSessions, nextDevices, nextLoginAlerts] = await Promise.all([
        listUserSessions(),
        listUserDevices(),
        getLoginAlertPreference(),
      ]);
      setSessions(nextSessions);
      setDevices(nextDevices);
      setLoginAlerts(nextLoginAlerts);
    } catch {
      setError(localize('com_ui_security_load_error' as TranslationKeys));
    } finally {
      setIsLoading(false);
    }
  }, [localize]);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);
    Promise.all([listUserSessions(), listUserDevices(), getLoginAlertPreference()])
      .then(([nextSessions, nextDevices, nextLoginAlerts]) => {
        if (cancelled) return;
        setSessions(nextSessions);
        setDevices(nextDevices);
        setLoginAlerts(nextLoginAlerts);
      })
      .catch(() => {
        if (!cancelled) {
          setError(localize('com_ui_security_load_error' as TranslationKeys));
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    getPasskeyStatus()
      .then((status) => {
        if (!cancelled) setPasskeyStatus(status);
      })
      .catch(() => {
        if (!cancelled) setPasskeyStatus({ available: false, enabled: false });
      });
    return () => {
      cancelled = true;
    };
  }, [localize]);

  const handleRevokeSession = async (id: string) => {
    setBusyId(id);
    try {
      await revokeUserSession(id);
      setSessions((current) => current.filter((session) => session.id !== id));
      showToast({
        message: localize('com_ui_security_session_revoked' as TranslationKeys),
        status: 'success',
      });
    } catch {
      showToast({
        message: localize('com_ui_security_session_revoke_error' as TranslationKeys),
        status: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeAll = async () => {
    setBusyId('all');
    try {
      await revokeAllUserSessions();
      setSessions([]);
      showToast({
        message: localize('com_ui_security_sessions_revoked' as TranslationKeys),
        status: 'success',
      });
    } catch {
      showToast({
        message: localize('com_ui_security_session_revoke_error' as TranslationKeys),
        status: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeDevice = async (id: string) => {
    setBusyId(id);
    try {
      await revokeUserDevice(id);
      setDevices((current) =>
        current.map((device) => (device.id === id ? { ...device, isActive: false } : device)),
      );
      showToast({
        message: localize('com_ui_security_device_revoked_toast' as TranslationKeys),
        status: 'success',
      });
    } catch {
      showToast({
        message: localize('com_ui_security_device_revoke_error' as TranslationKeys),
        status: 'error',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleLoginAlerts = async (checked: boolean) => {
    setLoginAlertsBusy(true);
    try {
      const saved = await setLoginAlertPreference(checked);
      setLoginAlerts(saved);
    } catch {
      showToast({
        message: localize('com_ui_error'),
        status: 'error',
      });
    } finally {
      setLoginAlertsBusy(false);
    }
  };

  const handleRegisterPasskey = async () => {
    if (passkeyBusy) {
      return;
    }
    if (!passkeySupported) {
      showToast({
        message: localize('com_ui_security_passkeys_unsupported_browser' as TranslationKeys),
        status: 'error',
      });
      return;
    }
    setPasskeyBusy(true);
    try {
      const options = await getPasskeyRegistrationOptions();
      const attestation = await createPasskey(options);
      const result = await verifyPasskeyRegistration(attestation);
      if (!result?.verified) {
        throw new Error('Passkey registration was not verified');
      }
      showToast({
        message: localize('com_ui_security_passkeys_register_success' as TranslationKeys),
        status: 'success',
      });
      try {
        setPasskeyStatus(await getPasskeyStatus());
      } catch {
        // Status refresh is best-effort; registration already succeeded.
      }
    } catch (error) {
      if (isPasskeyCancelled(error)) {
        return;
      }
      showToast({
        message: localize('com_ui_security_passkeys_register_error' as TranslationKeys),
        status: 'error',
      });
    } finally {
      setPasskeyBusy(false);
    }
  };

  const unknown = localize('com_ui_security_session_unknown' as TranslationKeys);

  return (
    <div className="flex flex-col gap-5" data-testid="security-devices">
      <div>
        <h3 className="flex items-center gap-2 text-sm font-medium text-text-primary">
          <ShieldCheck className="size-4" aria-hidden="true" />
          {localize('com_ui_security_sessions_devices' as TranslationKeys)}
        </h3>
        <p className="mt-1 text-xs text-text-secondary">
          {localize('com_ui_security_sessions_devices_description' as TranslationKeys)}
        </p>
      </div>

      {isLoading ? (
        <div role="status" className="flex items-center gap-2 py-4 text-sm text-text-secondary">
          <Spinner className="size-4" aria-hidden="true" />
          {localize('com_ui_loading')}
        </div>
      ) : error != null ? (
        <Alert variant="error" role="alert">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{error}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => void load()}>
              {localize('com_ui_retry')}
            </Button>
          </div>
        </Alert>
      ) : (
        <>
          <section className="rounded-lg border border-border-light p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-medium text-text-primary">
                {localize('com_ui_security_sessions_heading' as TranslationKeys)}
              </h4>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={sessions.length === 0 || busyId != null}
                onClick={() => void handleRevokeAll()}
                title={localize('com_ui_security_revoke_all_hint' as TranslationKeys)}
              >
                {localize('com_ui_security_revoke_all' as TranslationKeys)}
              </Button>
            </div>
            {sessions.length === 0 ? (
              <p className="mt-2 text-xs text-text-secondary">
                {localize('com_ui_security_sessions_empty' as TranslationKeys)}
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-border-light">
                {sessions.map((session) => (
                  <li
                    key={session.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                    data-testid={`security-session-${session.id}`}
                  >
                    <div className="min-w-0 text-xs text-text-secondary">
                      <p className="font-mono text-text-primary">{session.id}</p>
                      <p>
                        {localize('com_ui_security_session_created' as TranslationKeys, {
                          0: formatTimestamp(session.createdAt, unknown),
                        })}
                        {' · '}
                        {localize('com_ui_security_session_last_seen' as TranslationKeys, {
                          0: formatTimestamp(session.lastSeenAt, unknown),
                        })}
                      </p>
                      {session.expiresAt != null && (
                        <p>
                          {localize('com_ui_security_session_expires' as TranslationKeys, {
                            0: formatTimestamp(session.expiresAt, unknown),
                          })}
                        </p>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busyId === session.id}
                      onClick={() => void handleRevokeSession(session.id)}
                      aria-label={`${localize('com_ui_security_revoke' as TranslationKeys)} ${session.id}`}
                    >
                      {localize('com_ui_security_revoke' as TranslationKeys)}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-lg border border-border-light p-3">
            <h4 className="flex items-center gap-2 text-sm font-medium text-text-primary">
              <Laptop className="size-4" aria-hidden="true" />
              {localize('com_ui_security_devices_heading' as TranslationKeys)}
            </h4>
            {devices.length === 0 ? (
              <p className="mt-2 text-xs text-text-secondary">
                {localize('com_ui_security_devices_empty' as TranslationKeys)}
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-border-light">
                {devices.map((device) => {
                  const name = device.deviceName || device.deviceId || device.id;
                  const meta = [device.platform, device.os, device.browser]
                    .filter(Boolean)
                    .join(' · ');
                  return (
                    <li
                      key={device.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2"
                      data-testid={`security-device-${device.id}`}
                    >
                      <div className="min-w-0 text-xs text-text-secondary">
                        <p className="text-sm font-medium text-text-primary">
                          {name}{' '}
                          <span className="rounded-full border border-border-light px-1.5 py-0.5 text-[11px] font-normal">
                            {device.isActive
                              ? localize('com_ui_security_device_active' as TranslationKeys)
                              : localize('com_ui_security_device_revoked' as TranslationKeys)}
                          </span>
                        </p>
                        {meta && <p>{meta}</p>}
                        {device.lastSeenAt != null && (
                          <p>
                            {localize('com_ui_security_device_last_seen' as TranslationKeys, {
                              0: formatTimestamp(device.lastSeenAt, unknown),
                            })}
                          </p>
                        )}
                      </div>
                      {device.isActive && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={busyId === device.id}
                          onClick={() => void handleRevokeDevice(device.id)}
                          aria-label={`${localize('com_ui_security_revoke' as TranslationKeys)} ${name}`}
                        >
                          {localize('com_ui_security_revoke' as TranslationKeys)}
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}

      <section className="rounded-lg border border-border-light p-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <Label
              htmlFor="security-login-alerts"
              className="text-sm font-medium text-text-primary"
            >
              {localize('com_ui_security_login_alerts' as TranslationKeys)}
            </Label>
            <p className="mt-0.5 text-xs text-text-secondary">
              {localize('com_ui_security_login_alerts_description' as TranslationKeys)}
            </p>
          </div>
          <Switch
            id="security-login-alerts"
            checked={loginAlerts}
            onCheckedChange={(checked) => void handleLoginAlerts(checked)}
            disabled={loginAlertsBusy}
            aria-label={localize('com_ui_security_login_alerts' as TranslationKeys)}
          />
        </div>
        <p className="mt-2 text-[11px] text-text-tertiary">
          {localize('com_ui_security_login_alerts_local_note' as TranslationKeys)}
        </p>
      </section>

      <section className="rounded-lg border border-border-light p-3">
        <h4 className="flex items-center gap-2 text-sm font-medium text-text-primary">
          <KeyRound className="size-4" aria-hidden="true" />
          {localize('com_ui_security_passkeys_heading' as TranslationKeys)}
        </h4>
        <p className="mt-1 text-xs text-text-secondary">
          {localize('com_ui_security_passkeys_description' as TranslationKeys)}
        </p>
        {passkeyStatus?.available !== true && (
          <p
            className="mt-2 text-xs text-text-secondary"
            data-testid="security-passkeys-unavailable"
          >
            {localize('com_ui_security_passkeys_unavailable' as TranslationKeys)}
          </p>
        )}
        {passkeyStatus?.available === true && !passkeySupported && (
          <p
            className="mt-2 text-xs text-text-secondary"
            data-testid="security-passkeys-unsupported-browser"
          >
            {localize('com_ui_security_passkeys_unsupported_browser' as TranslationKeys)}
          </p>
        )}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-2"
          data-testid="security-passkeys-register"
          disabled={passkeyStatus?.available !== true || !passkeySupported || passkeyBusy}
          onClick={() => void handleRegisterPasskey()}
        >
          {passkeyBusy ? (
            <Spinner className="size-4" aria-hidden="true" />
          ) : (
            localize('com_ui_security_passkeys_button' as TranslationKeys)
          )}
        </Button>
      </section>
    </div>
  );
}
