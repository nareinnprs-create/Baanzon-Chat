import { useContext, useMemo } from 'react';
import { useSetAtom } from 'jotai';
import { useNavigate } from 'react-router-dom';
import { ThemeContext } from '@librechat/client';
import { CHAT_FIRST_TOOLS } from 'librechat-data-provider';
import type { CommandPaletteItem } from './types';
import { settingsDialogOpenAtom } from '~/components/Nav/Settings/state';
import useIsAdmin from '~/components/Admin/useIsAdmin';
import useNewChat from '~/hooks/Chat/useNewChat';

/** Default action set - real navigation/theme/chat wiring for the palette host. */
export default function useCommandPaletteActions(): CommandPaletteItem[] {
  const navigate = useNavigate();
  const { startNewChat } = useNewChat();
  const { resolvedMode, setTheme } = useContext(ThemeContext);
  const setSettingsOpen = useSetAtom(settingsDialogOpenAtom);
  const isAdmin = useIsAdmin();

  return useMemo<CommandPaletteItem[]>(() => {
    const base: CommandPaletteItem[] = [
      {
        id: 'new-chat',
        group: 'actions',
        labelKey: 'com_ui_command_palette_action_new_chat',
        keywords: ['new', 'chat', 'conversation', 'create'],
        run: () => {
          startNewChat();
          navigate('/c/new');
        },
      },
      {
        id: 'search-chats',
        group: 'actions',
        labelKey: 'com_ui_command_palette_action_search_chats',
        keywords: ['search', 'find', 'chats', 'conversations'],
        run: () => navigate('/search'),
      },
      {
        id: 'open-settings',
        group: 'actions',
        labelKey: 'com_ui_command_palette_action_open_settings',
        keywords: ['settings', 'preferences', 'config', 'account'],
        run: () => setSettingsOpen(true),
      },
      {
        id: 'toggle-theme',
        group: 'actions',
        labelKey: 'com_ui_command_palette_action_toggle_theme',
        keywords: ['theme', 'dark', 'light', 'appearance', 'toggle'],
        run: () => setTheme(resolvedMode === 'dark' ? 'light' : 'dark'),
      },
      {
        id: 'nav-agents',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_agents',
        keywords: ['agents', 'marketplace', 'go', 'navigate'],
        run: () => navigate('/agents'),
      },
      {
        id: 'nav-skills',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_skills',
        keywords: ['skills', 'go', 'navigate'],
        run: () => navigate('/skills'),
      },
      {
        id: 'nav-knowledge',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_knowledge',
        keywords: ['knowledge', 'files', 'go', 'navigate'],
        run: () => navigate('/knowledge'),
      },
      {
        id: 'nav-projects',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_projects',
        keywords: ['projects', 'go', 'navigate'],
        run: () => navigate('/projects'),
      },
      {
        id: 'nav-insights',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_insights',
        keywords: ['insights', 'analytics', 'usage', 'go', 'navigate'],
        run: () => navigate('/insights'),
      },
      {
        id: 'nav-data-lab',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_data_lab',
        keywords: ['data', 'lab', 'analytics', 'go', 'navigate'],
        run: () => navigate('/data-lab'),
      },
      {
        id: 'nav-deep-research',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_deep_research',
        keywords: ['deep', 'research', 'go', 'navigate'],
        run: () => navigate('/deep-research'),
      },
      {
        id: 'nav-canvas',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_canvas',
        keywords: ['canvas', 'document', 'editor', 'go', 'navigate'],
        run: () => navigate('/canvas'),
      },
      {
        id: 'nav-voice',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_voice',
        keywords: ['voice', 'audio', 'microphone', 'speech', 'go', 'navigate'],
        run: () => navigate('/voice'),
      },
      {
        id: 'nav-workflow',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_workflow',
        keywords: ['workflow', 'builder', 'automation', 'pipeline', 'go', 'navigate'],
        run: () => navigate('/workflow'),
      },
      {
        id: 'nav-tools-hub',
        group: 'navigation',
        labelKey: 'com_ui_tools',
        keywords: ['tools', 'hub', 'workspace', 'all tools', 'go', 'navigate'],
        run: () => navigate('/tools'),
      },
      {
        id: 'nav-library',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_library',
        keywords: ['library', 'bookmarks', 'prompts', 'schedules', 'go', 'navigate'],
        run: () => navigate('/library'),
      },
      {
        id: 'nav-files',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_files',
        keywords: ['files', 'uploads', 'documents', 'go', 'navigate'],
        run: () => navigate('/files'),
      },
      {
        id: 'nav-artifacts',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_artifacts',
        keywords: ['artifacts', 'go', 'navigate'],
        run: () => navigate('/artifacts'),
      },
      {
        id: 'nav-chat-first-audit',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_chat_first_audit',
        keywords: ['chat-first', 'audit', 'activity', 'history', 'go', 'navigate'],
        run: () => navigate('/chat-first/audit'),
      },
      {
        id: 'nav-admin-enterprise',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_admin_enterprise',
        keywords: ['admin', 'enterprise', 'scim', 'audit', 'retention', 'go', 'navigate'],
        run: () => navigate('/admin/enterprise'),
      },
      {
        id: 'nav-admin-console',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_admin_console',
        keywords: ['admin', 'console', 'groups', 'roles', 'workspaces', 'organizations', 'sso'],
        run: () => navigate('/admin/console'),
      },
      {
        id: 'nav-admin-flags',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_admin_flags',
        keywords: ['admin', 'feature flags', 'flags', 'go', 'navigate'],
        run: () => navigate('/admin/flags'),
      },
      {
        id: 'nav-offline',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_offline',
        keywords: ['offline', 'low-data', 'cache', 'sync', 'go', 'navigate'],
        run: () => navigate('/offline'),
      },
      {
        id: 'nav-pricing',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_pricing',
        keywords: ['pricing', 'plans', 'billing', 'go', 'navigate'],
        run: () => navigate('/pricing'),
      },
      {
        id: 'nav-help',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_help',
        keywords: ['help', 'support', 'faq', 'go', 'navigate'],
        run: () => navigate('/help'),
      },
      {
        id: 'nav-docs',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_docs',
        keywords: ['docs', 'api', 'documentation', 'go', 'navigate'],
        run: () => navigate('/docs'),
      },
      {
        id: 'nav-status',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_status',
        keywords: ['status', 'uptime', 'service', 'go', 'navigate'],
        run: () => navigate('/status'),
      },
      {
        id: 'nav-changelog',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_changelog',
        keywords: ['changelog', 'whats new', 'release', 'go', 'navigate'],
        run: () => navigate('/changelog'),
      },
      {
        id: 'nav-notifications',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_notifications',
        keywords: ['notifications', 'inbox', 'alerts', 'go', 'navigate'],
        run: () => navigate('/notifications'),
      },
      {
        id: 'nav-developer',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_developer',
        keywords: ['developer', 'api keys', 'webhooks', 'usage', 'playground', 'go', 'navigate'],
        run: () => navigate('/developer'),
      },
      {
        id: 'nav-onboarding',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_onboarding',
        keywords: [
          'onboarding',
          'getting started',
          'checklist',
          'import',
          'tour',
          'go',
          'navigate',
        ],
        run: () => navigate('/onboarding'),
      },
      {
        id: 'nav-trust-center',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_trust_center',
        keywords: ['trust', 'security', 'legal', 'dpa', 'subprocessors', 'go', 'navigate'],
        run: () => navigate('/trust-center'),
      },
      {
        id: 'nav-sla',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_sla',
        keywords: ['sla', 'service level', 'availability', 'go', 'navigate'],
        run: () => navigate('/sla'),
      },
      {
        id: 'nav-support',
        group: 'navigation',
        labelKey: 'com_ui_command_palette_nav_support',
        keywords: ['support', 'contact', 'help', 'go', 'navigate'],
        run: () => navigate('/support'),
      },
    ];
    const toolItems: CommandPaletteItem[] = CHAT_FIRST_TOOLS.map((tool) => ({
      id: `tool-${tool.id}`,
      group: 'navigation',
      labelKey: tool.titleKey as CommandPaletteItem['labelKey'],
      keywords: [tool.fallbackTitle.toLowerCase(), tool.slash, ...tool.keywords, 'tool'],
      run: () => navigate(tool.route),
    }));
    const visibleBase = isAdmin ? base : base.filter((item) => !item.id.startsWith('nav-admin-'));
    return [...visibleBase, ...toolItems];
  }, [isAdmin, navigate, resolvedMode, setSettingsOpen, setTheme, startNewChat]);
}
