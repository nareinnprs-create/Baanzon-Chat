/* eslint-disable i18next/no-literal-string */
import userEvent from '@testing-library/user-event';
import type { TStartupConfig } from 'librechat-data-provider';
import * as endpointQueries from '~/data-provider/Endpoints/queries';
import * as miscDataProvider from '~/data-provider/Misc/queries';
import * as authQueries from '~/data-provider/Auth/queries';
import { render, screen } from 'test/layout-test-utils';
import AuthLayout from '~/components/Auth/AuthLayout';

jest.mock('librechat-data-provider/react-query');

jest.mock('@librechat/client', () => ({
  Alert: ({ children, className }: { children?: React.ReactNode; className?: string }) => (
    <div role="alert" className={className}>
      {children}
    </div>
  ),
  Button: ({
    children,
    variant,
    size,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string; size?: string }) => {
    void variant;
    void size;
    return (
      <button type="button" {...props}>
        {children}
      </button>
    );
  },
  ThemeSelector: () => (
    <button type="button" aria-label="Toggle theme">
      theme
    </button>
  ),
  cn: (...classes: string[]) => classes.filter(Boolean).join(' '),
}));

const baseStartupConfig = {
  emailLoginEnabled: true,
  registrationEnabled: true,
  socialLoginEnabled: true,
  serverDomain: 'mock-server',
  interface: {
    privacyPolicy: { externalUrl: 'https://example.com/privacy' },
    termsOfService: { externalUrl: 'https://example.com/terms' },
  },
} as unknown as TStartupConfig;

function setup({
  startupConfig = baseStartupConfig,
  startupConfigError = null,
  error = null,
}: {
  startupConfig?: TStartupConfig | null;
  startupConfigError?: unknown;
  error?: 'com_auth_error_invalid_reset_token' | 'com_auth_error_login_server' | null;
} = {}) {
  jest
    .spyOn(authQueries, 'useGetUserQuery')
    // @ts-ignore - partial query result for the auth provider
    .mockReturnValue({ isLoading: false, isError: false, data: {} });
  jest
    .spyOn(endpointQueries, 'useGetStartupConfig')
    // @ts-ignore - partial query result
    .mockReturnValue({ isFetching: false, isLoading: false, isError: false, data: startupConfig });
  jest
    .spyOn(miscDataProvider, 'useGetBannerQuery')
    // @ts-ignore - partial query result
    .mockReturnValue({ isLoading: false, isError: false, data: {} });

  return render(
    <AuthLayout
      startupConfig={startupConfig}
      isFetching={false}
      error={error}
      startupConfigError={startupConfigError}
      header={'Welcome back'}
      pathname="/login"
    >
      <div data-testid="auth-form-child">form</div>
    </AuthLayout>,
  );
}

describe('AuthLayout', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('offers language choice as one compact accessible selector and remembers the pick', async () => {
    setup();
    const select = screen.getByLabelText('Language');
    expect(select.tagName).toBe('SELECT');
    expect(screen.queryByTestId('language-first-hi')).not.toBeInTheDocument();

    await userEvent.selectOptions(select, 'hi');
    expect(window.localStorage.getItem('baanzon.languagePicked')).toBe('hi');
  });

  it('keeps the theme controls and footer in normal flow with a responsive card', () => {
    const { container } = setup();
    expect(screen.getByRole('button', { name: 'Toggle theme' })).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Privacy policy' })).toHaveAttribute(
      'href',
      'https://example.com/privacy',
    );
    expect(screen.getByRole('link', { name: 'Terms of service' })).toHaveAttribute(
      'href',
      'https://example.com/terms',
    );
    expect(container.querySelector('.auth-card-enter')).toHaveClass('w-full');
  });

  it('renders the form header and children', () => {
    setup();
    expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeInTheDocument();
    expect(screen.getByTestId('auth-form-child')).toBeInTheDocument();
  });

  it('uses the landing copy and promises instead of generic model copy', () => {
    setup();
    expect(screen.getAllByText(/Ask anything\./).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/In your language\./).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Chat in 15 Indian languages').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Voice with Diya').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/Every model that matters/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Frontier chat, code, research/i)).not.toBeInTheDocument();
  });

  it('shows a clean server error when startup config fails', () => {
    setup({ startupConfigError: new Error('offline'), startupConfig: null });
    expect(
      screen.getByText(
        'There was an internal server error. Please wait a few moments and try again.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Welcome back' })).not.toBeInTheDocument();
  });

  it('links to password recovery when a reset token is invalid', () => {
    setup({ error: 'com_auth_error_invalid_reset_token' });
    expect(screen.getByRole('link', { name: 'Click here' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
  });
});
