import '@testing-library/jest-dom/extend-expect';
import { Provider, createStore } from 'jotai';
import { MemoryRouter } from 'react-router-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import DomainVerificationPanel from '../DomainVerificationPanel';
import RetentionPoliciesPanel from '../RetentionPoliciesPanel';
import ComplianceExportPanel from '../ComplianceExportPanel';
import UsageAnalyticsPanel from '../UsageAnalyticsPanel';
import SystemStatusPanel from '../SystemStatusPanel';
import { AuthContext } from '~/hooks/AuthContext';
import EnterpriseRoute from '../EnterpriseRoute';
import ScimTokensPanel from '../ScimTokensPanel';
import AuditLogPanel from '../AuditLogPanel';

const mockShowToast = jest.fn();
const mockRefetch = jest.fn();

const mockScimStatusQuery = jest.fn();
const mockCreateToken = jest.fn();
const mockRevokeToken = jest.fn();
const mockAuditQuery = jest.fn();
const mockAuditRetentionQuery = jest.fn();
const mockDownloadAudit = jest.fn();
const mockRetentionQuery = jest.fn();
const mockCreateRetention = jest.fn();
const mockUpdateRetention = jest.fn();
const mockDeleteRetention = jest.fn();
const mockRunRetention = jest.fn();
const mockDomainsQuery = jest.fn();
const mockAddDomain = jest.fn();
const mockVerifyDomain = jest.fn();
const mockRemoveDomain = jest.fn();
const mockComplianceQuery = jest.fn();
const mockCreateCompliance = jest.fn();
const mockDownloadCompliance = jest.fn();
const mockUsageQuery = jest.fn();
const mockStatusQuery = jest.fn();

