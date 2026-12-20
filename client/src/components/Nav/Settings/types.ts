import { createElement } from 'react';
import { SettingsTabValues } from 'librechat-data-provider';
import { GearIcon, DataIcon, UserIcon, SpeechIcon } from '@librechat/client';
import {
  Accessibility,
  AlertTriangle,
  Bell,
  Bot,
  Brain,
  Command,
  CreditCard,
  Database,
  GraduationCap,
  Info,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  MessageSquare,
  MessageSquarePlus,
  MessageSquareWarning,
  MessagesSquare,
  Mic,
  Palette,
  Plug,
  Send,
  Server,
  Shield,
  ShieldCheck,
  Store,
  Terminal,
  UserRound,
  Volume2,
} from 'lucide-react';
import type { ComponentType, ReactNode } from 'react';
import type { TranslationKeys } from '~/hooks';

export const WORKSPACE_TAB = 'WORKSPACE' as const;
export const ADMIN_TAB = 'ADMIN' as const;

export type SettingsTab =
  | SettingsTabValues.GENERAL
  | SettingsTabValues.CHAT
  | SettingsTabValues.SPEECH
  | SettingsTabValues.LANGFUSE
  | SettingsTabValues.DATA
  | SettingsTabValues.ACCOUNT
  | SettingsTabValues.ABOUT
  | typeof WORKSPACE_TAB
  | typeof ADMIN_TAB;

export type SettingsGroupId = 'personal' | 'workspace' | 'admin';

export type SectionId =
  | 'appearance'
  | 'layout'
  | 'accessibility'
  | 'notifications'
  | 'agents'
  | 'feedback'
  | 'providers'
  | 'admin'
  | 'student'
  | 'marketplace'
  | 'sending'
  | 'commands'
  | 'messages'
  | 'conversations'
  | 'prompts'
  | 'stt'
  | 'tts'
  | 'memory'
  | 'codeExecution'
  | 'data'
  | 'apiKeys'
  | 'langfuse'
  | 'danger'
  | 'profile'
  | 'security'
  | 'billing'
  | 'about';

export interface SettingsContextValue {
  balanceEnabled: boolean;
  hasAnyPersonalizationFeature: boolean;
  hasMemoryOptOut: boolean;
  hasStatefulCodeSessions: boolean;
  hasRemoteAgents: boolean;
  hasUserProvidedEndpoints: boolean;
  hasMultiConvo: boolean;
  hasPrompts: boolean;
  isLocalProvider: boolean;
  twoFactorEnabled: boolean;
  allowAccountDeletion: boolean;
  aboutEnabled: boolean;
  engineTTS: string;
  langfuseConnectionAccess: boolean;
  adminPanelURL: string;
  /** ADMIN role; gates admin-only management sections. */
  isAdmin: boolean;
}

export interface SettingEntry {
  id: string;
  tab: SettingsTab;
  section: SectionId;
  labelKey: TranslationKeys;
  keywords?: string[];
  Component: ComponentType;
  show?: (ctx: SettingsContextValue) => boolean;
}

export interface SectionMeta {
  id: SectionId;
  labelKey: TranslationKeys;
  /** Pending catalog key; localized through localizeKey. */
  descriptionKey?: string;
  icon?: ReactNode;
  danger?: boolean;
}

export interface TabMeta {
  id: SettingsTab;
  labelKey: TranslationKeys;
  icon: ReactNode;
  group?: SettingsGroupId;
  sections: SectionMeta[];
  show?: (ctx: SettingsContextValue) => boolean;
}

export interface SettingsGroupMeta {
  id: SettingsGroupId;
  labelKey: TranslationKeys;
}

export const GROUPS: SettingsGroupMeta[] = [
  { id: 'personal', labelKey: 'com_ui_memories_personal' },
  { id: 'workspace', labelKey: 'com_ui_tenant_workspace' },
  { id: 'admin', labelKey: 'com_ui_admin' },
];

function createLangfuseIcon(className: string): ReactNode {
  return createElement('span', {
    className: `${className} inline-block shrink-0 bg-current`,
    'aria-hidden': true,
    style: {
      WebkitMask: 'url(/assets/langfuse-icon-monochrome.svg) center / contain no-repeat',
      mask: 'url(/assets/langfuse-icon-monochrome.svg) center / contain no-repeat',
    },
  });
}

function icon(Component: typeof Palette, className = 'h-4 w-4'): ReactNode {
  return createElement(Component, { className, 'aria-hidden': true });
}

