import '@testing-library/jest-dom/extend-expect';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import CodeEnvironmentsPanel from '../CodeEnvironmentsPanel';
import AdminLangfusePanel from '../AdminLangfusePanel';
import { AuthContext } from '~/hooks/AuthContext';
import TelemetryPanel from '../TelemetryPanel';
import SkillsPanel from '../SkillsPanel';

const mockShowToast = jest.fn();
const mockListAdminTelemetry = jest.fn();
const mockRevealAdminTelemetry = jest.fn();
const mockRunAdminTelemetryRetention = jest.fn();
const mockGetAdminSkillSyncStatus = jest.fn();
const mockRunAdminSkillSync = jest.fn();
const mockSetAdminSkillSyncCredential = jest.fn();
const mockDeleteAdminSkillSyncCredential = jest.fn();
const mockListAdminCodeEnvironments = jest.fn();
const mockCreateAdminCodeEnvironmentPairing = jest.fn();
const mockRevokeAdminCodeEnvironmentWorker = jest.fn();

jest.mock('../adminApi', () => ({
  listAdminTelemetry: (...args: unknown[]) => mockListAdminTelemetry(...args),
  revealAdminTelemetry: (...args: unknown[]) => mockRevealAdminTelemetry(...args),
  runAdminTelemetryRetention: (...args: unknown[]) => mockRunAdminTelemetryRetention(...args),
  getAdminSkillSyncStatus: (...args: unknown[]) => mockGetAdminSkillSyncStatus(...args),
  runAdminSkillSync: (...args: unknown[]) => mockRunAdminSkillSync(...args),
  setAdminSkillSyncCredential: (...args: unknown[]) => mockSetAdminSkillSyncCredential(...args),
  deleteAdminSkillSyncCredential: (...args: unknown[]) =>
    mockDeleteAdminSkillSyncCredential(...args),
  listAdminCodeEnvironments: (...args: unknown[]) => mockListAdminCodeEnvironments(...args),
  createAdminCodeEnvironmentPairing: (...args: unknown[]) =>
    mockCreateAdminCodeEnvironmentPairing(...args),
  revokeAdminCodeEnvironmentWorker: (...args: unknown[]) =>
    mockRevokeAdminCodeEnvironmentWorker(...args),
}));

