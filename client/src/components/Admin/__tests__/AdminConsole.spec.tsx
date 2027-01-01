import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import AdminConsole from '../AdminConsole';

const mockListGroups = jest.fn();
const mockCreateGroup = jest.fn();
const mockDeleteGroup = jest.fn();
const mockListRoles = jest.fn();
const mockListRoleMembers = jest.fn();
const mockListOrganizations = jest.fn();
const mockCreateOrganization = jest.fn();
const mockDeleteOrganization = jest.fn();
const mockListWorkspaces = jest.fn();
const mockCreateWorkspace = jest.fn();
const mockDeleteWorkspace = jest.fn();
const mockGetAdminSsoStatus = jest.fn();
const mockShowToast = jest.fn();
const mockListRoleGrants = jest.fn();
const mockAssignRoleGrant = jest.fn();
const mockRevokeRoleGrant = jest.fn();
const mockUpdateAdminRole = jest.fn();
const mockCreateAdminRole = jest.fn();
const mockDeleteAdminRole = jest.fn();
const mockAddRoleMember = jest.fn();
const mockRemoveRoleMember = jest.fn();
const mockListOrganizationMembers = jest.fn();
const mockAddOrganizationMember = jest.fn();
const mockUpdateOrganizationMember = jest.fn();
const mockRemoveOrganizationMember = jest.fn();
const mockGetOrganizationAccessMap = jest.fn();
const mockInviteOrganizationMember = jest.fn();
const mockGetSsoConfig = jest.fn();
const mockSetSsoRoleMapping = jest.fn();
const mockListAdminTelemetry = jest.fn();
const mockGetAdminSkillSyncStatus = jest.fn();
const mockListAdminCodeEnvironments = jest.fn();

jest.mock('../adminApi', () => ({
  listRoleGrants: (...args: unknown[]) => mockListRoleGrants(...args),
  assignRoleGrant: (...args: unknown[]) => mockAssignRoleGrant(...args),
  revokeRoleGrant: (...args: unknown[]) => mockRevokeRoleGrant(...args),
  updateAdminRole: (...args: unknown[]) => mockUpdateAdminRole(...args),
  createAdminRole: (...args: unknown[]) => mockCreateAdminRole(...args),
  deleteAdminRole: (...args: unknown[]) => mockDeleteAdminRole(...args),
  addRoleMember: (...args: unknown[]) => mockAddRoleMember(...args),
  removeRoleMember: (...args: unknown[]) => mockRemoveRoleMember(...args),
  listOrganizationMembers: (...args: unknown[]) => mockListOrganizationMembers(...args),
  addOrganizationMember: (...args: unknown[]) => mockAddOrganizationMember(...args),
  updateOrganizationMember: (...args: unknown[]) => mockUpdateOrganizationMember(...args),
  removeOrganizationMember: (...args: unknown[]) => mockRemoveOrganizationMember(...args),
  getOrganizationAccessMap: (...args: unknown[]) => mockGetOrganizationAccessMap(...args),
  inviteOrganizationMember: (...args: unknown[]) => mockInviteOrganizationMember(...args),
  getSsoConfig: (...args: unknown[]) => mockGetSsoConfig(...args),
  setSsoRoleMapping: (...args: unknown[]) => mockSetSsoRoleMapping(...args),
  listAdminTelemetry: (...args: unknown[]) => mockListAdminTelemetry(...args),
  getAdminSkillSyncStatus: (...args: unknown[]) => mockGetAdminSkillSyncStatus(...args),
  listAdminCodeEnvironments: (...args: unknown[]) => mockListAdminCodeEnvironments(...args),
}));

jest.mock('~/components/Nav/SettingsTabs/Integrations/LangfuseConnection', () => ({
  __esModule: true,
  default: () => <div data-testid="langfuse-connection-stub" />,
}));

jest.mock('~/data-provider/Admin/Console', () => ({
  listAdminGroups: (...args: unknown[]) => mockListGroups(...args),
  createAdminGroup: (...args: unknown[]) => mockCreateGroup(...args),
  deleteAdminGroup: (...args: unknown[]) => mockDeleteGroup(...args),
  listAdminRoles: (...args: unknown[]) => mockListRoles(...args),
  listAdminRoleMembers: (...args: unknown[]) => mockListRoleMembers(...args),
  listOrganizations: (...args: unknown[]) => mockListOrganizations(...args),
  createOrganization: (...args: unknown[]) => mockCreateOrganization(...args),
  deleteOrganization: (...args: unknown[]) => mockDeleteOrganization(...args),
  listWorkspaces: (...args: unknown[]) => mockListWorkspaces(...args),
  createWorkspace: (...args: unknown[]) => mockCreateWorkspace(...args),
  deleteWorkspace: (...args: unknown[]) => mockDeleteWorkspace(...args),
  getAdminSsoStatus: (...args: unknown[]) => mockGetAdminSsoStatus(...args),
}));

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({
    data: { emailLoginEnabled: true, socialLoginEnabled: true, registrationEnabled: false },
  }),
}));

