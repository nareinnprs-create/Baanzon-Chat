import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SecurityDevices from '../SecurityDevices';

const mockListSessions = jest.fn();
const mockListDevices = jest.fn();
const mockRevokeSession = jest.fn();
const mockRevokeAll = jest.fn();
const mockRevokeDevice = jest.fn();
const mockGetLoginAlerts = jest.fn();
const mockSetLoginAlerts = jest.fn();
const mockGetPasskeyStatus = jest.fn();
const mockShowToast = jest.fn();
const mockLocalize = (key: string) => key;

jest.mock('~/data-provider/AccountSecurity', () => ({
  listUserSessions: () => mockListSessions(),
  listUserDevices: () => mockListDevices(),
  revokeUserSession: (id: string) => mockRevokeSession(id),
  revokeAllUserSessions: () => mockRevokeAll(),
  revokeUserDevice: (id: string) => mockRevokeDevice(id),
  getLoginAlertPreference: () => mockGetLoginAlerts(),
  setLoginAlertPreference: (value: boolean) => mockSetLoginAlerts(value),
  getPasskeyStatus: () => mockGetPasskeyStatus(),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => mockLocalize,
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

const session = {
  id: 'sess-1',
  createdAt: '2026-01-01T10:00:00.000Z',
  lastSeenAt: '2026-01-02T10:00:00.000Z',
  expiresAt: '2026-02-01T10:00:00.000Z',
};

const device = {
  id: 'dev-1',
  deviceName: 'Pixel 9',
  platform: 'android',
  browser: 'Chrome',
  lastSeenAt: '2026-01-02T10:00:00.000Z',
  isActive: true,
};

describe('SecurityDevices', () => {
  beforeEach(() => {
    localStorage.clear();
    mockListSessions.mockReset().mockResolvedValue([session]);
    mockListDevices.mockReset().mockResolvedValue([device]);
    mockRevokeSession.mockReset().mockResolvedValue(undefined);
    mockRevokeAll.mockReset().mockResolvedValue(1);
    mockRevokeDevice.mockReset().mockResolvedValue(undefined);
    mockGetLoginAlerts.mockReset().mockResolvedValue(true);
    mockSetLoginAlerts.mockReset().mockImplementation(async (value: boolean) => value);
    mockGetPasskeyStatus.mockReset().mockResolvedValue({
      available: false,
      enabled: false,
      reason: 'webauthn_dependency_missing',
      requiredDependency: '@simplewebauthn/server',
    });
    mockShowToast.mockReset();
  });

  it('lists sessions and devices and shows the passkey unavailable state', async () => {
    render(<SecurityDevices />);
    expect(await screen.findByTestId('security-session-sess-1')).toBeInTheDocument();
    expect(screen.getByTestId('security-device-dev-1')).toHaveTextContent('Pixel 9');
    expect(screen.getByTestId('security-passkeys-unavailable')).toHaveTextContent(
      'com_ui_security_passkeys_unavailable',
    );
    expect(screen.getByRole('button', { name: 'com_ui_security_passkeys_button' })).toBeDisabled();
  });

  it('keeps passkey registration disabled with a clear message when the server is configured but the browser package is missing', async () => {
    mockGetPasskeyStatus.mockResolvedValueOnce({
      available: true,
      enabled: true,
      browserDependency: '@simplewebauthn/browser',
    });
    render(<SecurityDevices />);
    expect(await screen.findByTestId('security-passkeys-browser-missing')).toHaveTextContent(
      'com_ui_security_passkeys_browser_missing',
    );
    expect(screen.queryByTestId('security-passkeys-unavailable')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_security_passkeys_button' })).toBeDisabled();
  });

  it('revokes a single session and removes it from the list', async () => {
    render(<SecurityDevices />);
    await screen.findByTestId('security-session-sess-1');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_security_revoke sess-1' }));
    await waitFor(() => expect(mockRevokeSession).toHaveBeenCalledWith('sess-1'));
    await waitFor(() =>
      expect(screen.queryByTestId('security-session-sess-1')).not.toBeInTheDocument(),
    );
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_security_session_revoked',
      status: 'success',
    });
  });

  it('signs out all sessions', async () => {
    render(<SecurityDevices />);
    await screen.findByTestId('security-session-sess-1');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_security_revoke_all' }));
    await waitFor(() => expect(mockRevokeAll).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('security-session-sess-1')).not.toBeInTheDocument();
  });

  it('revokes a device and marks it revoked', async () => {
    render(<SecurityDevices />);
    await screen.findByTestId('security-device-dev-1');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_security_revoke Pixel 9' }));
    await waitFor(() => expect(mockRevokeDevice).toHaveBeenCalledWith('dev-1'));
    expect(screen.getByTestId('security-device-dev-1')).toHaveTextContent(
      'com_ui_security_device_revoked',
    );
    expect(mockShowToast).toHaveBeenCalledWith({
      message: 'com_ui_security_device_revoked_toast',
      status: 'success',
    });
  });

  it('persists the login alerts preference on the server instead of localStorage', async () => {
    render(<SecurityDevices />);
    const toggle = await screen.findByRole('switch', { name: 'com_ui_security_login_alerts' });
    await waitFor(() => expect(toggle).toBeChecked());
    fireEvent.click(toggle);
    await waitFor(() => expect(mockSetLoginAlerts).toHaveBeenCalledWith(false));
    await waitFor(() => expect(toggle).not.toBeChecked());
    expect(localStorage.getItem('baanzon.security.loginAlerts')).toBeNull();
  });

  it('reverts nothing and shows a toast when saving the preference fails', async () => {
    mockSetLoginAlerts.mockRejectedValueOnce(new Error('offline'));
    render(<SecurityDevices />);
    const toggle = await screen.findByRole('switch', { name: 'com_ui_security_login_alerts' });
    await waitFor(() => expect(toggle).toBeChecked());
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith({ message: 'com_ui_error', status: 'error' }),
    );
    expect(toggle).toBeChecked();
  });

  it('shows an error state and retries loading', async () => {
    mockListSessions.mockRejectedValueOnce(new Error('nope'));
    render(<SecurityDevices />);
    expect(await screen.findByRole('alert')).toHaveTextContent('com_ui_security_load_error');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_retry' }));
    expect(await screen.findByTestId('security-session-sess-1')).toBeInTheDocument();
  });
});