jest.mock('~/data-provider/Enterprise', () => ({
  useScimStatusQuery: (...args: unknown[]) => mockScimStatusQuery(...args),
  useCreateScimTokenMutation: () => ({ mutate: mockCreateToken, isPending: false }),
  useRevokeScimTokenMutation: () => ({ mutate: mockRevokeToken, isPending: false }),
  useEnterpriseAuditQuery: (...args: unknown[]) => mockAuditQuery(...args),
  useEnterpriseAuditRetentionQuery: (...args: unknown[]) => mockAuditRetentionQuery(...args),
  downloadEnterpriseAuditExport: (...args: unknown[]) => mockDownloadAudit(...args),
  useRetentionPoliciesQuery: (...args: unknown[]) => mockRetentionQuery(...args),
  useCreateRetentionPolicyMutation: () => ({ mutate: mockCreateRetention, isPending: false }),
  useUpdateRetentionPolicyMutation: () => ({ mutate: mockUpdateRetention, isPending: false }),
  useDeleteRetentionPolicyMutation: () => ({ mutate: mockDeleteRetention, isPending: false }),
  useRunRetentionPolicyMutation: () => ({ mutate: mockRunRetention, isPending: false }),
  useDomainsQuery: (...args: unknown[]) => mockDomainsQuery(...args),
  useAddDomainMutation: () => ({ mutate: mockAddDomain, isPending: false }),
  useVerifyDomainMutation: () => ({ mutate: mockVerifyDomain, isPending: false }),
  useRemoveDomainMutation: () => ({ mutate: mockRemoveDomain, isPending: false }),
  useComplianceExportsQuery: (...args: unknown[]) => mockComplianceQuery(...args),
  useCreateComplianceExportMutation: () => ({ mutate: mockCreateCompliance, isPending: false }),
  downloadComplianceExport: (...args: unknown[]) => mockDownloadCompliance(...args),
  useAdminUsageQuery: (...args: unknown[]) => mockUsageQuery(...args),
  useAdminStatusQuery: (...args: unknown[]) => mockStatusQuery(...args),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/hooks/AuthContext', () => ({
  AuthContext: jest.requireActual('react').createContext(undefined),
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

function renderWithStore(ui: ReactElement) {
  const store = createStore();
  return render(
    <MemoryRouter>
      <Provider store={store}>{ui}</Provider>
    </MemoryRouter>,
  );
}

const token = {
  id: 'tok-1',
  name: 'Okta',
  tokenPrefix: 'scim_abc1234',
  createdAt: '2025-01-01T00:00:00.000Z',
};

const auditEntry = {
  id: 'audit-1',
  schemaVersion: 1,
  category: 'grant',
  action: 'grant.assigned',
  outcome: 'success',
  severity: 'info',
  actor: { type: 'user', id: 'u1', name: 'Ada Admin' },
  target: { type: 'role', id: 'ADMIN', name: 'ADMIN' },
  integrity: { seq: 1, hash: 'a'.repeat(64), prevHash: '0'.repeat(64) },
  timestamp: '2025-01-15T10:30:00.000Z',
};

const policy = {
  id: 'pol-1',
  scope: 'workspace' as const,
  targetId: 'ws-1',
  conversationDays: 30,
  uploadDays: 60,
  auditDays: 365,
  enabled: true,
};

const domain = {
  id: 'dom-1',
  domain: 'example.com',
  verificationToken: 'abc123',
  status: 'pending' as const,
  dns: {
    recordName: '_baanzon-challenge.example.com',
    value: 'baanzon-verification=abc123',
  },
};

const exportRow = {
  id: 'exp-1',
  status: 'completed' as const,
  scope: 'user' as const,
  targetId: 'u1',
  include: ['conversations', 'files', 'audit', 'settings'],
  counts: { conversations: 2, files: 1, audit: 3 },
  filename: 'compliance-export-exp-1.zip',
  createdAt: '2025-01-15T10:00:00.000Z',
};

beforeEach(() => {
  jest.clearAllMocks();
  mockScimStatusQuery.mockReturnValue({
    data: {
      enabled: true,
      staticTokenConfigured: true,
      scimBasePath: '/api/enterprise/scim/v2',
      tokenCount: 1,
      tokens: [token],
    },
    isLoading: false,
    error: null,
    refetch: mockRefetch,
  });
  mockAuditQuery.mockReturnValue({
    data: { entries: [auditEntry], total: 1, nextCursor: null },
    isLoading: false,
    error: null,
    refetch: mockRefetch,
  });
  mockAuditRetentionQuery.mockReturnValue({
    data: { retention: { chainKey: 'k', totalEntries: 1, policies: [] } },
  });
  mockRetentionQuery.mockReturnValue({
    data: { policies: [policy], defaults: {} },
    isLoading: false,
    error: null,
    refetch: mockRefetch,
  });
  mockDomainsQuery.mockReturnValue({
    data: { domains: [domain] },
    isLoading: false,
    error: null,
    refetch: mockRefetch,
  });
  mockComplianceQuery.mockReturnValue({
    data: { exports: [exportRow] },
    isLoading: false,
    error: null,
    refetch: mockRefetch,
  });
  mockUsageQuery.mockReturnValue({
    data: {
      usage: [
        {
          key: 'agentCompute',
          scope: 'user',
          unit: 'message',
          total: 42,
          count: 12,
          lastRecordedAt: '2025-01-15T10:00:00.000Z',
        },
      ],
      totalRecords: 12,
      from: null,
      to: null,
    },
    isLoading: false,
    error: null,
    refetch: mockRefetch,
  });
  mockStatusQuery.mockReturnValue({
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
    refetch: mockRefetch,
  });
});

describe('EnterpriseRoute', () => {
  it('renders nothing for a signed-in non-admin', () => {
    const { container } = render(
      <AuthContext.Provider value={{ user: { role: 'USER' } } as never}>
        <EnterpriseRoute />
      </AuthContext.Provider>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders tabs and switches panels', () => {
    renderWithStore(<EnterpriseRoute />);
    expect(screen.getByRole('heading', { name: 'com_ui_enterprise_title' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'com_ui_enterprise_tab_flags' })).toHaveAttribute(
      'href',
      '/admin/flags',
    );
    expect(
      screen.getByRole('heading', { name: 'com_ui_enterprise_scim_title' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_enterprise_tab_audit' }));
    expect(
      screen.getByRole('heading', { name: 'com_ui_enterprise_audit_title' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_enterprise_tab_domains' }));
    expect(
      screen.getByRole('heading', { name: 'com_ui_enterprise_domains_title' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_enterprise_tab_usage' }));
    expect(
      screen.getByRole('heading', { name: 'com_ui_enterprise_usage_title' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_enterprise_tab_status' }));
    expect(
      screen.getByRole('heading', { name: 'com_ui_enterprise_status_title' }),
    ).toBeInTheDocument();
  });
});

describe('ScimTokensPanel', () => {
  it('renders status and tokens, creates and revokes a token', () => {
    renderWithStore(<ScimTokensPanel />);
    expect(screen.getByText('Okta')).toBeInTheDocument();
    expect(screen.getByText('com_ui_enterprise_scim_enabled')).toBeInTheDocument();
    expect(screen.getByText('/api/enterprise/scim/v2')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('com_ui_enterprise_scim_token_name'), {
      target: { value: 'Entra' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_enterprise_scim_create_token' }));
    expect(mockCreateToken).toHaveBeenCalledWith({ name: 'Entra' }, expect.anything());
    act(() => {
      const callbacks = mockCreateToken.mock.calls[0][1] as {
        onSuccess: (data: { token: string; scimToken: typeof token }) => void;
      };
      callbacks.onSuccess({ token: 'scim_plaintext', scimToken: token });
    });
    expect(screen.getByText('scim_plaintext')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_enterprise_scim_revoke' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'com_ui_enterprise_scim_revoke' }));
    expect(mockRevokeToken).toHaveBeenCalledWith('tok-1', expect.anything());
  });

  it('renders loading, empty and error states', () => {
    mockScimStatusQuery.mockReturnValue({
      data: {
        enabled: true,
        staticTokenConfigured: false,
        scimBasePath: '/x',
        tokenCount: 0,
        tokens: [],
      },
      isLoading: false,
      error: null,
      refetch: mockRefetch,
    });
    const { rerender } = renderWithStore(<ScimTokensPanel />);
    expect(screen.getAllByText('com_ui_enterprise_scim_tokens_empty').length).toBeGreaterThan(0);

    mockScimStatusQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error('boom'),
      refetch: mockRefetch,
    });
    rerender(
      <Provider store={createStore()}>
        <ScimTokensPanel />
      </Provider>,
    );
    expect(screen.getAllByRole('alert')[0]).toHaveTextContent('com_ui_enterprise_error');
  });
});

describe('AuditLogPanel', () => {
  it('renders entries and updates filters', () => {
    renderWithStore(<AuditLogPanel />);
    expect(screen.getByText('grant.assigned')).toBeInTheDocument();
    expect(screen.getByText('Ada Admin')).toBeInTheDocument();
    expect(screen.getByText('com_ui_enterprise_audit_retention')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('com_ui_enterprise_audit_filter_actor'), {
      target: { value: 'Ada' },
    });
    const lastFilters = mockAuditQuery.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(lastFilters.actor).toBe('Ada');
    expect(lastFilters.offset).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_enterprise_audit_clear' }));
    expect(mockAuditQuery.mock.calls.at(-1)?.[0]).toMatchObject({ actor: '', offset: 0 });
  });

  it('exports CSV and JSON and reports failures', async () => {
    mockDownloadAudit.mockResolvedValue(new Blob(['x']));
    renderWithStore(<AuditLogPanel />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'com_ui_enterprise_audit_export_csv' }));
    });
    expect(mockDownloadAudit).toHaveBeenCalledWith('csv', expect.objectContaining({ limit: 25 }));
    expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({ status: 'success' }));

    mockDownloadAudit.mockRejectedValueOnce(new Error('export failed'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'com_ui_enterprise_audit_export_json' }));
    });
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'export failed', status: 'error' }),
    );
  });
});

describe('RetentionPoliciesPanel', () => {
  it('renders policies, creates one and runs dry-run/live purge', () => {
    renderWithStore(<RetentionPoliciesPanel />);
    expect(screen.getByText('ws-1')).toBeInTheDocument();
    expect(screen.getByText('30')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /com_ui_enterprise_retention_add/ }));
    fireEvent.change(screen.getByLabelText('com_ui_enterprise_target'), {
      target: { value: 'user-2' },
    });
    fireEvent.change(screen.getByLabelText('com_ui_enterprise_retention_conversation_days'), {
      target: { value: '14' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_enterprise_save' }));
    expect(mockCreateRetention).toHaveBeenCalledWith(
      {
        scope: 'workspace',
        targetId: 'user-2',
        conversationDays: 14,
        uploadDays: null,
        auditDays: null,
        enabled: true,
      },
      expect.anything(),
    );

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_enterprise_retention_dry_run' }));
    expect(mockRunRetention).toHaveBeenCalledWith({ id: 'pol-1', dryRun: true }, expect.anything());

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_enterprise_retention_run' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'com_ui_enterprise_retention_run' }),
    );
    expect(mockRunRetention).toHaveBeenCalledWith(
      { id: 'pol-1', dryRun: false },
      expect.anything(),
    );

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_enterprise_delete' }));
    const deleteDialog = screen.getByRole('dialog');
    fireEvent.click(within(deleteDialog).getByRole('button', { name: 'com_ui_enterprise_delete' }));
    expect(mockDeleteRetention).toHaveBeenCalledWith('pol-1', expect.anything());
  });

  it('shows dry-run report counts in a toast', () => {
    renderWithStore(<RetentionPoliciesPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_enterprise_retention_dry_run' }));
    const callbacks = mockRunRetention.mock.calls[0][1] as {
      onSuccess: (data: { report: Record<string, unknown> }) => void;
    };
    act(() => {
      callbacks.onSuccess({
        report: {
          dryRun: true,
          scope: 'workspace',
          targetId: 'ws-1',
          cutoffs: {},
          counts: { conversations: 2, messages: 5, files: 1, auditEntries: 3 },
        },
      });
    });
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'success',
        message: 'com_ui_enterprise_retention_dry_run_result',
      }),
    );
  });
});

describe('SystemStatusPanel', () => {
  it('renders dependency and config status rows and refreshes', () => {
    renderWithStore(<SystemStatusPanel />);
    expect(screen.getByText('com_ui_enterprise_status_database')).toBeInTheDocument();
    expect(screen.getByText('com_ui_enterprise_status_overall')).toBeInTheDocument();
    expect(screen.getByText('1.2.3')).toBeInTheDocument();
    expect(screen.getByText('1h 1m')).toBeInTheDocument();
    expect(screen.getAllByText('ok').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('com_ui_enterprise_status_upi')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /com_ui_enterprise_refresh/ }));
    expect(mockRefetch).toHaveBeenCalled();
  });

  it('renders loading and error states', () => {
    mockStatusQuery.mockReturnValue({
      data: undefined,
      isLoading: true,
      error: null,
      refetch: mockRefetch,
    });
    const { rerender } = renderWithStore(<SystemStatusPanel />);
    expect(screen.getByRole('status')).toHaveAttribute(
      'aria-label',
      'com_ui_enterprise_status_title',
    );

    mockStatusQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error('boom'),
      refetch: mockRefetch,
    });
    rerender(
      <Provider store={createStore()}>
        <SystemStatusPanel />
      </Provider>,
    );
    expect(screen.getAllByRole('alert')[0]).toHaveTextContent('com_ui_enterprise_error');
  });
});

describe('UsageAnalyticsPanel', () => {
  it('renders usage rollup rows and forwards filters to /api/admin/usage', () => {
    renderWithStore(<UsageAnalyticsPanel />);
    expect(screen.getByText('agentCompute')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(mockUsageQuery).toHaveBeenCalledWith({}, true);
    expect(
      screen.getByRole('option', { name: 'com_ui_enterprise_scope_organization' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: 'com_ui_enterprise_scope_workspace' }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('com_ui_enterprise_usage_key'), {
      target: { value: 'india.invoice.create' },
    });
    expect(mockUsageQuery.mock.calls.at(-1)?.[0]).toEqual({ key: 'india.invoice.create' });

    fireEvent.change(screen.getByLabelText('com_ui_enterprise_usage_scope'), {
      target: { value: 'workspace' },
    });
    expect(mockUsageQuery.mock.calls.at(-1)?.[0]).toEqual({
      key: 'india.invoice.create',
      scope: 'workspace',
    });

    fireEvent.change(screen.getByLabelText('com_ui_enterprise_usage_from'), {
      target: { value: '2025-01-01' },
    });
    expect(mockUsageQuery.mock.calls.at(-1)?.[0]).toMatchObject({
      from: '2025-01-01',
      key: 'india.invoice.create',
      scope: 'workspace',
    });
  });

  it('renders empty and error states', () => {
    mockUsageQuery.mockReturnValue({
      data: { usage: [], totalRecords: 0, from: null, to: null },
      isLoading: false,
      error: null,
      refetch: mockRefetch,
    });
    const { rerender } = renderWithStore(<UsageAnalyticsPanel />);
    expect(screen.getAllByText('com_ui_enterprise_usage_empty').length).toBeGreaterThan(0);

    mockUsageQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error('boom'),
      refetch: mockRefetch,
    });
    rerender(
      <Provider store={createStore()}>
        <UsageAnalyticsPanel />
      </Provider>,
    );
    expect(screen.getAllByRole('alert')[0]).toHaveTextContent('com_ui_enterprise_error');
  });
});

describe('DomainVerificationPanel', () => {
  it('renders domains and handles add, verify and remove', () => {
    renderWithStore(<DomainVerificationPanel />);
    expect(screen.getByText('example.com')).toBeInTheDocument();
    expect(screen.getByText('_baanzon-challenge.example.com')).toBeInTheDocument();
    expect(screen.getByText('baanzon-verification=abc123')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('com_ui_enterprise_domains_domain'), {
      target: { value: 'acme.test' },
    });
    fireEvent.click(screen.getByRole('button', { name: /com_ui_enterprise_domains_add/ }));
    expect(mockAddDomain).toHaveBeenCalledWith('acme.test', expect.anything());

    fireEvent.click(screen.getByRole('button', { name: /com_ui_enterprise_domains_verify/ }));
    expect(mockVerifyDomain).toHaveBeenCalledWith('dom-1', expect.anything());
    const verifyCallbacks = mockVerifyDomain.mock.calls[0][1] as {
      onSuccess: (result: { verified: boolean }) => void;
    };
    act(() => verifyCallbacks.onSuccess({ verified: true }));
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'com_ui_enterprise_domains_verified_toast' }),
    );

    fireEvent.click(screen.getByRole('button', { name: /com_ui_enterprise_domains_remove/ }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'com_ui_enterprise_domains_remove' }),
    );
    expect(mockRemoveDomain).toHaveBeenCalledWith('dom-1', expect.anything());
  });
});

