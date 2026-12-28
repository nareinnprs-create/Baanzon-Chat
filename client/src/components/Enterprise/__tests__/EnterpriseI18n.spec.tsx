import '@testing-library/jest-dom/extend-expect';
import { Provider, createStore } from 'jotai';
import { MemoryRouter } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import EnterpriseManagement from '../EnterpriseManagement';
import UsageAnalyticsPanel from '../UsageAnalyticsPanel';
import SystemStatusPanel from '../SystemStatusPanel';
import en from '~/locales/en/translation.json';
import enterpriseCopy from '../i18n.json';

jest.mock('~/data-provider/Enterprise', () => ({
  useScimStatusQuery: () => ({
    data: {
      enabled: true,
      staticTokenConfigured: true,
      scimBasePath: '/api/enterprise/scim/v2',
      tokenCount: 0,
      tokens: [],
    },
    isLoading: false,
    error: null,
    refetch: jest.fn(),
  }),
  useCreateScimTokenMutation: () => ({ mutate: jest.fn(), isPending: false }),
  useRevokeScimTokenMutation: () => ({ mutate: jest.fn(), isPending: false }),
  useAdminUsageQuery: () => ({
    data: {
      usage: [
        {
          key: 'agentCompute',
          scope: 'organization',
          unit: 'message',
          total: 42,
          count: 12,
          lastRecordedAt: '2025-01-15T10:00:00.000Z',
        },
      ],
      totalRecords: 12,
    },
    isLoading: false,
    error: null,
    refetch: jest.fn(),
  }),
  useAdminStatusQuery: () => ({
    data: {
      status: 'ok',
      time: '2025-01-15T10:00:00.000Z',
      uptimeSeconds: 3660,
      version: '1.2.3',
      environment: 'production',
      dependencies: { database: 'ok' },
      config: {
        registrationEnabled: true,
        emailLoginEnabled: false,
        upiConfigured: true,
        indiaEnforcementEnabled: false,
        enterpriseScimEnabled: true,
        enterpriseRetentionConfigured: false,
        langfuseConfigured: true,
        searchConfigured: false,
      },
    },
    isLoading: false,
    error: null,
    refetch: jest.fn(),
  }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, options?: Record<string, unknown>) =>
    jest.requireActual('~/locales/i18n').default.t(key, options),
}));

jest.mock('~/hooks/AuthContext', () => ({
  AuthContext: jest.requireActual('react').createContext(undefined),
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: jest.fn() }),
}));

function renderWithProviders(ui: ReactElement) {
  return render(
    <MemoryRouter>
      <Provider store={createStore()}>{ui}</Provider>
    </MemoryRouter>,
  );
}

describe('Enterprise localization', () => {
  it('ships every Enterprise copy key in the English catalog', () => {
    const catalog = en as Record<string, string>;
    for (const key of Object.keys(enterpriseCopy)) {
      expect(typeof catalog[key]).toBe('string');
      expect(catalog[key].length).toBeGreaterThan(0);
    }
  });

  it('renders translated Enterprise panels without raw com_ui_enterprise_* keys', () => {
    const { unmount } = renderWithProviders(<EnterpriseManagement />);
    expect(
      screen.getByRole('heading', { name: enterpriseCopy.com_ui_enterprise_title }),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/com_ui_enterprise_/);
    unmount();

    const usage = renderWithProviders(<UsageAnalyticsPanel />);
    expect(screen.getByRole('heading', { name: 'Usage analytics' })).toBeInTheDocument();
    expect(screen.getAllByText('Organization').length).toBeGreaterThan(0);
    expect(usage.container.textContent).not.toMatch(/com_ui_enterprise_/);
    usage.unmount();

    const status = renderWithProviders(<SystemStatusPanel />);
    expect(screen.getByRole('heading', { name: 'System status' })).toBeInTheDocument();
    expect(screen.getByText('Overall status')).toBeInTheDocument();
    expect(status.container.textContent).not.toMatch(/com_ui_enterprise_/);
  });
});
