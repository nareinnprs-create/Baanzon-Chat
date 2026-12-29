/* eslint-disable no-nested-ternary */
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Input, Label, Spinner, useToastContext } from '@librechat/client';
import { Building2, FolderKanban, KeyRound, ShieldCheck, Users, UsersRound } from 'lucide-react';
import type {
  AdminGroup,
  AdminMember,
  AdminOrganization,
  AdminRole,
  AdminSsoStatus,
  AdminWorkspace,
} from '~/data-provider/Admin/Console';
import type { TranslationKeys } from '~/hooks';
import {
  createAdminGroup,
  createOrganization,
  createWorkspace,
  deleteAdminGroup,
  deleteOrganization,
  deleteWorkspace,
  getAdminSsoStatus,
  listAdminGroups,
  listAdminRoleMembers,
  listAdminRoles,
  listOrganizations,
  listWorkspaces,
} from '~/data-provider/Admin/Console';
import { AdminEmptyState, AdminLayout, AdminToolbar, useIsAdmin } from './index';
import { useGetStartupConfig } from '~/data-provider';
import { useLocalize } from '~/hooks';

type ConsoleTab = 'groups' | 'roles' | 'workspaces' | 'organizations' | 'sso';

const TABS: ReadonlyArray<{ id: ConsoleTab; labelKey: string; icon: typeof Users }> = [
  { id: 'groups', labelKey: 'com_ui_admin_console_tab_groups', icon: Users },
  { id: 'roles', labelKey: 'com_ui_admin_console_tab_roles', icon: KeyRound },
  { id: 'workspaces', labelKey: 'com_ui_admin_console_tab_workspaces', icon: FolderKanban },
  { id: 'organizations', labelKey: 'com_ui_admin_console_tab_organizations', icon: Building2 },
  { id: 'sso', labelKey: 'com_ui_admin_console_tab_sso', icon: ShieldCheck },
];

function memberLabel(member: AdminMember): string {
  return member.name || member.username || member.email || member.id || member._id || 'Unknown';
}

/**
 * Admin console: groups, roles, organizations, workspaces and SSO status using
 * the existing admin/organization/workspace endpoints.
 */