describe('ComplianceExportPanel', () => {
  it('renders exports, creates one and downloads completed archives', async () => {
    mockDownloadCompliance.mockResolvedValue(new Blob(['zip']));
    renderWithStore(<ComplianceExportPanel />);
    expect(screen.getByText('u1')).toBeInTheDocument();
    expect(screen.getByText('com_ui_enterprise_compliance_status_completed')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('com_ui_enterprise_target'), {
      target: { value: 'ws-9' },
    });
    fireEvent.change(screen.getByLabelText('com_ui_enterprise_compliance_scope'), {
      target: { value: 'workspace' },
    });
    fireEvent.click(screen.getByRole('button', { name: /com_ui_enterprise_compliance_create/ }));
    expect(mockCreateCompliance).toHaveBeenCalledWith(
      {
        scope: 'workspace',
        targetId: 'ws-9',
        include: ['conversations', 'files', 'audit', 'settings'],
      },
      expect.anything(),
    );

    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'com_ui_enterprise_compliance_download' }),
      );
    });
    expect(mockDownloadCompliance).toHaveBeenCalledWith('exp-1');
  });

  it('reports download failures', async () => {
    mockDownloadCompliance.mockRejectedValueOnce(new Error('gone'));
    renderWithStore(<ComplianceExportPanel />);
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'com_ui_enterprise_compliance_download' }),
      );
    });
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'gone', status: 'error' }),
    );
  });
});