export const TABS: TabMeta[] = [
  {
    id: SettingsTabValues.GENERAL,
    labelKey: 'com_nav_setting_general',
    icon: createElement(GearIcon),
    group: 'personal',
    sections: [
      {
        id: 'appearance',
        labelKey: 'com_ui_settings_section_appearance',
        descriptionKey: 'com_ui_settings_section_appearance_desc',
        icon: icon(Palette, 'h-3.5 w-3.5'),
      },
      {
        id: 'layout',
        labelKey: 'com_ui_settings_section_layout',
        descriptionKey: 'com_ui_settings_section_layout_desc',
        icon: icon(LayoutDashboard, 'h-3.5 w-3.5'),
      },
      {
        id: 'accessibility',
        labelKey: 'com_ui_settings_section_accessibility',
        descriptionKey: 'com_ui_settings_section_accessibility_desc',
        icon: icon(Accessibility, 'h-3.5 w-3.5'),
      },
      {
        id: 'providers',
        labelKey: 'com_ui_settings_section_providers',
        descriptionKey: 'com_ui_settings_section_providers_desc',
        icon: icon(Plug, 'h-3.5 w-3.5'),
      },
    ],
  },
  {
    id: SettingsTabValues.CHAT,
    labelKey: 'com_nav_setting_chat',
    icon: createElement(MessageSquare, { className: 'icon-sm', 'aria-hidden': true }),
    group: 'personal',
    sections: [
      {
        id: 'sending',
        labelKey: 'com_ui_settings_section_sending',
        descriptionKey: 'com_ui_settings_section_sending_desc',
        icon: icon(Send, 'h-3.5 w-3.5'),
      },
      {
        id: 'commands',
        labelKey: 'com_ui_settings_section_commands',
        descriptionKey: 'com_ui_settings_section_commands_desc',
        icon: icon(Command, 'h-3.5 w-3.5'),
      },
      {
        id: 'messages',
        labelKey: 'com_ui_settings_section_messages',
        descriptionKey: 'com_ui_settings_section_messages_desc',
        icon: icon(MessageSquare, 'h-3.5 w-3.5'),
      },
      {
        id: 'conversations',
        labelKey: 'com_ui_settings_section_conversations',
        descriptionKey: 'com_ui_settings_section_conversations_desc',
        icon: icon(MessagesSquare, 'h-3.5 w-3.5'),
      },
      {
        id: 'prompts',
        labelKey: 'com_ui_settings_section_prompts',
        descriptionKey: 'com_ui_settings_section_prompts_desc',
        icon: icon(ListChecks, 'h-3.5 w-3.5'),
      },
    ],
  },
  {
    id: SettingsTabValues.SPEECH,
    labelKey: 'com_nav_setting_speech',
    icon: createElement(SpeechIcon, { className: 'icon-sm' }),
    group: 'personal',
    sections: [
      {
        id: 'stt',
        labelKey: 'com_ui_settings_section_stt',
        descriptionKey: 'com_ui_settings_section_stt_desc',
        icon: icon(Mic, 'h-3.5 w-3.5'),
      },
      {
        id: 'tts',
        labelKey: 'com_ui_settings_section_tts',
        descriptionKey: 'com_ui_settings_section_tts_desc',
        icon: icon(Volume2, 'h-3.5 w-3.5'),
      },
    ],
  },
  {
    id: SettingsTabValues.LANGFUSE,
    labelKey: 'com_ui_settings_tab_langfuse',
    icon: createLangfuseIcon('h-4 w-4'),
    group: 'personal',
    sections: [
      {
        id: 'langfuse',
        labelKey: 'com_ui_settings_section_langfuse',
        descriptionKey: 'com_ui_settings_section_langfuse_desc',
        icon: createLangfuseIcon('h-3.5 w-3.5'),
      },
    ],
    show: (ctx) => ctx.langfuseConnectionAccess,
  },
  {
    id: SettingsTabValues.DATA,
    labelKey: 'com_ui_settings_tab_data',
    icon: createElement(DataIcon),
    group: 'personal',
    sections: [
      {
        id: 'memory',
        labelKey: 'com_ui_settings_section_memory',
        descriptionKey: 'com_ui_settings_section_memory_desc',
        icon: icon(Brain, 'h-3.5 w-3.5'),
      },
      {
        id: 'codeExecution',
        labelKey: 'com_ui_settings_section_code_execution',
        descriptionKey: 'com_ui_settings_section_code_execution_desc',
        icon: icon(Terminal, 'h-3.5 w-3.5'),
      },
      {
        id: 'data',
        labelKey: 'com_ui_settings_section_data',
        descriptionKey: 'com_ui_settings_section_data_desc',
        icon: icon(Database, 'h-3.5 w-3.5'),
      },
      {
        id: 'apiKeys',
        labelKey: 'com_ui_settings_section_api_keys',
        descriptionKey: 'com_ui_settings_section_api_keys_desc',
        icon: icon(KeyRound, 'h-3.5 w-3.5'),
      },
      {
        id: 'danger',
        labelKey: 'com_ui_settings_section_danger_zone',
        descriptionKey: 'com_ui_settings_section_danger_zone_desc',
        icon: icon(AlertTriangle, 'h-3.5 w-3.5'),
        danger: true,
      },
    ],
  },
  {
    id: SettingsTabValues.ACCOUNT,
    labelKey: 'com_nav_setting_account',
    icon: createElement(UserIcon),
    group: 'personal',
    sections: [
      {
        id: 'profile',
        labelKey: 'com_ui_settings_section_profile',
        descriptionKey: 'com_ui_settings_section_profile_desc',
        icon: icon(UserRound, 'h-3.5 w-3.5'),
      },
      {
        id: 'security',
        labelKey: 'com_ui_settings_section_security',
        descriptionKey: 'com_ui_settings_section_security_desc',
        icon: icon(ShieldCheck, 'h-3.5 w-3.5'),
      },
      {
        id: 'billing',
        labelKey: 'com_ui_settings_section_billing',
        descriptionKey: 'com_ui_settings_section_billing_desc',
        icon: icon(CreditCard, 'h-3.5 w-3.5'),
      },
      {
        id: 'danger',
        labelKey: 'com_ui_settings_section_danger_zone',
        descriptionKey: 'com_ui_settings_section_danger_zone_desc',
        icon: icon(AlertTriangle, 'h-3.5 w-3.5'),
        danger: true,
      },
    ],
  },
  {
    id: SettingsTabValues.ABOUT,
    labelKey: 'com_nav_setting_about',
    icon: createElement(Info, { className: 'icon-sm', 'aria-hidden': true }),
    group: 'personal',
    sections: [
      {
        id: 'about',
        labelKey: 'com_nav_setting_about',
        descriptionKey: 'com_ui_settings_section_about_desc',
        icon: icon(Info, 'h-3.5 w-3.5'),
      },
    ],
    show: (ctx) => ctx.aboutEnabled,
  },
  {
    id: WORKSPACE_TAB,
    labelKey: 'com_ui_tenant_workspace',
    icon: icon(Bot),
    group: 'workspace',
    sections: [
      {
        id: 'agents',
        labelKey: 'com_ui_settings_section_agents',
        descriptionKey: 'com_ui_settings_section_agents_desc',
        icon: icon(Bot, 'h-3.5 w-3.5'),
      },
      {
        id: 'notifications',
        labelKey: 'com_ui_settings_section_notifications',
        descriptionKey: 'com_ui_settings_section_notifications_desc',
        icon: icon(Bell, 'h-3.5 w-3.5'),
      },
      {
        id: 'feedback',
        labelKey: 'com_ui_settings_section_feedback',
        descriptionKey: 'com_ui_settings_section_feedback_desc',
        icon: icon(MessageSquarePlus, 'h-3.5 w-3.5'),
      },
    ],
  },
  {
    id: ADMIN_TAB,
    labelKey: 'com_ui_admin',
    icon: icon(ShieldCheck),
    group: 'admin',
    sections: [
      {
        id: 'admin',
        labelKey: 'com_ui_settings_section_admin',
        descriptionKey: 'com_ui_settings_section_admin_desc',
        icon: icon(Shield, 'h-3.5 w-3.5'),
      },
      {
        id: 'providers',
        labelKey: 'com_ui_providers',
        descriptionKey: 'com_ui_settings_section_admin_providers_desc',
        icon: icon(Server, 'h-3.5 w-3.5'),
      },
      {
        id: 'billing',
        labelKey: 'com_ui_billing_payments',
        descriptionKey: 'com_ui_settings_section_admin_billing_desc',
        icon: icon(CreditCard, 'h-3.5 w-3.5'),
      },
      {
        id: 'feedback',
        labelKey: 'com_ui_feedback_admin',
        descriptionKey: 'com_ui_settings_section_admin_feedback_desc',
        icon: icon(MessageSquareWarning, 'h-3.5 w-3.5'),
      },
      {
        id: 'student',
        labelKey: 'com_ui_student_admin_title',
        descriptionKey: 'com_ui_settings_section_admin_student_desc',
        icon: icon(GraduationCap, 'h-3.5 w-3.5'),
      },
      {
        id: 'marketplace',
        labelKey: 'com_ui_marketplace',
        descriptionKey: 'com_ui_settings_section_admin_marketplace_desc',
        icon: icon(Store, 'h-3.5 w-3.5'),
      },
    ],
    show: (ctx) => ctx.isAdmin,
  },
];
