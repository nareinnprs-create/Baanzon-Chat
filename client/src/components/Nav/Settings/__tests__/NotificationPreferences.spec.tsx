import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import NotificationPreferences from '../NotificationPreferences';

const mockGetNotificationPreferences = jest.fn();
const mockUpdateNotificationPreferences = jest.fn();
const mockGetNotificationDigest = jest.fn();
const mockShowToast = jest.fn();

jest.mock('librechat-data-provider', () => ({
  dataService: {
    getNotificationPreferences: (...args: unknown[]) => mockGetNotificationPreferences(...args),
    updateNotificationPreferences: (...args: unknown[]) =>
      mockUpdateNotificationPreferences(...args),
    getNotificationDigest: (...args: unknown[]) => mockGetNotificationDigest(...args),
  },
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/locales/i18n', () => ({
  __esModule: true,
  default: { language: 'en' },
}));

jest.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
  Label: ({ children, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) => (
    <label {...props}>{children}</label>
  ),
  Switch: ({
    id,
    checked,
    onCheckedChange,
    ...props
  }: {
    id?: string;
    checked?: boolean;
    onCheckedChange?: (checked: boolean) => void;
  } & Record<string, unknown>) => (
    <button
      id={id}
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange?.(!checked)}
      {...props}
    />
  ),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

function renderPreferences() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationPreferences />
    </QueryClientProvider>,
  );
}

const PREFS = {
  preferences: {
    mutedTypes: [],
    quietHours: null,
    timezoneOffset: 330,
    digest: 'daily' as const,
    locale: 'en',
  },
};

describe('NotificationPreferences digest preview', () => {
  beforeEach(() => {
    mockGetNotificationPreferences.mockReset().mockResolvedValue(PREFS);
    mockUpdateNotificationPreferences.mockReset().mockResolvedValue(PREFS);
    mockGetNotificationDigest.mockReset();
    mockShowToast.mockReset();
  });

  it('renders the unread digest preview title and body', async () => {
    mockGetNotificationDigest.mockResolvedValue({
      due: true,
      digest: {
        total: 2,
        countsByType: { system: 1, mention: 1 },
        items: [],
        title: 'You have 2 unread notifications',
        body: '1 mention, 1 system\n- [mention] You were mentioned',
      },
      preferences: { digest: 'daily' },
      settings: { enabled: true, realtime: true, pollingIntervalMs: 60000 },
    });

    renderPreferences();

    expect(await screen.findByText('You have 2 unread notifications')).toBeInTheDocument();
    expect(screen.getByTestId('notification-digest-preview')).toHaveTextContent(
      '1 mention, 1 system - [mention] You were mentioned',
    );
    expect(screen.getByText('com_ui_notification_digest_due')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'com_ui_notification_digest_preview' }),
    ).toBeInTheDocument();
  });

  it('shows the empty preview state when nothing is unread', async () => {
    mockGetNotificationDigest.mockResolvedValue({
      due: true,
      digest: null,
      preferences: { digest: 'daily' },
      settings: { enabled: true, realtime: true, pollingIntervalMs: 60000 },
    });

    renderPreferences();

    expect(await screen.findByText('com_ui_notification_digest_preview_empty')).toBeInTheDocument();
    expect(screen.queryByTestId('notification-digest-preview')).not.toBeInTheDocument();
  });

  it('shows an accessible error when the preview fails to load', async () => {
    mockGetNotificationDigest.mockRejectedValue(new Error('network down'));

    renderPreferences();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'com_ui_notification_digest_preview_error',
    );
  });

  it('saves the selected digest preference', async () => {
    mockGetNotificationDigest.mockResolvedValue({
      due: false,
      digest: null,
      preferences: { digest: 'daily' },
      settings: { enabled: true, realtime: true, pollingIntervalMs: 60000 },
    });

    renderPreferences();
    await screen.findByLabelText('com_ui_notification_digest');

    fireEvent.change(screen.getByLabelText('com_ui_notification_digest'), {
      target: { value: 'daily' },
    });
    fireEvent.click(screen.getByTestId('save-notification-preferences'));

    await waitFor(() =>
      expect(mockUpdateNotificationPreferences).toHaveBeenCalledWith(
        expect.objectContaining({ digest: 'daily', locale: 'en' }),
      ),
    );
  });
});
