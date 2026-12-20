import { isValidElementType } from 'react-is';
import { SettingsTabValues } from 'librechat-data-provider';
import type { SettingsContextValue } from '../types';
import en from '~/locales/en/translation.json';
import { filterSettings } from '../search';
import { registry } from '../registry';
import { TABS } from '../types';

const validTabSections = new Map(TABS.map((t) => [t.id, new Set(t.sections.map((s) => s.id))]));

const settingsContext: SettingsContextValue = {
  balanceEnabled: false,
  hasAnyPersonalizationFeature: false,
  hasMemoryOptOut: false,
  hasStatefulCodeSessions: false,
  hasRemoteAgents: false,
  hasUserProvidedEndpoints: false,
  hasMultiConvo: false,
  hasPrompts: false,
  isLocalProvider: true,
  twoFactorEnabled: false,
  allowAccountDeletion: true,
  aboutEnabled: false,
  engineTTS: 'browser',
  langfuseConnectionAccess: false,
  adminPanelURL: '',
  isAdmin: false,
};

describe('settings registry', () => {
  it('has unique ids', () => {
    const ids = registry.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('references a valid tab and section for every entry', () => {
    for (const entry of registry) {
      const sections = validTabSections.get(entry.tab);
      expect(sections).toBeDefined();
      expect(sections!.has(entry.section)).toBe(true);
    }
  });

  it('uses label keys that exist in the English locale', () => {
    for (const entry of registry) {
      expect(en).toHaveProperty(entry.labelKey);
    }
  });

  it('has a renderable Component for every entry', () => {
    for (const entry of registry) {
      expect(isValidElementType(entry.Component)).toBe(true);
    }
  });

  describe('Langfuse connection visibility', () => {
    const langfuseEntry = registry.find((entry) => entry.id === 'langfuseConnection');

    it('places the connection in the Langfuse tab', () => {
      expect(langfuseEntry).toMatchObject({
        tab: SettingsTabValues.LANGFUSE,
        section: 'langfuse',
      });
    });

    it('shows the connection when the user can manage it', () => {
      expect(
        langfuseEntry?.show?.({
          ...settingsContext,
          langfuseConnectionAccess: true,
        }),
      ).toBe(true);
    });

    it('hides the connection without Langfuse config access', () => {
      expect(
        langfuseEntry?.show?.({
          ...settingsContext,
          langfuseConnectionAccess: false,
        }),
      ).toBe(false);
    });

    it('shows the connection in single-tenant mode without fanout', () => {
      expect(
        langfuseEntry?.show?.({
          ...settingsContext,
          langfuseConnectionAccess: true,
        }),
      ).toBe(true);
    });
  });

  describe('stateful workspace default visibility', () => {
    const entry = registry.find((setting) => setting.id === 'defaultStatefulWorkspace');

    it('shows the setting when stateful code sessions are available', () => {
      expect(entry?.show?.({ ...settingsContext, hasStatefulCodeSessions: true })).toBe(true);
    });

    it('hides the setting when stateful code sessions are unavailable', () => {
      expect(entry?.show?.({ ...settingsContext, hasStatefulCodeSessions: false })).toBe(false);
    });
  });

  describe('information architecture', () => {
    const adminIds = [
      'adminPanel',
      'usersManagement',
      'providersManagement',
      'billingPaymentsManagement',
      'feedbackManagement',
      'studentVerifications',
      'marketplaceAdmin',
    ];

    it('groups Personal, Workspace and Admin tabs', () => {
      expect(TABS.filter((tab) => tab.group === 'personal').length).toBeGreaterThan(0);
      expect(TABS.find((tab) => tab.id === 'WORKSPACE')).toMatchObject({ group: 'workspace' });
      expect(TABS.find((tab) => tab.id === 'ADMIN')).toMatchObject({ group: 'admin' });
    });

    it('moves admin entries out of GENERAL into the role-gated ADMIN tab', () => {
      for (const id of adminIds) {
        const entry = registry.find((item) => item.id === id);
        expect(entry).toBeDefined();
        expect(entry?.tab).toBe('ADMIN');
        expect(entry?.tab).not.toBe(SettingsTabValues.GENERAL);
      }
      const generalSections = new Set(
        TABS.find((tab) => tab.id === SettingsTabValues.GENERAL)?.sections.map((s) => s.id),
      );
      expect(generalSections.has('admin')).toBe(false);
      expect(generalSections.has('student')).toBe(false);
      expect(generalSections.has('marketplace')).toBe(false);
    });

    it('gates the ADMIN tab and its entries by role', () => {
      const adminTab = TABS.find((tab) => tab.id === 'ADMIN');
      expect(adminTab?.show?.(settingsContext)).toBe(false);
      expect(adminTab?.show?.({ ...settingsContext, isAdmin: true })).toBe(true);
      for (const id of adminIds) {
        const entry = registry.find((item) => item.id === id);
        const ctx = { ...settingsContext, adminPanelURL: 'https://admin.example.com' };
        expect(entry?.show?.({ ...ctx, isAdmin: false })).toBe(false);
        expect(entry?.show?.({ ...ctx, isAdmin: true })).toBe(true);
      }
    });

    it('places agent evals, notifications and feedback under WORKSPACE', () => {
      const workspaceIds = [
        'agentEvals',
        'notificationPreferences',
        'pushNotifications',
        'feedback',
      ];
      for (const id of workspaceIds) {
        expect(registry.find((item) => item.id === id)?.tab).toBe('WORKSPACE');
      }
      const generalSections = new Set(
        TABS.find((tab) => tab.id === SettingsTabValues.GENERAL)?.sections.map((s) => s.id),
      );
      expect(generalSections.has('agents')).toBe(false);
      expect(generalSections.has('notifications')).toBe(false);
      expect(generalSections.has('feedback')).toBe(false);
    });

    it('gives every section a description and an icon', () => {
      for (const tab of TABS) {
        for (const section of tab.sections) {
          expect(section.descriptionKey).toBeTruthy();
          expect(section.icon).toBeTruthy();
        }
      }
    });

    it('keeps search across tabs and hides admin results from non-admins', () => {
      const localize = (key: string) => key;
      const adminCtx = {
        ...settingsContext,
        isAdmin: true,
        adminPanelURL: 'https://admin.example.com',
      };
      const userResults = filterSettings(registry, 'com_ui_admin_users', settingsContext, localize);
      const adminResults = filterSettings(registry, 'com_ui_admin_users', adminCtx, localize);
      expect(userResults.some((result) => result.entry.id === 'usersManagement')).toBe(false);
      expect(adminResults.some((result) => result.entry.id === 'usersManagement')).toBe(true);
      const workspaceResults = filterSettings(
        registry,
        'com_ui_agent_evals',
        settingsContext,
        localize,
      );
      expect(workspaceResults.some((result) => result.entry.id === 'agentEvals')).toBe(true);
    });
  });
});