let mockIsAdmin = true;

jest.mock('../index', () => ({
  __esModule: true,
  useIsAdmin: () => mockIsAdmin,
  localizeKey: (_localize: (key: string) => string, key: string) => key,
  AdminLayout: ({ title, children }: { title: string; children?: React.ReactNode }) => (
    <section>
      <h1>{title}</h1>
      {children}
    </section>
  ),
  AdminToolbar: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  AdminEmptyState: ({ description }: { description: string }) => <div>{description}</div>,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({ showToast: mockShowToast }),
}));

function renderConsole() {
  return render(
    <MemoryRouter>
      <AdminConsole />
    </MemoryRouter>,
  );
}

describe('AdminConsole', () => {
  beforeEach(() => {
    mockIsAdmin = true;
    mockListGroups.mockReset().mockResolvedValue({
      groups: [{ id: 'g1', name: 'Support', description: 'Support team' }],
      total: 1,
    });
    mockCreateGroup.mockReset().mockResolvedValue({ id: 'g2', name: 'Sales' });
    mockDeleteGroup.mockReset().mockResolvedValue(undefined);
    mockListRoles.mockReset().mockResolvedValue({
      roles: [{ name: 'ADMIN', description: 'Administrators' }],
      total: 1,
    });
    mockListRoleMembers
      .mockReset()
      .mockResolvedValue({ members: [{ id: 'u1', name: 'Ada Lovelace' }], total: 1 });
    mockListOrganizations
      .mockReset()
      .mockResolvedValue([{ id: 'o1', name: 'Acme', slug: 'acme', status: 'active' }]);
    mockCreateOrganization.mockReset().mockResolvedValue({ id: 'o2', name: 'Globex' });
    mockDeleteOrganization.mockReset().mockResolvedValue(undefined);
    mockListWorkspaces
      .mockReset()
      .mockResolvedValue([{ id: 'w1', organizationId: 'o1', name: 'Core', visibility: 'org' }]);
    mockCreateWorkspace.mockReset().mockResolvedValue({ id: 'w2', name: 'Growth' });
    mockDeleteWorkspace.mockReset().mockResolvedValue(undefined);
    mockGetAdminSsoStatus.mockReset().mockResolvedValue({
      emailLoginEnabled: true,
      socialLoginEnabled: false,
      registrationEnabled: false,
      providers: [
        { id: 'google', enabled: true },
        { id: 'openid', enabled: false },
      ],
    });
    mockListRoleGrants
      .mockReset()
      .mockResolvedValue([
        { principalType: 'ROLE', principalId: 'ADMIN', capability: 'manage:roles' },
      ]);
    mockAssignRoleGrant.mockReset().mockResolvedValue({
      principalType: 'ROLE',
      principalId: 'ADMIN',
      capability: 'read:users',
    });
    mockRevokeRoleGrant.mockReset().mockResolvedValue(undefined);
    mockUpdateAdminRole.mockReset().mockResolvedValue({ name: 'ADMIN' });
    mockCreateAdminRole.mockReset().mockResolvedValue({ name: 'SUPPORT' });
    mockDeleteAdminRole.mockReset().mockResolvedValue(undefined);
    mockAddRoleMember.mockReset().mockResolvedValue(undefined);
    mockRemoveRoleMember.mockReset().mockResolvedValue(undefined);
    mockListOrganizationMembers
      .mockReset()
      .mockResolvedValue([
        { organizationId: 'o1', userId: 'u1', role: 'member', status: 'active' },
      ]);
    mockAddOrganizationMember.mockReset().mockResolvedValue({
      organizationId: 'o1',
      userId: 'u2',
      role: 'member',
      status: 'invited',
    });
    mockUpdateOrganizationMember.mockReset().mockResolvedValue({
      organizationId: 'o1',
      userId: 'u1',
      role: 'admin',
      status: 'active',
    });
    mockRemoveOrganizationMember.mockReset().mockResolvedValue(undefined);
    mockGetOrganizationAccessMap.mockReset().mockResolvedValue({
      organizationId: 'o1',
      role: 'owner',
      seatCount: 1,
      roles: {
        member: {
          workspaceRole: 'member',
          seats: 1,
          canManageMembers: false,
          canManageBilling: false,
          canManageOrganization: false,
          canCreateWorkspaces: false,
        },
        owner: {
          workspaceRole: 'owner',
          seats: 1,
          canManageMembers: true,
          canManageBilling: true,
          canManageOrganization: true,
          canCreateWorkspaces: true,
        },
      },
    });
    mockInviteOrganizationMember.mockReset().mockResolvedValue({
      organizationId: 'o1',
      userId: 'u3',
      role: 'member',
      status: 'invited',
    });
    mockGetSsoConfig.mockReset().mockResolvedValue({
      providers: [{ id: 'google', enabled: true }],
      roleMapping: { defaultRole: 'USER', mappings: { admin: 'ADMIN' } },
    });
    mockSetSsoRoleMapping.mockReset().mockResolvedValue({
      defaultRole: 'USER',
      mappings: { admin: 'ADMIN' },
    });
    mockListAdminTelemetry.mockReset().mockResolvedValue({
      events: [],
      hasMore: false,
      limit: 25,
      offset: 0,
    });
    mockGetAdminSkillSyncStatus.mockReset().mockResolvedValue({
      enabled: false,
      intervalMinutes: 60,
      runOnStartup: false,
      sources: [],
      credentials: [],
    });
    mockListAdminCodeEnvironments.mockReset().mockResolvedValue({ environments: [] });
    mockShowToast.mockReset();
  });

  it('redirects non-admin users to a new chat', () => {
    mockIsAdmin = false;
    render(
      <MemoryRouter initialEntries={['/admin/console']}>
        <Routes>
          <Route path="/admin/console" element={<AdminConsole />} />
          <Route path="/c/new" element={<div data-testid="new-chat" />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('new-chat')).toBeInTheDocument();
  });

  it('lists groups, creates one and deletes one', async () => {
    renderConsole();
    expect(await screen.findByText('Support')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('com_ui_admin_console_group_name'), {
      target: { value: 'Sales' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_console_create_group' }));
    await waitFor(() =>
      expect(mockCreateGroup).toHaveBeenCalledWith({ name: 'Sales', description: undefined }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_console_delete Support' }));
    await waitFor(() => expect(mockDeleteGroup).toHaveBeenCalledWith('g1'));
  });

  it('shows role members on demand', async () => {
    renderConsole();
    fireEvent.click(screen.getByTestId('admin-console-tab-roles'));
    expect(await screen.findByText('ADMIN')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_console_role_members' }));
    await waitFor(() => expect(mockListRoleMembers).toHaveBeenCalledWith('ADMIN'));
    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
  });

  it('creates and deletes organizations', async () => {
    renderConsole();
    fireEvent.click(screen.getByTestId('admin-console-tab-organizations'));
    expect(await screen.findByText('Acme')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('com_ui_admin_console_organization_name'), {
      target: { value: 'Globex' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'com_ui_admin_console_create_organization' }),
    );
    await waitFor(() => expect(mockCreateOrganization).toHaveBeenCalledWith({ name: 'Globex' }));

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_console_delete Acme' }));
    await waitFor(() => expect(mockDeleteOrganization).toHaveBeenCalledWith('o1'));
  });

  it('loads workspaces for the selected organization and creates one', async () => {
    renderConsole();
    fireEvent.click(screen.getByTestId('admin-console-tab-workspaces'));
    expect(await screen.findByText('Core')).toBeInTheDocument();
    expect(mockListWorkspaces).toHaveBeenCalledWith('o1');
    fireEvent.change(screen.getByLabelText('com_ui_admin_console_workspace_name'), {
      target: { value: 'Growth' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_console_create_workspace' }));
    await waitFor(() =>
      expect(mockCreateWorkspace).toHaveBeenCalledWith({ organizationId: 'o1', name: 'Growth' }),
    );
  });

  it('loads per-provider SSO status and shows the read-only configuration note', async () => {
    renderConsole();
    fireEvent.click(screen.getByTestId('admin-console-tab-sso'));
    await waitFor(() => expect(mockGetAdminSsoStatus).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId('admin-console-sso-provider-google')).toHaveTextContent(
      'com_ui_admin_console_sso_enabled',
    );
    expect(screen.getByTestId('admin-console-sso-provider-openid')).toHaveTextContent(
      'com_ui_admin_console_sso_disabled',
    );
    expect(screen.getByText('com_ui_admin_console_sso_readonly')).toBeInTheDocument();
    expect(screen.getByLabelText('com_ui_admin_console_sso_default_role')).toHaveValue('USER');
    expect(screen.getByLabelText('com_ui_admin_console_sso_mappings')).toHaveValue('admin=ADMIN');
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_console_sso_save_mapping' }));
    await waitFor(() =>
      expect(mockSetSsoRoleMapping).toHaveBeenCalledWith({
        defaultRole: 'USER',
        mappings: { admin: 'ADMIN' },
      }),
    );
    expect(
      screen.getByRole('link', { name: 'com_ui_admin_console_sso_open_enterprise' }),
    ).toHaveAttribute('href', '/admin/enterprise');
  });

  it('switches to telemetry, skills, langfuse and code environment tabs', async () => {
    renderConsole();
    fireEvent.click(screen.getByTestId('admin-console-tab-telemetry'));
    expect(
      await screen.findByRole('heading', { name: 'com_ui_admin_telemetry_title' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(mockListAdminTelemetry).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId('admin-console-tab-skills'));
    expect(
      await screen.findByRole('heading', { name: 'com_ui_admin_skills_title' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(mockGetAdminSkillSyncStatus).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId('admin-console-tab-langfuse'));
    expect(
      await screen.findByRole('heading', { name: 'com_ui_langfuse_title' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('langfuse-connection-stub')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('admin-console-tab-code-environments'));
    expect(
      await screen.findByRole('heading', { name: 'com_ui_admin_code_env_title' }),
    ).toBeInTheDocument();
    await waitFor(() => expect(mockListAdminCodeEnvironments).toHaveBeenCalled());
  });

  it('reads, assigns and revokes role capability grants and edits roles', async () => {
    renderConsole();
    fireEvent.click(screen.getByTestId('admin-console-tab-roles'));
    expect(await screen.findByText('ADMIN')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_console_role_capabilities' }));
    await waitFor(() => expect(mockListRoleGrants).toHaveBeenCalledWith('ADMIN'));
    expect((await screen.findAllByText('manage:roles')).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_console_assign_grant' }));
    await waitFor(() => expect(mockAssignRoleGrant).toHaveBeenCalledWith('ADMIN', 'access:admin'));

    fireEvent.click(
      screen.getByRole('button', { name: 'com_ui_admin_console_revoke_grant manage:roles' }),
    );
    await waitFor(() => expect(mockRevokeRoleGrant).toHaveBeenCalledWith('ADMIN', 'manage:roles'));

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_console_edit_role' }));
    fireEvent.change(
      screen.getAllByLabelText('com_ui_admin_console_role_description').at(-1) as HTMLElement,
      {
        target: { value: 'Updated description' },
      },
    );
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_console_save' }));
    await waitFor(() =>
      expect(mockUpdateAdminRole).toHaveBeenCalledWith('ADMIN', {
        name: 'ADMIN',
        description: 'Updated description',
      }),
    );
  });

  it('manages organization memberships including invited status', async () => {
    renderConsole();
    fireEvent.click(screen.getByTestId('admin-console-tab-organizations'));
    expect(await screen.findByText('Acme')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_console_org_members' }));
    await waitFor(() => expect(mockListOrganizationMembers).toHaveBeenCalledWith('o1'));
    expect(await screen.findByText('u1')).toBeInTheDocument();
    expect(screen.getByTestId('admin-console-org-access-map-o1')).toHaveTextContent(
      'com_ui_admin_console_billing_yes',
    );

    fireEvent.change(screen.getByLabelText('com_ui_admin_console_invite_email'), {
      target: { value: 'new@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_console_invite_send' }));
    await waitFor(() =>
      expect(mockInviteOrganizationMember).toHaveBeenCalledWith('o1', {
        email: 'new@example.com',
        role: 'member',
      }),
    );

    fireEvent.change(screen.getByLabelText('com_ui_admin_console_member_user_id'), {
      target: { value: 'u2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_admin_console_add_member' }));
    await waitFor(() =>
      expect(mockAddOrganizationMember).toHaveBeenCalledWith('o1', {
        userId: 'u2',
        role: 'member',
        status: 'active',
      }),
    );

    fireEvent.change(screen.getByLabelText('com_ui_admin_console_member_status u1'), {
      target: { value: 'suspended' },
    });
    await waitFor(() =>
      expect(mockUpdateOrganizationMember).toHaveBeenCalledWith('o1', 'u1', {
        status: 'suspended',
      }),
    );
  });
});