export default function AdminConsole() {
  const localize = useLocalize();
  const isAdmin = useIsAdmin();
  const { showToast } = useToastContext();
  const { data: startupConfig } = useGetStartupConfig();
  const [tab, setTab] = useState<ConsoleTab>('groups');

  const [groups, setGroups] = useState<AdminGroup[]>([]);
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [organizations, setOrganizations] = useState<AdminOrganization[]>([]);
  const [workspaces, setWorkspaces] = useState<AdminWorkspace[]>([]);
  const [roleMembers, setRoleMembers] = useState<Record<string, AdminMember[]>>({});
  const [selectedRole, setSelectedRole] = useState<string | null>(null);
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ssoStatus, setSsoStatus] = useState<AdminSsoStatus | null>(null);
  const [ssoLoading, setSsoLoading] = useState(false);
  const [ssoError, setSsoError] = useState<string | null>(null);

  const [groupName, setGroupName] = useState('');
  const [groupDescription, setGroupDescription] = useState('');
  const [orgName, setOrgName] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');

  const reportError = useCallback(() => {
    showToast({ message: localize('com_ui_admin_console_action_error'), status: 'error' });
  }, [localize, showToast]);

  const loadGroups = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await listAdminGroups({ limit: 100, offset: 0 });
      setGroups(result.groups);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadRoles = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const result = await listAdminRoles();
      setRoles(result.roles);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadOrganizations = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const list = await listOrganizations();
      setOrganizations(list);
      setSelectedOrgId((current) => current || list[0]?.id || '');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  const loadSso = useCallback(async () => {
    setSsoLoading(true);
    setSsoError(null);
    try {
      setSsoStatus(await getAdminSsoStatus());
    } catch (err) {
      setSsoError((err as Error).message);
    } finally {
      setSsoLoading(false);
    }
  }, []);

  const loadWorkspaces = useCallback(async (organizationId: string) => {
    if (!organizationId) {
      setWorkspaces([]);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      setWorkspaces(await listWorkspaces(organizationId));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    if (tab === 'groups') void loadGroups();
    else if (tab === 'roles') void loadRoles();
    else if (tab === 'organizations') void loadOrganizations();
    else if (tab === 'workspaces') void loadOrganizations();
    else if (tab === 'sso') void loadSso();
  }, [isAdmin, tab, loadGroups, loadRoles, loadOrganizations, loadSso]);

  useEffect(() => {
    if (isAdmin && tab === 'workspaces' && selectedOrgId) {
      void loadWorkspaces(selectedOrgId);
    }
  }, [isAdmin, tab, selectedOrgId, loadWorkspaces]);

  const handleCreateGroup = async () => {
    if (!groupName.trim()) return;
    try {
      await createAdminGroup({
        name: groupName.trim(),
        description: groupDescription.trim() || undefined,
      });
      setGroupName('');
      setGroupDescription('');
      showToast({ message: localize('com_ui_admin_console_created'), status: 'success' });
      await loadGroups();
    } catch {
      reportError();
    }
  };

  const handleDeleteGroup = async (id: string) => {
    try {
      await deleteAdminGroup(id);
      showToast({ message: localize('com_ui_admin_console_deleted'), status: 'success' });
      await loadGroups();
    } catch {
      reportError();
    }
  };

  const handleShowRoleMembers = async (name: string) => {
    setSelectedRole(name);
    if (roleMembers[name] != null) return;
    try {
      const result = await listAdminRoleMembers(name);
      setRoleMembers((current) => ({ ...current, [name]: result.members }));
    } catch {
      reportError();
    }
  };

  const handleCreateOrganization = async () => {
    if (!orgName.trim()) return;
    try {
      await createOrganization({ name: orgName.trim() });
      setOrgName('');
      showToast({ message: localize('com_ui_admin_console_created'), status: 'success' });
      await loadOrganizations();
    } catch {
      reportError();
    }
  };

  const handleDeleteOrganization = async (id: string) => {
    try {
      await deleteOrganization(id);
      showToast({ message: localize('com_ui_admin_console_deleted'), status: 'success' });
      if (selectedOrgId === id) setSelectedOrgId('');
      await loadOrganizations();
    } catch {
      reportError();
    }
  };

  const handleCreateWorkspace = async () => {
    if (!workspaceName.trim() || !selectedOrgId) return;
    try {
      await createWorkspace({ organizationId: selectedOrgId, name: workspaceName.trim() });
      setWorkspaceName('');
      showToast({ message: localize('com_ui_admin_console_created'), status: 'success' });
      await loadWorkspaces(selectedOrgId);
    } catch {
      reportError();
    }
  };

  const handleDeleteWorkspace = async (id: string) => {
    try {
      await deleteWorkspace(id);
      showToast({ message: localize('com_ui_admin_console_deleted'), status: 'success' });
      await loadWorkspaces(selectedOrgId);
    } catch {
      reportError();
    }
  };

  if (!isAdmin) {
    return null;
  }

  const activeTab = TABS.find((item) => item.id === tab);

  return (
    <div className="mx-auto w-full max-w-5xl p-4 sm:p-6" data-testid="admin-console">
      <AdminLayout
        title={localize('com_ui_admin_console_title')}
        description={localize('com_ui_admin_console_description')}
        icon={UsersRound}
        headingLevel={2}
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              if (tab === 'groups') void loadGroups();
              else if (tab === 'roles') void loadRoles();
              else if (tab === 'organizations') void loadOrganizations();
              else if (tab === 'workspaces') void loadWorkspaces(selectedOrgId);
              else if (tab === 'sso') void loadSso();
            }}
          >
            {localize('com_ui_admin_console_refresh')}
          </Button>
        }
      >
        <div
          role="tablist"
          aria-label={localize('com_ui_admin_console_title')}
          className="flex flex-wrap gap-1.5"
        >
          {TABS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`admin-console-tab-${item.id}`}
                onClick={() => setTab(item.id)}
                className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary ${
                  active
                    ? 'border-accent-primary bg-surface-tertiary text-text-primary'
                    : 'border-border-light text-text-secondary hover:text-text-primary'
                }`}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {localize(item.labelKey as TranslationKeys)}
              </button>
            );
          })}
        </div>

        <div
          role="tabpanel"
          aria-label={activeTab ? localize(activeTab.labelKey as TranslationKeys) : undefined}
        >
          {tab === 'sso' ? (
            <section
              className="rounded-xl border border-border-light bg-surface-primary p-4"
              data-testid="admin-console-sso"
            >
              <h2 className="text-sm font-semibold text-text-primary">
                {localize('com_ui_admin_console_sso_heading')}
              </h2>
              <p className="mt-1 text-xs text-text-secondary">
                {localize('com_ui_admin_console_sso_description')}
              </p>
              {ssoLoading ? (
                <div
                  role="status"
                  className="flex items-center gap-2 py-4 text-sm text-text-secondary"
                >
                  <Spinner className="size-4" aria-hidden="true" />
                  {localize('com_ui_admin_console_loading')}
                </div>
              ) : ssoError != null ? (
                <Alert variant="error" role="alert" className="mt-3">
                  {ssoError}
                </Alert>
              ) : (
                <>
                  <h3 className="mt-4 text-xs font-medium uppercase tracking-wide text-text-secondary">
                    {localize('com_ui_admin_console_sso_status')}
                  </h3>
                  <ul className="mt-2 divide-y divide-border-light text-sm">
                    {(
                      [
                        [
                          'com_ui_admin_console_sso_email_login',
                          ssoStatus?.emailLoginEnabled ?? startupConfig?.emailLoginEnabled,
                        ],
                        [
                          'com_ui_admin_console_sso_social_login',
                          ssoStatus?.socialLoginEnabled ?? startupConfig?.socialLoginEnabled,
                        ],
                        [
                          'com_ui_admin_console_sso_registration',
                          ssoStatus?.registrationEnabled ?? startupConfig?.registrationEnabled,
                        ],
                      ] as Array<[string, boolean | null | undefined]>
                    ).map(([labelKey, enabled]) => (
                      <li key={labelKey} className="flex items-center justify-between gap-2 py-2">
                        <span className="text-text-primary">
                          {localize(labelKey as TranslationKeys)}
                        </span>
                        <span className="text-xs text-text-secondary">
                          {enabled === true
                            ? localize('com_ui_admin_console_sso_enabled')
                            : localize('com_ui_admin_console_sso_disabled')}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {(ssoStatus?.providers?.length ?? 0) > 0 && (
                    <>
                      <h3 className="mt-4 text-xs font-medium uppercase tracking-wide text-text-secondary">
                        {localize('com_ui_admin_console_sso_providers')}
                      </h3>
                      <ul className="mt-2 divide-y divide-border-light text-sm">
                        {ssoStatus!.providers.map((provider) => (
                          <li
                            key={provider.id}
                            data-testid={`admin-console-sso-provider-${provider.id}`}
                            className="flex items-center justify-between gap-2 py-2"
                          >
                            <span className="text-text-primary">
                              {localize(
                                `com_ui_admin_console_sso_provider_${provider.id}` as TranslationKeys,
                              )}
                            </span>
                            <span className="text-xs text-text-secondary">
                              {provider.enabled
                                ? localize('com_ui_admin_console_sso_enabled')
                                : localize('com_ui_admin_console_sso_disabled')}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </>
              )}
              <Alert variant="info" className="mt-3">
                {localize('com_ui_admin_console_sso_gap')}
              </Alert>
              <Link
                to="/admin/enterprise"
                className="mt-3 inline-flex min-h-10 items-center text-sm font-medium text-accent-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              >
                {localize('com_ui_admin_console_sso_open_enterprise')}
              </Link>
            </section>
          ) : (
            <div className="flex flex-col gap-3">
              {error != null && (
                <Alert variant="error" role="alert">
                  {error}
                </Alert>
              )}
              {isLoading && (
                <div role="status" className="flex items-center gap-2 text-sm text-text-secondary">
                  <Spinner className="size-4" aria-hidden="true" />
                  {localize('com_ui_admin_console_loading')}
                </div>
              )}

              {tab === 'groups' && !isLoading && (
                <>
                  <AdminToolbar ariaLabel={localize('com_ui_admin_console_groups_heading')}>
                    <div className="grid w-full gap-2 sm:grid-cols-[1fr_1.4fr_auto] sm:items-end">
                      <div>
                        <Label htmlFor="admin-console-group-name">
                          {localize('com_ui_admin_console_group_name')}
                        </Label>
                        <Input
                          id="admin-console-group-name"
                          value={groupName}
                          onChange={(event) => setGroupName(event.target.value)}
                        />
                      </div>
                      <div>
                        <Label htmlFor="admin-console-group-description">
                          {localize('com_ui_admin_console_group_description')}
                        </Label>
                        <Input
                          id="admin-console-group-description"
                          value={groupDescription}
                          onChange={(event) => setGroupDescription(event.target.value)}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="submit"
                        onClick={() => void handleCreateGroup()}
                        disabled={!groupName.trim()}
                      >
                        {localize('com_ui_admin_console_create_group')}
                      </Button>
                    </div>
                  </AdminToolbar>
                  {groups.length === 0 ? (
                    <AdminEmptyState description={localize('com_ui_admin_console_groups_empty')} />
                  ) : (
                    <ul
                      data-testid="admin-console-groups-list"
                      className="divide-y divide-border-light rounded-xl border border-border-light"
                    >
                      {groups.map((group) => {
                        const id = group.id ?? group._id ?? group.name;
                        return (
                          <li
                            key={id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-text-primary">{group.name}</p>
                              {group.description && (
                                <p className="text-xs text-text-secondary">{group.description}</p>
                              )}
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => void handleDeleteGroup(id)}
                              aria-label={`${localize('com_ui_admin_console_delete')} ${group.name}`}
                            >
                              {localize('com_ui_admin_console_delete')}
                            </Button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </>
              )}

              {tab === 'roles' && !isLoading && (
                <>
                  {roles.length === 0 ? (
                    <AdminEmptyState description={localize('com_ui_admin_console_roles_empty')} />
                  ) : (
                    <ul
                      data-testid="admin-console-roles-list"
                      className="divide-y divide-border-light rounded-xl border border-border-light"
                    >
                      {roles.map((role) => (
                        <li key={role.name} className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-sm font-medium text-text-primary">{role.name}</p>
                              {role.description && (
                                <p className="text-xs text-text-secondary">{role.description}</p>
                              )}
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-expanded={selectedRole === role.name}
                              onClick={() => void handleShowRoleMembers(role.name)}
                            >
                              {localize('com_ui_admin_console_role_members')}
                            </Button>
                          </div>
                          {selectedRole === role.name && (
                            <div className="mt-2 rounded-lg bg-surface-secondary p-2 text-xs">
                              {roleMembers[role.name] == null ? (
                                <Spinner className="size-4" />
                              ) : roleMembers[role.name].length === 0 ? (
                                <p className="text-text-secondary">
                                  {localize('com_ui_admin_console_role_members_empty')}
                                </p>
                              ) : (
                                <ul className="flex flex-wrap gap-1.5">
                                  {roleMembers[role.name].map((member) => (
                                    <li
                                      key={member.id ?? member._id ?? memberLabel(member)}
                                      className="rounded-full border border-border-light px-2 py-0.5 text-text-primary"
                                    >
                                      {memberLabel(member)}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}

              {tab === 'organizations' && !isLoading && (
                <>
                  <AdminToolbar ariaLabel={localize('com_ui_admin_console_organizations_heading')}>
                    <div className="flex w-full flex-wrap items-end gap-2">
                      <div className="min-w-48 flex-1">
                        <Label htmlFor="admin-console-org-name">
                          {localize('com_ui_admin_console_organization_name')}
                        </Label>
                        <Input
                          id="admin-console-org-name"
                          value={orgName}
                          onChange={(event) => setOrgName(event.target.value)}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="submit"
                        onClick={() => void handleCreateOrganization()}
                        disabled={!orgName.trim()}
                      >
                        {localize('com_ui_admin_console_create_organization')}
                      </Button>
                    </div>
                  </AdminToolbar>
                  {organizations.length === 0 ? (
                    <AdminEmptyState
                      description={localize('com_ui_admin_console_organizations_empty')}
                    />
                  ) : (
                    <ul
                      data-testid="admin-console-organizations-list"
                      className="divide-y divide-border-light rounded-xl border border-border-light"
                    >
                      {organizations.map((org) => (
                        <li
                          key={org.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                        >
                          <div>
                            <p className="text-sm font-medium text-text-primary">{org.name}</p>
                            <p className="text-xs text-text-secondary">
                              {org.slug ?? org.id} · {org.status ?? 'active'}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void handleDeleteOrganization(org.id)}
                            aria-label={`${localize('com_ui_admin_console_delete')} ${org.name}`}
                          >
                            {localize('com_ui_admin_console_delete')}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}

              {tab === 'workspaces' && (
                <>
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-48 flex-1">
                      <Label htmlFor="admin-console-workspace-org">
                        {localize('com_ui_admin_console_select_organization')}
                      </Label>
                      <select
                        id="admin-console-workspace-org"
                        value={selectedOrgId}
                        onChange={(event) => setSelectedOrgId(event.target.value)}
                        className="mt-1 w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                      >
                        <option value="">
                          {localize('com_ui_admin_console_select_organization_placeholder')}
                        </option>
                        {organizations.map((org) => (
                          <option key={org.id} value={org.id}>
                            {org.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="min-w-48 flex-1">
                      <Label htmlFor="admin-console-workspace-name">
                        {localize('com_ui_admin_console_workspace_name')}
                      </Label>
                      <Input
                        id="admin-console-workspace-name"
                        value={workspaceName}
                        onChange={(event) => setWorkspaceName(event.target.value)}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="submit"
                      onClick={() => void handleCreateWorkspace()}
                      disabled={!workspaceName.trim() || !selectedOrgId}
                    >
                      {localize('com_ui_admin_console_create_workspace')}
                    </Button>
                  </div>
                  {!isLoading &&
                    (workspaces.length === 0 ? (
                      <AdminEmptyState
                        description={localize('com_ui_admin_console_workspaces_empty')}
                      />
                    ) : (
                      <ul
                        data-testid="admin-console-workspaces-list"
                        className="divide-y divide-border-light rounded-xl border border-border-light"
                      >
                        {workspaces.map((workspace) => (
                          <li
                            key={workspace.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
                          >
                            <div>
                              <p className="text-sm font-medium text-text-primary">
                                {workspace.name}
                              </p>
                              <p className="text-xs text-text-secondary">
                                {workspace.visibility ?? 'org'}
                                {workspace.description ? ` · ${workspace.description}` : ''}
                              </p>
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => void handleDeleteWorkspace(workspace.id)}
                              aria-label={`${localize('com_ui_admin_console_delete')} ${workspace.name}`}
                            >
                              {localize('com_ui_admin_console_delete')}
                            </Button>
                          </li>
                        ))}
                      </ul>
                    ))}
                </>
              )}
            </div>
          )}
        </div>
      </AdminLayout>
    </div>
  );
}
