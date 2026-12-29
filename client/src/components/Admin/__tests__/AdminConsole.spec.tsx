import React from 'react';
import { MemoryRouter } from 'react-router-dom';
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

jest.mock('../index', () => ({
  __esModule: true,
  useIsAdmin: () => true,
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
    mockShowToast.mockReset();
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
    expect(screen.getByText('com_ui_admin_console_sso_gap')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'com_ui_admin_console_sso_open_enterprise' }),
    ).toHaveAttribute('href', '/admin/enterprise');
  });
});
