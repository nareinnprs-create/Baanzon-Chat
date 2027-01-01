/* eslint-disable no-nested-ternary */
import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Alert, Button, Input, Label, Spinner, useToastContext } from '@librechat/client';
import {
  Activity,
  BarChart3,
  Building2,
  FolderKanban,
  KeyRound,
  ShieldCheck,
  Sparkles,
  Terminal,
  Users,
  UsersRound,
} from 'lucide-react';
import type {
  AdminGroup,
  AdminMember,
  AdminOrganization,
  AdminRole,
  AdminSsoStatus,
  AdminWorkspace,
} from '~/data-provider/Admin/Console';
import type { AdminGrant, OrgAccessMap, OrgMember, SsoConfig } from './adminApi';
import type { TranslationKeys } from '~/hooks';
import {
  addOrganizationMember,
  addRoleMember,
  assignRoleGrant,
  createAdminRole,
  deleteAdminRole,
  getOrganizationAccessMap,
  getSsoConfig,
  inviteOrganizationMember,
  listOrganizationMembers,
  listRoleGrants,
  removeOrganizationMember,
  removeRoleMember,
  revokeRoleGrant,
  setSsoRoleMapping,
  updateAdminRole,
  updateOrganizationMember,
} from './adminApi';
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
import { AdminEmptyState, AdminLayout, AdminToolbar, localizeKey, useIsAdmin } from './index';
import CodeEnvironmentsPanel from './CodeEnvironmentsPanel';
import AdminLangfusePanel from './AdminLangfusePanel';
import { useGetStartupConfig } from '~/data-provider';
import TelemetryPanel from './TelemetryPanel';
import SkillsPanel from './SkillsPanel';
import { useLocalize } from '~/hooks';

type ConsoleTab =
  | 'groups'
  | 'roles'
  | 'workspaces'
  | 'organizations'
  | 'sso'
  | 'telemetry'
  | 'skills'
  | 'langfuse'
  | 'code-environments';

const OPS_TABS: ReadonlyArray<ConsoleTab> = [
  'telemetry',
  'skills',
  'langfuse',
  'code-environments',
];

const CAPABILITY_OPTIONS = [
  'access:admin',
  'read:users',
  'manage:users',
  'read:groups',
  'manage:groups',
  'read:roles',
  'manage:roles',
  'read:configs',
  'manage:configs',
  'assign:configs',
  'read:usage',
  'read:insights',
  'read:agents',
  'manage:agents',
  'manage:mcpservers',
  'manage:code_environments',
  'read:prompts',
  'manage:prompts',
  'read:skills',
  'manage:skills',
  'read:sharedlinks',
  'manage:sharedlinks',
  'read:audit_log',
];

const ORG_ROLES = ['admin', 'member', 'viewer'];
const ORG_STATUSES = ['active', 'invited', 'suspended'];