jest.mock('~/components/Nav/SettingsTabs/Integrations/LangfuseConnection', () => ({
  __esModule: true,
  default: () => <div data-testid="langfuse-connection-stub" />,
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

const telemetryEvent = {
  id: 'ev-1',
  occurredAt: '2026-01-02T10:00:00.000Z',
  userId: 'user-1',
  module: 'agents',
  action: 'chat.completion',
  outcome: 'success',
  model: 'gpt-4o-mini',
  latencyMs: 120,
  contentSealed: true as const,
};

const skillStatus = {
  enabled: true,
  intervalMinutes: 60,
  runOnStartup: false,
  fineGrainedTokenRecommendation: 'Use a fine-grained token',
  sources: [
    {
      provider: 'github' as const,
      sourceId: 'source-1',
      status: 'succeeded' as const,
      credentialPresent: true,
      owner: 'opraiz',
      repo: 'skills',
      ref: 'main',
      syncedSkillCount: 4,
      syncedFileCount: 9,
      deletedSkillCount: 0,
      deletedFileCount: 0,
      skippedSkillCount: 1,
      skippedFileCount: 0,
      lastSuccessAt: '2026-01-02T09:00:00.000Z',
    },
  ],
  credentials: [
    {
      provider: 'github' as const,
      credentialKey: 'default',
      credentialPresent: true,
      tokenFingerprint: 'ghp_...1234',
      updatedAt: '2026-01-01T09:00:00.000Z',
    },
  ],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockListAdminTelemetry.mockResolvedValue({
    events: [telemetryEvent],
    hasMore: true,
    limit: 25,
    offset: 0,
  });
  mockRevealAdminTelemetry.mockResolvedValue({
    id: 'ev-1',
    summary: telemetryEvent,
    content: { prompt: 'hello sealed world' },
  });
  mockRunAdminTelemetryRetention.mockResolvedValue({ archived: 1, purged: 2 });
  mockGetAdminSkillSyncStatus.mockResolvedValue(skillStatus);
  mockRunAdminSkillSync.mockResolvedValue({ status: 'completed', message: 'synced 4 skills' });
  mockSetAdminSkillSyncCredential.mockResolvedValue({
    provider: 'github',
    credentialKey: 'default',
    credentialPresent: true,
  });
  mockDeleteAdminSkillSyncCredential.mockResolvedValue({ credentialKey: 'default', deleted: true });
  mockListAdminCodeEnvironments.mockResolvedValue({
    environments: [
      {
        resourceId: 'res-1',
        id: 'attached-vm',
        name: 'Attached VM',
        type: 'attached',
        canDelete: false,
      },
    ],
  });
  mockCreateAdminCodeEnvironmentPairing.mockResolvedValue({
    environmentId: 'attached-vm',
    workerId: 'worker-1',
    code: 'a'.repeat(32),
    expiresAt: '2026-01-02T11:00:00.000Z',
  });
  mockRevokeAdminCodeEnvironmentWorker.mockResolvedValue({
    environmentId: 'attached-vm',
    workerId: 'worker-1',
    revoked: true,
  });
});

describe('TelemetryPanel', () => {
  it('lists events, reveals sealed content, filters and paginates', async () => {
    render(<TelemetryPanel />);
    expect(await screen.findByText('user-1')).toBeInTheDocument();
    expect(screen.getByText('agents')).toBeInTheDocument();
    expect(screen.getByText('gpt-4o-mini')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_telemetry_reveal' }));
    expect(await screen.findByTestId('admin-telemetry-revealed')).toHaveTextContent(
      'hello sealed world',
    );
    expect(mockRevealAdminTelemetry).toHaveBeenCalledWith('ev-1');

    fireEvent.change(screen.getByLabelText('com_ui_admin_telemetry_user_id'), {
      target: { value: 'user-9' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_enterprise_audit_apply' }));
    await waitFor(() =>
      expect(mockListAdminTelemetry).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-9', offset: 0 }),
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_next' }));
    await waitFor(() =>
      expect(mockListAdminTelemetry).toHaveBeenCalledWith(expect.objectContaining({ offset: 25 })),
    );
  });

  it('runs retention and renders empty and error states', async () => {
    render(<TelemetryPanel />);
    await screen.findByText('user-1');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_telemetry_retention_run' }));
    await waitFor(() => expect(mockRunAdminTelemetryRetention).toHaveBeenCalled());
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'com_ui_admin_telemetry_retention_done' }),
    );

    mockListAdminTelemetry.mockResolvedValueOnce({
      events: [],
      hasMore: false,
      limit: 25,
      offset: 0,
    });
    const { unmount } = render(<TelemetryPanel />);
    expect((await screen.findAllByText('com_ui_admin_telemetry_empty')).length).toBeGreaterThan(0);
    unmount();

    mockListAdminTelemetry.mockRejectedValueOnce(new Error('telemetry offline'));
    render(<TelemetryPanel />);
    expect(await screen.findByRole('alert')).toHaveTextContent('telemetry offline');
  });
});

describe('SkillsPanel', () => {
  it('renders sync status, sources and credentials and supports actions', async () => {
    render(<SkillsPanel />);
    expect(await screen.findByText('source-1')).toBeInTheDocument();
    expect(screen.getByText('opraiz/skills@main')).toBeInTheDocument();
    expect(screen.getByText('default')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_skills_run' }));
    await waitFor(() => expect(mockRunAdminSkillSync).toHaveBeenCalled());
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'com_ui_admin_skills_run_result' }),
    );

    fireEvent.change(screen.getByLabelText('com_ui_admin_skills_credential_key'), {
      target: { value: 'ci-key' },
    });
    fireEvent.change(screen.getByLabelText('com_ui_admin_skills_token'), {
      target: { value: 'ghp_secret' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_skills_save_credential' }));
    await waitFor(() =>
      expect(mockSetAdminSkillSyncCredential).toHaveBeenCalledWith('ci-key', 'ghp_secret'),
    );

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_skills_delete_credential' }));
    await waitFor(() => expect(mockDeleteAdminSkillSyncCredential).toHaveBeenCalledWith('default'));
  });

  it('renders error state', async () => {
    mockGetAdminSkillSyncStatus.mockRejectedValueOnce(new Error('sync down'));
    render(<SkillsPanel />);
    expect(await screen.findByRole('alert')).toHaveTextContent('sync down');
  });
});

describe('CodeEnvironmentsPanel', () => {
  it('lists environments, creates a pairing and revokes the worker', async () => {
    render(<CodeEnvironmentsPanel />);
    expect(await screen.findByText('Attached VM')).toBeInTheDocument();
    expect(screen.getByText(/attached-vm/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_code_env_pair' }));
    const pairing = await screen.findByTestId('admin-code-env-pairing');
    expect(pairing).toHaveTextContent('worker-1');
    expect(pairing).toHaveTextContent('a'.repeat(32));
    expect(mockCreateAdminCodeEnvironmentPairing).toHaveBeenCalledWith('attached-vm');

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_code_env_revoke' }));
    await waitFor(() =>
      expect(mockRevokeAdminCodeEnvironmentWorker).toHaveBeenCalledWith('attached-vm'),
    );
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'com_ui_admin_code_env_revoked' }),
    );
  });

  it('renders empty and error states', async () => {
    mockListAdminCodeEnvironments.mockResolvedValueOnce({ environments: [] });
    const { unmount } = render(<CodeEnvironmentsPanel />);
    expect((await screen.findAllByText('com_ui_admin_code_env_empty')).length).toBeGreaterThan(0);
    unmount();

    mockListAdminCodeEnvironments.mockRejectedValueOnce(new Error('code env forbidden'));
    render(<CodeEnvironmentsPanel />);
    expect(await screen.findByRole('alert')).toHaveTextContent('code env forbidden');
  });
});

describe('AdminLangfusePanel', () => {
  it('renders the Langfuse connection inside the admin layout', () => {
    render(<AdminLangfusePanel />);
    expect(screen.getByRole('heading', { name: 'com_ui_langfuse_title' })).toBeInTheDocument();
    expect(screen.getByTestId('langfuse-connection-stub')).toBeInTheDocument();
  });

  it('renders nothing for a signed-in non-admin', () => {
    const { container } = render(
      <AuthContext.Provider value={{ user: { role: 'USER' } } as never}>
        <AdminLangfusePanel />
      </AuthContext.Provider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