const TABS: ReadonlyArray<{ id: ConsoleTab; labelKey: string; icon: typeof Users }> = [
  { id: 'groups', labelKey: 'com_ui_admin_console_tab_groups', icon: Users },
  { id: 'roles', labelKey: 'com_ui_admin_console_tab_roles', icon: KeyRound },
  { id: 'workspaces', labelKey: 'com_ui_admin_console_tab_workspaces', icon: FolderKanban },
  { id: 'organizations', labelKey: 'com_ui_admin_console_tab_organizations', icon: Building2 },
  { id: 'sso', labelKey: 'com_ui_admin_console_tab_sso', icon: ShieldCheck },
  { id: 'telemetry', labelKey: 'com_ui_admin_console_tab_telemetry', icon: Activity },
  { id: 'skills', labelKey: 'com_ui_admin_console_tab_skills', icon: Sparkles },
  { id: 'langfuse', labelKey: 'com_ui_admin_console_tab_langfuse', icon: BarChart3 },
  { id: 'code-environments', labelKey: 'com_ui_admin_console_tab_code_env', icon: Terminal },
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

  const [roleGrants, setRoleGrants] = useState<Record<string, AdminGrant[]>>({});
  const [grantsRole, setGrantsRole] = useState<string | null>(null);
  const [grantsLoading, setGrantsLoading] = useState(false);
  const [grantsError, setGrantsError] = useState<string | null>(null);
  const [capabilityToAssign, setCapabilityToAssign] = useState(CAPABILITY_OPTIONS[0]);
  const [roleMemberInput, setRoleMemberInput] = useState('');
  const [editingRole, setEditingRole] = useState<string | null>(null);
  const [roleEditName, setRoleEditName] = useState('');
  const [roleEditDescription, setRoleEditDescription] = useState('');
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDescription, setNewRoleDescription] = useState('');
  const [orgMembers, setOrgMembers] = useState<Record<string, OrgMember[]>>({});
  const [membersOrgId, setMembersOrgId] = useState<string | null>(null);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [memberUserId, setMemberUserId] = useState('');
  const [memberRole, setMemberRole] = useState('member');
  const [memberStatus, setMemberStatus] = useState('active');
  const [orgAccessMaps, setOrgAccessMaps] = useState<Record<string, OrgAccessMap>>({});
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('member');

  const [ssoConfig, setSsoConfig] = useState<SsoConfig | null>(null);
  const [ssoDefaultRole, setSsoDefaultRole] = useState('USER');
  const [ssoMappingsText, setSsoMappingsText] = useState('');
  const [ssoConfigError, setSsoConfigError] = useState<string | null>(null);
  const [ssoSaving, setSsoSaving] = useState(false);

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
    setSsoConfigError(null);
    const [statusResult, configResult] = await Promise.allSettled([
      getAdminSsoStatus(),
      getSsoConfig(),
    ]);
    if (statusResult.status === 'fulfilled') {
      setSsoStatus(statusResult.value);
    } else {
      setSsoError((statusResult.reason as Error).message);
    }
    if (configResult.status === 'fulfilled') {
      const config = configResult.value;
      setSsoConfig(config);
      setSsoDefaultRole(config.roleMapping?.defaultRole ?? 'USER');
      setSsoMappingsText(
        Object.entries(config.roleMapping?.mappings ?? {})
          .map(([idpRole, appRole]) => `${idpRole}=${appRole}`)
          .join('\n'),
      );
    } else {
      setSsoConfigError((configResult.reason as Error).message);
    }
    setSsoLoading(false);
  }, []);

  const handleSaveSsoMapping = async () => {
    setSsoSaving(true);
    setSsoConfigError(null);
    const mappings: Record<string, string> = {};
    for (const line of ssoMappingsText.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const separator = trimmed.indexOf('=');
      if (separator <= 0) {
        setSsoConfigError(localizeKey(localize, 'com_ui_admin_console_sso_mapping_invalid'));
        setSsoSaving(false);
        return;
      }
      mappings[trimmed.slice(0, separator).trim()] = trimmed.slice(separator + 1).trim();
    }
    try {
      const saved = await setSsoRoleMapping({
        defaultRole: ssoDefaultRole.trim() || 'USER',
        mappings,
      });
      setSsoConfig((current) => (current ? { ...current, roleMapping: saved } : current));
      showToast({
        message: localizeKey(localize, 'com_ui_admin_console_sso_mapping_saved'),
        status: 'success',
      });
    } catch (err) {
      setSsoConfigError(
        err instanceof Error
          ? err.message
          : localizeKey(localize, 'com_ui_admin_console_action_error'),
      );
    } finally {
      setSsoSaving(false);
    }
  };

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

  const handleToggleGrants = async (role: string) => {
    if (grantsRole === role) {
      setGrantsRole(null);
      return;
    }
    setGrantsRole(role);
    setGrantsError(null);
    setGrantsLoading(true);
    try {
      const grants = await listRoleGrants(role);
      setRoleGrants((current) => ({ ...current, [role]: grants }));
    } catch (err) {
      setGrantsError(
        err instanceof Error
          ? err.message
          : localizeKey(localize, 'com_ui_admin_console_action_error'),
      );
    } finally {
      setGrantsLoading(false);
    }
  };

  const handleAssignGrant = async (role: string) => {
    try {
      await assignRoleGrant(role, capabilityToAssign);
      showToast({
        message: localizeKey(localize, 'com_ui_admin_console_grant_assigned'),
        status: 'success',
      });
      const grants = await listRoleGrants(role);
      setRoleGrants((current) => ({ ...current, [role]: grants }));
    } catch (err) {
      setGrantsError(
        err instanceof Error
          ? err.message
          : localizeKey(localize, 'com_ui_admin_console_action_error'),
      );
    }
  };

  const handleRevokeGrant = async (role: string, capability: string) => {
    try {
      await revokeRoleGrant(role, capability);
      showToast({
        message: localizeKey(localize, 'com_ui_admin_console_grant_revoked'),
        status: 'success',
      });
      const grants = await listRoleGrants(role);
      setRoleGrants((current) => ({ ...current, [role]: grants }));
    } catch (err) {
      setGrantsError(
        err instanceof Error
          ? err.message
          : localizeKey(localize, 'com_ui_admin_console_action_error'),
      );
    }
  };

  const handleAddRoleMember = async (role: string) => {
    const userId = roleMemberInput.trim();
    if (!userId) return;
    try {
      await addRoleMember(role, userId);
      setRoleMemberInput('');
      showToast({
        message: localizeKey(localize, 'com_ui_admin_console_member_added'),
        status: 'success',
      });
      const result = await listAdminRoleMembers(role);
      setRoleMembers((current) => ({ ...current, [role]: result.members }));
    } catch (err) {
      showToast({
        message:
          err instanceof Error
            ? err.message
            : localizeKey(localize, 'com_ui_admin_console_action_error'),
        status: 'error',
      });
    }
  };

  const handleRemoveRoleMember = async (role: string, userId: string) => {
    try {
      await removeRoleMember(role, userId);
      showToast({
        message: localizeKey(localize, 'com_ui_admin_console_member_removed'),
        status: 'success',
      });
      const result = await listAdminRoleMembers(role);
      setRoleMembers((current) => ({ ...current, [role]: result.members }));
    } catch (err) {
      showToast({
        message:
          err instanceof Error
            ? err.message
            : localizeKey(localize, 'com_ui_admin_console_action_error'),
        status: 'error',
      });
    }
  };

  const startEditRole = (name: string, description?: string) => {
    setEditingRole(name);
    setRoleEditName(name);
    setRoleEditDescription(description ?? '');
  };

  const handleSaveRole = async (originalName: string) => {
    if (!roleEditName.trim()) return;
    try {
      await updateAdminRole(originalName, {
        name: roleEditName.trim(),
        description: roleEditDescription.trim(),
      });
      setEditingRole(null);
      showToast({
        message: localizeKey(localize, 'com_ui_admin_console_role_updated'),
        status: 'success',
      });
      await loadRoles();
    } catch (err) {
      showToast({
        message:
          err instanceof Error
            ? err.message
            : localizeKey(localize, 'com_ui_admin_console_action_error'),
        status: 'error',
      });
    }
  };

  const handleCreateRole = async () => {
    if (!newRoleName.trim()) return;
    try {
      await createAdminRole({
        name: newRoleName.trim(),
        description: newRoleDescription.trim() || undefined,
      });
      setNewRoleName('');
      setNewRoleDescription('');
      showToast({
        message: localizeKey(localize, 'com_ui_admin_console_role_created'),
        status: 'success',
      });
      await loadRoles();
    } catch (err) {
      showToast({
        message:
          err instanceof Error
            ? err.message
            : localizeKey(localize, 'com_ui_admin_console_action_error'),
        status: 'error',
      });
    }
  };

  const handleDeleteRole = async (name: string) => {
    try {
      await deleteAdminRole(name);
      showToast({
        message: localizeKey(localize, 'com_ui_admin_console_deleted'),
        status: 'success',
      });
      await loadRoles();
    } catch (err) {
      showToast({
        message:
          err instanceof Error
            ? err.message
            : localizeKey(localize, 'com_ui_admin_console_action_error'),
        status: 'error',
      });
    }
  };

  const handleToggleOrgMembers = async (orgId: string) => {
    if (membersOrgId === orgId) {
      setMembersOrgId(null);
      return;
    }
    setMembersOrgId(orgId);
    setMembersError(null);
    setMembersLoading(true);
    try {
      const [members, accessMap] = await Promise.all([
        listOrganizationMembers(orgId),
        getOrganizationAccessMap(orgId).catch(() => null),
      ]);
      setOrgMembers((current) => ({ ...current, [orgId]: members }));
      if (accessMap) {
        setOrgAccessMaps((current) => ({ ...current, [orgId]: accessMap }));
      }
    } catch (err) {
      setMembersError(
        err instanceof Error
          ? err.message
          : localizeKey(localize, 'com_ui_admin_console_action_error'),
      );
    } finally {
      setMembersLoading(false);
    }
  };

  const handleAddOrgMember = async (orgId: string) => {
    const userId = memberUserId.trim();
    if (!userId) return;
    try {
      await addOrganizationMember(orgId, {
        userId,
        role: memberRole,
        status: memberStatus,
      });
      setMemberUserId('');
      showToast({
        message: localizeKey(localize, 'com_ui_admin_console_member_added'),
        status: 'success',
      });
      setOrgMembers((current) => ({ ...current, [orgId]: [] }));
      const members = await listOrganizationMembers(orgId);
      setOrgMembers((current) => ({ ...current, [orgId]: members }));
    } catch (err) {
      setMembersError(
        err instanceof Error
          ? err.message
          : localizeKey(localize, 'com_ui_admin_console_action_error'),
      );
    }
  };

  const handleUpdateOrgMember = async (
    orgId: string,
    userId: string,
    patch: { role?: string; status?: string },
  ) => {
    try {
      await updateOrganizationMember(orgId, userId, patch);
      const members = await listOrganizationMembers(orgId);
      setOrgMembers((current) => ({ ...current, [orgId]: members }));
    } catch (err) {
      setMembersError(
        err instanceof Error
          ? err.message
          : localizeKey(localize, 'com_ui_admin_console_action_error'),
      );
    }
  };

  const handleRemoveOrgMember = async (orgId: string, userId: string) => {
    try {
      await removeOrganizationMember(orgId, userId);
      const members = await listOrganizationMembers(orgId);
      setOrgMembers((current) => ({ ...current, [orgId]: members }));
    } catch (err) {
      setMembersError(
        err instanceof Error
          ? err.message
          : localizeKey(localize, 'com_ui_admin_console_action_error'),
      );
    }
  };

  const handleInviteOrgMember = async (orgId: string) => {
    const email = inviteEmail.trim();
    if (!email) return;
    try {
      await inviteOrganizationMember(orgId, { email, role: inviteRole });
      setInviteEmail('');
      showToast({
        message: localizeKey(localize, 'com_ui_admin_console_invite_sent'),
        status: 'success',
      });
      const members = await listOrganizationMembers(orgId);
      setOrgMembers((current) => ({ ...current, [orgId]: members }));
    } catch (err) {
      setMembersError(
        err instanceof Error
          ? err.message
          : localizeKey(localize, 'com_ui_admin_console_action_error'),
      );
    }
  };

  if (!isAdmin) {
    return <Navigate to="/c/new" replace />;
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
          OPS_TABS.includes(tab) ? undefined : (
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
          )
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
          {tab === 'telemetry' ? (
            <TelemetryPanel />
          ) : tab === 'skills' ? (
            <SkillsPanel />
          ) : tab === 'langfuse' ? (
            <AdminLangfusePanel />
          ) : tab === 'code-environments' ? (
            <CodeEnvironmentsPanel />
          ) : tab === 'sso' ? (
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
                  <h3 className="mt-4 text-xs font-medium uppercase tracking-wide text-text-secondary">
                    {localizeKey(localize, 'com_ui_admin_console_sso_role_mapping')}
                  </h3>
                  {ssoConfigError != null && (
                    <Alert variant="error" role="alert" className="mt-2">
                      {ssoConfigError}
                    </Alert>
                  )}
                  <div className="mt-2 grid gap-2 sm:grid-cols-[12rem_1fr]">
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="admin-console-sso-default-role">
                        {localizeKey(localize, 'com_ui_admin_console_sso_default_role')}
                      </Label>
                      <Input
                        id="admin-console-sso-default-role"
                        value={ssoDefaultRole}
                        onChange={(event) => setSsoDefaultRole(event.target.value)}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="admin-console-sso-mappings">
                        {localizeKey(localize, 'com_ui_admin_console_sso_mappings')}
                      </Label>
                      <textarea
                        id="admin-console-sso-mappings"
                        rows={3}
                        value={ssoMappingsText}
                        onChange={(event) => setSsoMappingsText(event.target.value)}
                        placeholder={localizeKey(
                          localize,
                          'com_ui_admin_console_sso_mappings_placeholder',
                        )}
                        className="w-full rounded-lg border border-border-light bg-surface-primary p-2 font-mono text-xs text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                      />
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={ssoSaving}
                      onClick={() => void handleSaveSsoMapping()}
                    >
                      {localizeKey(localize, 'com_ui_admin_console_sso_save_mapping')}
                    </Button>
                    {ssoConfig?.externalIdpBoundary && (
                      <span className="text-xs text-text-secondary">
                        {ssoConfig.externalIdpBoundary}
                      </span>
                    )}
                  </div>
                </>
              )}
              <Alert variant="info" className="mt-3">
                {localize('com_ui_admin_console_sso_readonly')}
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
                  <p className="text-xs text-text-secondary">
                    {localizeKey(localize, 'com_ui_admin_console_grants_role_only')}
                  </p>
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
                  <AdminToolbar ariaLabel={localize('com_ui_admin_console_tab_roles')}>
                    <div className="flex w-full flex-wrap items-end gap-2">
                      <div className="min-w-40 flex-1">
                        <Label htmlFor="admin-console-role-name">
                          {localizeKey(localize, 'com_ui_admin_console_role_name')}
                        </Label>
                        <Input
                          id="admin-console-role-name"
                          value={newRoleName}
                          onChange={(event) => setNewRoleName(event.target.value)}
                        />
                      </div>
                      <div className="min-w-48 flex-1">
                        <Label htmlFor="admin-console-role-description">
                          {localizeKey(localize, 'com_ui_admin_console_role_description')}
                        </Label>
                        <Input
                          id="admin-console-role-description"
                          value={newRoleDescription}
                          onChange={(event) => setNewRoleDescription(event.target.value)}
                        />
                      </div>
                      <Button
                        type="button"
                        variant="submit"
                        onClick={() => void handleCreateRole()}
                        disabled={!newRoleName.trim()}
                      >
                        {localizeKey(localize, 'com_ui_admin_console_create_role')}
                      </Button>
                    </div>
                  </AdminToolbar>
                  <p className="text-xs text-text-secondary">
                    {localizeKey(localize, 'com_ui_admin_console_grants_role_only')}
                  </p>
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
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                aria-expanded={selectedRole === role.name}
                                onClick={() => void handleShowRoleMembers(role.name)}
                              >
                                {localize('com_ui_admin_console_role_members')}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                aria-expanded={grantsRole === role.name}
                                onClick={() => void handleToggleGrants(role.name)}
                              >
                                {localizeKey(localize, 'com_ui_admin_console_role_capabilities')}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => startEditRole(role.name, role.description)}
                              >
                                {localizeKey(localize, 'com_ui_admin_console_edit_role')}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => void handleDeleteRole(role.name)}
                              >
                                {localizeKey(localize, 'com_ui_admin_console_delete')}
                              </Button>
                            </div>
                          </div>
                          {editingRole === role.name && (
                            <div className="mt-2 flex flex-wrap items-end gap-2 rounded-lg bg-surface-secondary p-2">
                              <div className="min-w-36 flex-1">
                                <Label htmlFor={`admin-console-edit-role-name-${role.name}`}>
                                  {localizeKey(localize, 'com_ui_admin_console_role_name')}
                                </Label>
                                <Input
                                  id={`admin-console-edit-role-name-${role.name}`}
                                  value={roleEditName}
                                  onChange={(event) => setRoleEditName(event.target.value)}
                                />
                              </div>
                              <div className="min-w-44 flex-1">
                                <Label htmlFor={`admin-console-edit-role-desc-${role.name}`}>
                                  {localizeKey(localize, 'com_ui_admin_console_role_description')}
                                </Label>
                                <Input
                                  id={`admin-console-edit-role-desc-${role.name}`}
                                  value={roleEditDescription}
                                  onChange={(event) => setRoleEditDescription(event.target.value)}
                                />
                              </div>
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => void handleSaveRole(role.name)}
                              >
                                {localizeKey(localize, 'com_ui_admin_console_save')}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => setEditingRole(null)}
                              >
                                {localizeKey(localize, 'com_ui_admin_console_cancel')}
                              </Button>
                            </div>
                          )}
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
                                  {roleMembers[role.name].map((member) => {
                                    const memberId =
                                      (member as AdminMember & { userId?: string }).userId ??
                                      member.id ??
                                      member._id ??
                                      '';
                                    return (
                                      <li
                                        key={memberId || memberLabel(member)}
                                        className="inline-flex items-center gap-1 rounded-full border border-border-light px-2 py-0.5 text-text-primary"
                                      >
                                        {memberLabel(member)}
                                        {memberId && (
                                          <button
                                            type="button"
                                            className="text-text-secondary hover:text-text-primary"
                                            aria-label={`${localizeKey(localize, 'com_ui_admin_console_remove_member')} ${memberLabel(member)}`}
                                            onClick={() =>
                                              void handleRemoveRoleMember(role.name, memberId)
                                            }
                                          >
                                            ×
                                          </button>
                                        )}
                                      </li>
                                    );
                                  })}
                                </ul>
                              )}
                              <div className="mt-2 flex flex-wrap items-end gap-2">
                                <div className="min-w-40 flex-1">
                                  <Label htmlFor={`admin-console-role-member-${role.name}`}>
                                    {localizeKey(localize, 'com_ui_admin_console_member_user_id')}
                                  </Label>
                                  <Input
                                    id={`admin-console-role-member-${role.name}`}
                                    value={roleMemberInput}
                                    onChange={(event) => setRoleMemberInput(event.target.value)}
                                  />
                                </div>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => void handleAddRoleMember(role.name)}
                                  disabled={!roleMemberInput.trim()}
                                >
                                  {localizeKey(localize, 'com_ui_admin_console_add_member')}
                                </Button>
                              </div>
                            </div>
                          )}
                          {grantsRole === role.name && (
                            <div className="mt-2 rounded-lg bg-surface-secondary p-2 text-xs">
                              {grantsError != null && (
                                <Alert variant="error" role="alert" className="mb-2">
                                  {grantsError}
                                </Alert>
                              )}
                              {grantsLoading ? (
                                <Spinner className="size-4" />
                              ) : (roleGrants[role.name]?.length ?? 0) === 0 ? (
                                <p className="text-text-secondary">
                                  {localizeKey(localize, 'com_ui_admin_console_grants_empty')}
                                </p>
                              ) : (
                                <ul className="flex flex-wrap gap-1.5">
                                  {(roleGrants[role.name] ?? []).map((grant) => (
                                    <li
                                      key={grant.capability}
                                      className="inline-flex items-center gap-1 rounded-full border border-border-light px-2 py-0.5 font-mono text-text-primary"
                                    >
                                      {grant.capability}
                                      <button
                                        type="button"
                                        className="text-text-secondary hover:text-text-primary"
                                        aria-label={`${localizeKey(localize, 'com_ui_admin_console_revoke_grant')} ${grant.capability}`}
                                        onClick={() =>
                                          void handleRevokeGrant(role.name, grant.capability)
                                        }
                                      >
                                        ×
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                              )}
                              <div className="mt-2 flex flex-wrap items-end gap-2">
                                <div className="min-w-44 flex-1">
                                  <Label htmlFor={`admin-console-role-grant-${role.name}`}>
                                    {localizeKey(localize, 'com_ui_admin_console_grant_capability')}
                                  </Label>
                                  <select
                                    id={`admin-console-role-grant-${role.name}`}
                                    value={capabilityToAssign}
                                    onChange={(event) => setCapabilityToAssign(event.target.value)}
                                    className="mt-1 h-9 w-full rounded-lg border border-border-light bg-surface-primary px-2 font-mono text-xs text-text-primary"
                                  >
                                    {CAPABILITY_OPTIONS.map((capability) => (
                                      <option key={capability} value={capability}>
                                        {capability}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => void handleAssignGrant(role.name)}
                                >
                                  {localizeKey(localize, 'com_ui_admin_console_assign_grant')}
                                </Button>
                              </div>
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
                        <li key={org.id} className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-sm font-medium text-text-primary">{org.name}</p>
                              <p className="text-xs text-text-secondary">
                                {org.slug ?? org.id} · {org.status ?? 'active'}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                aria-expanded={membersOrgId === org.id}
                                onClick={() => void handleToggleOrgMembers(org.id)}
                              >
                                {localizeKey(localize, 'com_ui_admin_console_org_members')}
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => void handleDeleteOrganization(org.id)}
                                aria-label={`${localize('com_ui_admin_console_delete')} ${org.name}`}
                              >
                                {localize('com_ui_admin_console_delete')}
                              </Button>
                            </div>
                          </div>
                          {membersOrgId === org.id && (
                            <div className="mt-2 rounded-lg bg-surface-secondary p-2 text-xs">
                              {membersError != null && (
                                <Alert variant="error" role="alert" className="mb-2">
                                  {membersError}
                                </Alert>
                              )}
                              {membersLoading ? (
                                <Spinner className="size-4" />
                              ) : (orgMembers[org.id]?.length ?? 0) === 0 ? (
                                <p className="text-text-secondary">
                                  {localizeKey(localize, 'com_ui_admin_console_org_members_empty')}
                                </p>
                              ) : (
                                <ul className="flex flex-col gap-1.5">
                                  {(orgMembers[org.id] ?? []).map((member) => (
                                    <li
                                      key={member.userId}
                                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-light px-2 py-1.5"
                                    >
                                      <span className="font-mono text-text-primary">
                                        {member.userId}
                                      </span>
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <select
                                          aria-label={`${localizeKey(localize, 'com_ui_admin_console_member_role')} ${member.userId}`}
                                          value={member.role}
                                          disabled={member.role === 'owner'}
                                          onChange={(event) =>
                                            void handleUpdateOrgMember(org.id, member.userId, {
                                              role: event.target.value,
                                            })
                                          }
                                          className="h-8 rounded-md border border-border-light bg-surface-primary px-1.5 text-xs text-text-primary"
                                        >
                                          {member.role === 'owner' && (
                                            <option value="owner">{member.role}</option>
                                          )}
                                          {ORG_ROLES.map((role) => (
                                            <option key={role} value={role}>
                                              {role}
                                            </option>
                                          ))}
                                        </select>
                                        <select
                                          aria-label={`${localizeKey(localize, 'com_ui_admin_console_member_status')} ${member.userId}`}
                                          value={member.status}
                                          onChange={(event) =>
                                            void handleUpdateOrgMember(org.id, member.userId, {
                                              status: event.target.value,
                                            })
                                          }
                                          className="h-8 rounded-md border border-border-light bg-surface-primary px-1.5 text-xs text-text-primary"
                                        >
                                          {ORG_STATUSES.map((status) => (
                                            <option key={status} value={status}>
                                              {status}
                                            </option>
                                          ))}
                                        </select>
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="outline"
                                          onClick={() =>
                                            void handleRemoveOrgMember(org.id, member.userId)
                                          }
                                        >
                                          {localizeKey(
                                            localize,
                                            'com_ui_admin_console_remove_member',
                                          )}
                                        </Button>
                                      </div>
                                    </li>
                                  ))}
                                </ul>
                              )}
                              <div className="mt-2 flex flex-wrap items-end gap-2">
                                <div className="min-w-36 flex-1">
                                  <Label htmlFor={`admin-console-org-member-${org.id}`}>
                                    {localizeKey(localize, 'com_ui_admin_console_member_user_id')}
                                  </Label>
                                  <Input
                                    id={`admin-console-org-member-${org.id}`}
                                    value={memberUserId}
                                    onChange={(event) => setMemberUserId(event.target.value)}
                                  />
                                </div>
                                <select
                                  aria-label={localizeKey(
                                    localize,
                                    'com_ui_admin_console_member_role',
                                  )}
                                  value={memberRole}
                                  onChange={(event) => setMemberRole(event.target.value)}
                                  className="h-9 rounded-lg border border-border-light bg-surface-primary px-2 text-xs text-text-primary"
                                >
                                  {ORG_ROLES.map((role) => (
                                    <option key={role} value={role}>
                                      {role}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  aria-label={localizeKey(
                                    localize,
                                    'com_ui_admin_console_member_status',
                                  )}
                                  value={memberStatus}
                                  onChange={(event) => setMemberStatus(event.target.value)}
                                  className="h-9 rounded-lg border border-border-light bg-surface-primary px-2 text-xs text-text-primary"
                                >
                                  {ORG_STATUSES.map((status) => (
                                    <option key={status} value={status}>
                                      {status}
                                    </option>
                                  ))}
                                </select>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => void handleAddOrgMember(org.id)}
                                  disabled={!memberUserId.trim()}
                                >
                                  {localizeKey(localize, 'com_ui_admin_console_add_member')}
                                </Button>
                              </div>
                              <div className="mt-2 flex flex-wrap items-end gap-2 border-t border-border-light pt-2">
                                <div className="min-w-40 flex-1">
                                  <Label htmlFor={`admin-console-org-invite-${org.id}`}>
                                    {localizeKey(localize, 'com_ui_admin_console_invite_email')}
                                  </Label>
                                  <Input
                                    id={`admin-console-org-invite-${org.id}`}
                                    type="email"
                                    value={inviteEmail}
                                    onChange={(event) => setInviteEmail(event.target.value)}
                                  />
                                </div>
                                <select
                                  aria-label={localizeKey(
                                    localize,
                                    'com_ui_admin_console_invite_role',
                                  )}
                                  value={inviteRole}
                                  onChange={(event) => setInviteRole(event.target.value)}
                                  className="h-9 rounded-lg border border-border-light bg-surface-primary px-2 text-xs text-text-primary"
                                >
                                  {ORG_ROLES.map((role) => (
                                    <option key={role} value={role}>
                                      {role}
                                    </option>
                                  ))}
                                </select>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => void handleInviteOrgMember(org.id)}
                                  disabled={!inviteEmail.trim()}
                                >
                                  {localizeKey(localize, 'com_ui_admin_console_invite_send')}
                                </Button>
                              </div>
                              {orgAccessMaps[org.id] != null && (
                                <div
                                  data-testid={`admin-console-org-access-map-${org.id}`}
                                  className="mt-2 flex flex-col gap-1 border-t border-border-light pt-2"
                                >
                                  <span className="font-medium text-text-primary">
                                    {localizeKey(localize, 'com_ui_admin_console_access_map')}
                                  </span>
                                  <ul className="flex flex-wrap gap-1.5">
                                    {Object.entries(orgAccessMaps[org.id].roles).map(
                                      ([roleName, mapping]) => (
                                        <li
                                          key={roleName}
                                          className="rounded-md border border-border-light px-2 py-1 text-text-secondary"
                                        >
                                          {roleName} → {mapping.workspaceRole} ·{' '}
                                          {localizeKey(localize, 'com_ui_admin_console_seats')}:{' '}
                                          {mapping.seats} ·{' '}
                                          {mapping.canManageBilling
                                            ? localizeKey(
                                                localize,
                                                'com_ui_admin_console_billing_yes',
                                              )
                                            : localizeKey(
                                                localize,
                                                'com_ui_admin_console_billing_no',
                                              )}
                                        </li>
                                      ),
                                    )}
                                  </ul>
                                </div>
                              )}
                              <p className="mt-2 text-text-secondary">
                                {localizeKey(localize, 'com_ui_admin_console_org_billing_note')}
                              </p>
                            </div>
                          )}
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
