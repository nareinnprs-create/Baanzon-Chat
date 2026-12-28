import { SettingsTabValues } from 'librechat-data-provider';
import type { SettingEntry } from './types';
import {
  TextToSpeechSwitch,
  VoiceDropdown,
  CacheTTSSwitch,
  AutomaticPlaybackSwitch,
  CloudBrowserVoicesSwitch,
  PlaybackRate,
} from '../SettingsTabs/Speech/TTS';
import {
  SpeechToTextSwitch,
  LanguageSTTDropdown,
  AutoTranscribeAudioSwitch,
  AutoSendTextSelector,
  DecibelSelector,
} from '../SettingsTabs/Speech/STT';
import PersonalizationSettings from '~/components/Personalization/PersonalizationSettings';
import DisplayUsernameMessages from '../SettingsTabs/Account/DisplayUsernameMessages';
import BillingPaymentsManagement from '~/components/Admin/BillingPaymentsManagement';
import MarketplaceAdminSettings from '~/components/Agents/MarketplaceAdminSettings';
import ConversationModeSwitch from '../SettingsTabs/Speech/ConversationModeSwitch';
import EnableTwoFactorItem from '../SettingsTabs/Account/TwoFactorAuthentication';
import LangfuseConnection from '../SettingsTabs/Integrations/LangfuseConnection';
import EnterpriseManagement from '~/components/Enterprise/EnterpriseManagement';
import ClockFormatSelector from '../SettingsTabs/General/ClockFormatSelector';
import InterfaceModeSwitch from '../SettingsTabs/General/InterfaceModeSwitch';
import ConnectorsSettings from '~/components/Connectors/ConnectorsSettings';
import ImportConversations from '../SettingsTabs/Data/ImportConversations';
import StudentVerifications from '~/components/Admin/StudentVerifications';
import WeekStartSelector from '../SettingsTabs/General/WeekStartSelector';
import ProvidersManagement from '~/components/Admin/ProvidersManagement';
import AIProvidersView from '~/components/AIProviders/AIProvidersView';
import { ArchiveAllChats } from '../SettingsTabs/Data/ArchiveAllChats';
import FeedbackManagement from '~/components/Admin/FeedbackManagement';
import { GeneratedImages } from '../SettingsTabs/Data/GeneratedImages';
import { toggleControl, ThemeSetting, LangSetting } from './controls';
import BackupCodesItem from '../SettingsTabs/Account/BackupCodesItem';
import SecurityDevices from '../SettingsTabs/Account/SecurityDevices';
import { EngineSTTSetting, EngineTTSSetting } from './SpeechControls';
import TrainingConsent from '../SettingsTabs/Account/TrainingConsent';
import TelemetryOptOut from '../SettingsTabs/Account/TelemetryOptOut';
import FontSizeSelector from '../SettingsTabs/Chat/FontSizeSelector';
import ChatTitleInTab from '../SettingsTabs/General/ChatTitleInTab';
import AdvancedPrompts from '../SettingsTabs/Chat/AdvancedPrompts';
import DuringRunAction from '../SettingsTabs/Chat/DuringRunAction';
import DensitySwitch from '../SettingsTabs/General/DensitySwitch';
import DeleteAccount from '../SettingsTabs/Account/DeleteAccount';
import StatefulWorkspaceDefault from './StatefulWorkspaceDefault';
import FeedbackDialog from '~/components/Feedback/FeedbackDialog';
import UsersManagement from '~/components/Admin/UsersManagement';
import { ForkSettings } from '../SettingsTabs/Chat/ForkSettings';
import PushNotificationsToggle from './PushNotificationsToggle';
import NotificationPreferences from './NotificationPreferences';
import ChatDirection from '../SettingsTabs/Chat/ChatDirection';
import { DeleteCache } from '../SettingsTabs/Data/DeleteCache';
import { ManageFiles } from '../SettingsTabs/Data/ManageFiles';
import { smoothStreamingAtom } from '~/store/smoothStreaming';
import { RevokeKeys } from '../SettingsTabs/Data/RevokeKeys';
import { ClearChats } from '../SettingsTabs/Data/ClearChats';
import { TokenCredits, AutoRefill } from './BillingControls';
import UsageDashboard from '~/components/Nav/UsageDashboard';
import AdminPanel from '../SettingsTabs/General/AdminPanel';
import SharedLinks from '../SettingsTabs/Data/SharedLinks';
import ImageResize from '../SettingsTabs/Chat/ImageResize';
import { showThinkingAtom } from '~/store/showThinking';
import ProviderKeys from '../SettingsTabs/ProviderKeys';
import { autoScrollAtom } from '~/store/autoScroll';
import Avatar from '../SettingsTabs/Account/Avatar';
import { WORKSPACE_TAB, ADMIN_TAB } from './types';
import CodeEnvironments from './CodeEnvironments';
import About from '../SettingsTabs/About/About';
import ApiKeys from '../SettingsTabs/ApiKeys';
import MemoryToggle from './MemoryToggle';
import { TTSEndpoints } from '~/common';
import AgentEvals from './AgentEvals';
import store from '~/store';

const { GENERAL, CHAT, SPEECH, DATA, ACCOUNT, ABOUT } = SettingsTabValues;

function MarketplaceAdminPanel() {
  return <MarketplaceAdminSettings panel />;
}

export const registry: SettingEntry[] = [
  // General · Appearance
  {
    id: 'theme',
    tab: GENERAL,
    section: 'appearance',
    labelKey: 'com_nav_theme',
    keywords: [
      'dark',
      'light',
      'appearance',
      'color',
      'contrast',
      'high contrast',
      'accessibility',
    ],
    Component: ThemeSetting,
  },
  {
    id: 'language',
    tab: GENERAL,
    section: 'appearance',
    labelKey: 'com_nav_language',
    keywords: ['locale', 'translation'],
    Component: LangSetting,
  },
  {
    id: 'interfaceAtelier',
    tab: GENERAL,
    section: 'appearance',
    labelKey: 'com_nav_interface_atelier',
    keywords: ['interface', 'atelier', 'mode', 'shell', 'classic'],
    Component: InterfaceModeSwitch,
  },
  {
    id: 'density',
    tab: GENERAL,
    section: 'appearance',
    labelKey: 'com_ui_density_compact',
    keywords: ['density', 'compact', 'comfortable', 'spacing'],
    Component: DensitySwitch,
  },
  {
    id: 'fontSize',
    tab: GENERAL,
    section: 'appearance',
    labelKey: 'com_nav_font_size',
    keywords: ['text', 'zoom'],
    Component: FontSizeSelector,
  },
  {
    id: 'chatDirection',
    tab: GENERAL,
    section: 'appearance',
    labelKey: 'com_nav_chat_direction',
    keywords: ['rtl', 'ltr'],
    Component: ChatDirection,
  },
  {
    id: 'clockFormat',
    tab: GENERAL,
    section: 'appearance',
    labelKey: 'com_nav_clock_format',
    keywords: ['time', '12-hour', '24-hour', 'am', 'pm', 'meridiem'],
    Component: ClockFormatSelector,
  },
  {
    id: 'weekStart',
    tab: GENERAL,
    section: 'appearance',
    labelKey: 'com_nav_week_start',
    keywords: ['week', 'calendar', 'sunday', 'monday'],
    Component: WeekStartSelector,
  },
  // General · Layout
  {
    id: 'maximizeChatSpace',
    tab: GENERAL,
    section: 'layout',
    labelKey: 'com_nav_maximize_chat_space',
    Component: toggleControl({
      stateAtom: store.maximizeChatSpace,
      localizationKey: 'com_nav_maximize_chat_space',
      switchId: 'maximizeChatSpace',
    }),
  },
  {
    id: 'centerFormOnLanding',
    tab: GENERAL,
    section: 'layout',
    labelKey: 'com_nav_center_chat_input',
    Component: toggleControl({
      stateAtom: store.centerFormOnLanding,
      localizationKey: 'com_nav_center_chat_input',
      switchId: 'centerFormOnLanding',
    }),
  },
  {
    id: 'showScrollButton',
    tab: GENERAL,
    section: 'layout',
    labelKey: 'com_nav_scroll_button',
    Component: toggleControl({
      stateAtom: store.showScrollButton,
      localizationKey: 'com_nav_scroll_button',
      switchId: 'showScrollButton',
    }),
  },
  {
    id: 'mobileDrawerStrip',
    tab: GENERAL,
    section: 'layout',
    labelKey: 'com_nav_mobile_drawer_strip',
    keywords: ['mobile', 'sidebar', 'drawer', 'swipe'],
    Component: toggleControl({
      stateAtom: store.mobileDrawerStrip,
      localizationKey: 'com_nav_mobile_drawer_strip',
      hoverCardText: 'com_nav_mobile_drawer_strip_info',
      switchId: 'mobileDrawerStrip',
    }),
  },
  {
    id: 'chatTitleInTab',
    tab: GENERAL,
    section: 'layout',
    labelKey: 'com_nav_chat_title_in_tab',
    keywords: ['tab', 'title', 'browser', 'window'],
    Component: ChatTitleInTab,
  },
  // General · Accessibility
  {
    id: 'keepScreenAwake',
    tab: GENERAL,
    section: 'accessibility',
    labelKey: 'com_nav_keep_screen_awake',
    Component: toggleControl({
      stateAtom: store.keepScreenAwake,
      localizationKey: 'com_nav_keep_screen_awake',
      switchId: 'keepScreenAwake',
    }),
  },
  // General · Providers (user-facing, all users)
  {
    id: 'aiProviders',
    tab: GENERAL,
    section: 'providers',
    labelKey: 'com_ai_providers_title',
    keywords: ['providers', 'models', 'ai', 'connected', 'baanzon'],
    Component: AIProvidersView,
  },

  // Workspace · Agents
  {
    id: 'agentEvals',
    tab: WORKSPACE_TAB,
    section: 'agents',
    labelKey: 'com_ui_agent_evals',
    keywords: ['evals', 'agents', 'test', 'dataset', 'assertions'],
    Component: AgentEvals,
  },
  // Workspace · Notifications
  {
    id: 'notificationPreferences',
    tab: WORKSPACE_TAB,
    section: 'notifications',
    labelKey: 'com_ui_notification_preferences',
    keywords: ['notifications', 'mute', 'quiet hours', 'digest', 'email'],
    Component: NotificationPreferences,
  },
  {
    id: 'pushNotifications',
    tab: WORKSPACE_TAB,
    section: 'notifications',
    labelKey: 'com_ui_push_notifications',
    keywords: ['push', 'notifications', 'browser', 'web push'],
    Component: PushNotificationsToggle,
  },
  // Workspace · Feedback (user-facing, includes My reports)
  {
    id: 'feedback',
    tab: WORKSPACE_TAB,
    section: 'feedback',
    labelKey: 'com_ui_feedback_entry',
    keywords: ['feedback', 'report', 'my reports', 'issue', 'bug', 'suggestion', 'idea', 'improve'],
    Component: FeedbackDialog,
  },

  // Chat · Sending
  {
    id: 'enterToSend',
    tab: CHAT,
    section: 'sending',
    labelKey: 'com_nav_enter_to_send',
    keywords: ['return', 'newline'],
    Component: toggleControl({
      stateAtom: store.enterToSend,
      localizationKey: 'com_nav_enter_to_send',
      switchId: 'enterToSend',
      hoverCardText: 'com_nav_info_enter_to_send',
    }),
  },
  {
    id: 'duringRunDefaultAction',
    tab: CHAT,
    section: 'sending',
    labelKey: 'com_nav_during_run_action',
    keywords: ['steer', 'queue', 'interrupt', 'generating'],
    Component: DuringRunAction,
  },
  {
    id: 'steerInterruptsByDefault',
    tab: CHAT,
    section: 'sending',
    labelKey: 'com_ui_steer_interrupts_default',
    keywords: ['steer', 'interrupt', 'preempt', 'generating', 'stop'],
    Component: toggleControl({
      stateAtom: store.steerInterruptsByDefault,
      localizationKey: 'com_ui_steer_interrupts_default',
      switchId: 'steerInterruptsByDefault',
      hoverCardText: 'com_ui_steer_interrupts_default_info',
    }),
  },
  {
    id: 'saveDrafts',
    tab: CHAT,
    section: 'sending',
    labelKey: 'com_nav_save_drafts',
    Component: toggleControl({
      stateAtom: store.saveDrafts,
      localizationKey: 'com_nav_save_drafts',
      switchId: 'saveDrafts',
      hoverCardText: 'com_nav_info_save_draft',
    }),
  },
  {
    id: 'clientImageResize',
    tab: CHAT,
    section: 'sending',
    labelKey: 'com_nav_client_image_resize',
    keywords: ['image', 'resize', 'compress', 'upload', 'attachment', 'photo'],
    Component: ImageResize,
  },
  {
    id: 'pasteLongTextAsFile',
    tab: CHAT,
    section: 'sending',
    labelKey: 'com_nav_paste_long_text_as_file',
    keywords: ['paste', 'clipboard', 'attachment', 'file', 'text'],
    Component: toggleControl({
      stateAtom: store.pasteLongTextAsFile,
      localizationKey: 'com_nav_paste_long_text_as_file',
      switchId: 'pasteLongTextAsFile',
      hoverCardText: 'com_nav_info_paste_long_text_as_file',
    }),
  },
  {
    id: 'saveBadgesState',
    tab: CHAT,
    section: 'sending',
    labelKey: 'com_nav_save_badges_state',
    Component: toggleControl({
      stateAtom: store.saveBadgesState,
      localizationKey: 'com_nav_save_badges_state',
      switchId: 'showBadges',
      hoverCardText: 'com_nav_info_save_badges_state',
    }),
  },
  // Chat · Commands
  {
    id: 'atCommand',
    tab: CHAT,
    section: 'commands',
    labelKey: 'com_nav_at_command_description',
    Component: toggleControl({
      stateAtom: store.atCommand,
      localizationKey: 'com_nav_at_command_description',
      switchId: 'atCommand',
    }),
  },
  {
    id: 'plusCommand',
    tab: CHAT,
    section: 'commands',
    labelKey: 'com_nav_plus_command_description',
    show: (ctx) => ctx.hasMultiConvo,
    Component: toggleControl({
      stateAtom: store.plusCommand,
      localizationKey: 'com_nav_plus_command_description',
      switchId: 'plusCommand',
    }),
  },
  {
    id: 'slashCommand',
    tab: CHAT,
    section: 'commands',
    labelKey: 'com_nav_slash_command_description',
    show: (ctx) => ctx.hasPrompts,
    Component: toggleControl({
      stateAtom: store.slashCommand,
      localizationKey: 'com_nav_slash_command_description',
      switchId: 'slashCommand',
    }),
  },
  // Chat · Messages
  {
    id: 'enableUserMsgMarkdown',
    tab: CHAT,
    section: 'messages',
    labelKey: 'com_nav_user_msg_markdown',
    Component: toggleControl({
      stateAtom: store.enableUserMsgMarkdown,
      localizationKey: 'com_nav_user_msg_markdown',
      switchId: 'enableUserMsgMarkdown',
    }),
  },
  {
    id: 'collapseLongUserMessages',
    tab: CHAT,
    section: 'messages',
    labelKey: 'com_nav_collapse_user_messages',
    keywords: ['collapse', 'expand', 'long', 'user', 'message', 'truncate', 'show', 'more'],
    Component: toggleControl({
      stateAtom: store.collapseLongUserMessages,
      localizationKey: 'com_nav_collapse_user_messages',
      switchId: 'collapseLongUserMessages',
      hoverCardText: 'com_nav_info_collapse_user_messages',
    }),
  },
  {
    id: 'usernameDisplay',
    tab: CHAT,
    section: 'messages',
    labelKey: 'com_nav_user_name_display',
    keywords: ['username', 'name'],
    Component: DisplayUsernameMessages,
  },
  {
    id: 'latexParsing',
    tab: CHAT,
    section: 'messages',
    labelKey: 'com_nav_latex_parsing',
    Component: toggleControl({
      stateAtom: store.LaTeXParsing,
      localizationKey: 'com_nav_latex_parsing',
      switchId: 'latexParsing',
      hoverCardText: 'com_nav_info_latex_parsing',
    }),
  },
  {
    id: 'showThinking',
    tab: CHAT,
    section: 'messages',
    labelKey: 'com_nav_show_thinking',
    Component: toggleControl({
      stateAtom: showThinkingAtom,
      localizationKey: 'com_nav_show_thinking',
      switchId: 'showThinking',
    }),
  },
  {
    id: 'smoothStreaming',
    tab: CHAT,
    section: 'messages',
    labelKey: 'com_nav_smooth_streaming',
    keywords: ['smooth', 'streaming', 'fade', 'animation', 'animate'],
    Component: toggleControl({
      stateAtom: smoothStreamingAtom,
      localizationKey: 'com_nav_smooth_streaming',
      switchId: 'smoothStreaming',
      hoverCardText: 'com_nav_info_smooth_streaming',
    }),
  },
  {
    id: 'copyRichText',
    tab: CHAT,
    section: 'messages',
    labelKey: 'com_nav_copy_rich_text',
    keywords: ['copy', 'clipboard', 'rich', 'html', 'format', 'markdown', 'paste'],
    Component: toggleControl({
      stateAtom: store.copyRichText,
      localizationKey: 'com_nav_copy_rich_text',
      switchId: 'copyRichText',
      hoverCardText: 'com_nav_info_copy_rich_text',
    }),
  },
  {
    id: 'autoExpandTools',
    tab: CHAT,
    section: 'messages',
    labelKey: 'com_nav_auto_expand_tools',
    Component: toggleControl({
      stateAtom: store.autoExpandTools,
      localizationKey: 'com_nav_auto_expand_tools',
      switchId: 'autoExpandTools',
    }),
  },
  // Chat · Conversations
  {
    id: 'newChatSwitchToHistory',
    tab: CHAT,
    section: 'conversations',
    labelKey: 'com_nav_new_chat_switch_to_history',
    Component: toggleControl({
      stateAtom: store.newChatSwitchToHistory,
      localizationKey: 'com_nav_new_chat_switch_to_history',
      switchId: 'newChatSwitchToHistory',
    }),
  },
  {
    id: 'autoScroll',
    tab: CHAT,
    section: 'conversations',
    labelKey: 'com_nav_auto_scroll',
    Component: toggleControl({
      stateAtom: autoScrollAtom,
      localizationKey: 'com_nav_auto_scroll',
      switchId: 'autoScroll',
    }),
  },
  {
    id: 'modularChat',
    tab: CHAT,
    section: 'conversations',
    labelKey: 'com_nav_modular_chat',
    Component: toggleControl({
      stateAtom: store.modularChat,
      localizationKey: 'com_nav_modular_chat',
      switchId: 'modularChat',
    }),
  },
  {
    id: 'defaultTemporaryChat',
    tab: CHAT,
    section: 'conversations',
    labelKey: 'com_nav_default_temporary_chat',
    Component: toggleControl({
      stateAtom: store.defaultTemporaryChat,
      localizationKey: 'com_nav_default_temporary_chat',
      switchId: 'defaultTemporaryChat',
      hoverCardText: 'com_nav_info_default_temporary_chat',
    }),
  },
  {
    id: 'forkSettings',
    tab: CHAT,
    section: 'conversations',
    labelKey: 'com_ui_fork_default',
    keywords: ['fork', 'branch', 'split'],
    Component: ForkSettings,
  },
  // Chat · Prompts
  {
    id: 'advancedPrompts',
    tab: CHAT,
    section: 'prompts',
    labelKey: 'com_nav_advanced_prompts',
    keywords: ['prompt'],
    Component: AdvancedPrompts,
  },
  {
    id: 'alwaysMakeProd',
    tab: CHAT,
    section: 'prompts',
    labelKey: 'com_nav_always_make_prod',
    Component: toggleControl({
      stateAtom: store.alwaysMakeProd,
      localizationKey: 'com_nav_always_make_prod',
      switchId: 'alwaysMakeProd',
    }),
  },
  {
    id: 'autoSendPrompts',
    tab: CHAT,
    section: 'prompts',
    labelKey: 'com_nav_auto_send_prompts',
    Component: toggleControl({
      stateAtom: store.autoSendPrompts,
      localizationKey: 'com_nav_auto_send_prompts',
      switchId: 'autoSendPrompts',
      hoverCardText: 'com_nav_auto_send_prompts_desc',
    }),
  },

  // Speech · Speech-to-text
  {
    id: 'speechToText',
    tab: SPEECH,
    section: 'stt',
    labelKey: 'com_nav_speech_to_text',
    Component: SpeechToTextSwitch,
  },
  {
    id: 'engineSTT',
    tab: SPEECH,
    section: 'stt',
    labelKey: 'com_ui_settings_label_engine_stt',
    Component: EngineSTTSetting,
  },
  {
    id: 'languageSTT',
    tab: SPEECH,
    section: 'stt',
    labelKey: 'com_ui_settings_label_language_stt',
    Component: LanguageSTTDropdown,
  },
  {
    id: 'autoTranscribeAudio',
    tab: SPEECH,
    section: 'stt',
    labelKey: 'com_nav_auto_transcribe_audio',
    Component: AutoTranscribeAudioSwitch,
  },
  {
    id: 'decibelValue',
    tab: SPEECH,
    section: 'stt',
    labelKey: 'com_ui_settings_label_decibel',
    Component: DecibelSelector,
  },
  {
    id: 'autoSendText',
    tab: SPEECH,
    section: 'stt',
    labelKey: 'com_nav_auto_send_text',
    Component: AutoSendTextSelector,
  },
  // Speech · Text-to-speech
  {
    id: 'textToSpeech',
    tab: SPEECH,
    section: 'tts',
    labelKey: 'com_nav_text_to_speech',
    Component: TextToSpeechSwitch,
  },
  {
    id: 'engineTTS',
    tab: SPEECH,
    section: 'tts',
    labelKey: 'com_ui_settings_label_engine_tts',
    Component: EngineTTSSetting,
  },
  {
    id: 'voice',
    tab: SPEECH,
    section: 'tts',
    labelKey: 'com_ui_settings_label_voice',
    /** The server voice is fixed per language; the device voice list is irrelevant. */
    show: (ctx) => ctx.engineTTS !== TTSEndpoints.server,
    Component: VoiceDropdown,
  },
  {
    id: 'conversationMode',
    tab: SPEECH,
    section: 'tts',
    labelKey: 'com_ui_settings_label_conversation_mode',
    Component: ConversationModeSwitch,
  },
  {
    id: 'automaticPlayback',
    tab: SPEECH,
    section: 'tts',
    labelKey: 'com_nav_automatic_playback',
    Component: AutomaticPlaybackSwitch,
  },
  {
    id: 'cloudBrowserVoices',
    tab: SPEECH,
    section: 'tts',
    labelKey: 'com_nav_enable_cloud_browser_voice',
    show: (ctx) => ctx.engineTTS === TTSEndpoints.browser,
    Component: CloudBrowserVoicesSwitch,
  },
  {
    id: 'playbackRate',
    tab: SPEECH,
    section: 'tts',
    labelKey: 'com_ui_settings_label_playback_rate',
    Component: PlaybackRate,
  },
  {
    id: 'cacheTTS',
    tab: SPEECH,
    section: 'tts',
    labelKey: 'com_nav_enable_cache_tts',
    Component: CacheTTSSwitch,
  },

  // Data controls · Memory
  {
    id: 'referenceSavedMemories',
    tab: DATA,
    section: 'memory',
    labelKey: 'com_ui_reference_saved_memories',
    keywords: ['memory', 'personalization'],
    show: (ctx) => ctx.hasMemoryOptOut,
    Component: MemoryToggle,
  },
  {
    id: 'telemetryOptOut',
    tab: DATA,
    section: 'memory',
    labelKey: 'com_ui_settings_label_telemetry',
    keywords: ['telemetry', 'privacy', 'usage', 'analytics', 'data'],
    Component: TelemetryOptOut,
  },
  {
    id: 'personalization',
    tab: DATA,
    section: 'memory',
    labelKey: 'com_ui_personalization_title',
    keywords: [
      'personalization',
      'custom instructions',
      'response style',
      'persona',
      'pronunciation',
    ],
    Component: PersonalizationSettings,
  },
  {
    id: 'connectors',
    tab: GENERAL,
    section: 'providers',
    labelKey: 'com_ui_connectors_settings_title',
    keywords: [
      'connectors',
      'integrations',
      'google drive',
      'gmail',
      'calendar',
      'slack',
      'notion',
      'github',
      'dropbox',
      'linear',
    ],
    Component: ConnectorsSettings,
  },
  // Data controls · Code execution
  {
    id: 'defaultStatefulWorkspace',
    tab: DATA,
    section: 'codeExecution',
    labelKey: 'com_ui_default_stateful_workspace',
    keywords: ['agent', 'code', 'environment', 'sandbox', 'stateful', 'workspace'],
    show: (ctx) => ctx.hasStatefulCodeSessions,
    Component: StatefulWorkspaceDefault,
  },
  {
    id: 'codeEnvironments',
    tab: DATA,
    section: 'codeExecution',
    labelKey: 'com_ui_code_environments',
    keywords: ['bridge', 'cli', 'code', 'environment', 'sandbox', 'vm', 'worker'],
    show: (ctx) => ctx.hasStatefulCodeSessions,
    Component: CodeEnvironments,
  },
  // Data controls · Your data
  {
    id: 'importConversations',
    tab: DATA,
    section: 'data',
    labelKey: 'com_ui_settings_label_import',
    Component: ImportConversations,
  },
  {
    id: 'sharedLinks',
    tab: DATA,
    section: 'data',
    labelKey: 'com_ui_settings_label_shared_links',
    Component: SharedLinks,
  },
  {
    id: 'manageFiles',
    tab: DATA,
    section: 'data',
    labelKey: 'com_ui_settings_label_manage_files',
    keywords: ['file', 'files', 'upload', 'uploads', 'storage', 'attachments'],
    Component: ManageFiles,
  },
  {
    id: 'generatedImages',
    tab: DATA,
    section: 'data',
    labelKey: 'com_ui_settings_label_generated_images',
    keywords: ['image', 'images', 'generated', 'gallery', 'ai art', 'pictures'],
    Component: GeneratedImages,
  },
  {
    id: 'archiveAllChats',
    tab: DATA,
    section: 'data',
    labelKey: 'com_ui_settings_label_archive_all_chats',
    keywords: ['archive', 'chats', 'conversations', 'bulk'],
    Component: ArchiveAllChats,
  },
  {
    id: 'usageDashboard',
    tab: DATA,
    section: 'data',
    labelKey: 'com_nav_usage_dashboard',
    keywords: ['usage', 'tokens', 'cost', 'dashboard', 'statistics', 'stats', 'consumption'],
    Component: UsageDashboard,
  },
  // Data controls · API keys
  {
    id: 'providerApiKeys',
    tab: DATA,
    section: 'apiKeys',
    labelKey: 'com_ui_settings_label_provider_api_keys',
    keywords: ['api', 'key', 'keys', 'provider', 'endpoint', 'credentials'],
    show: (ctx) => ctx.hasUserProvidedEndpoints,
    Component: ProviderKeys,
  },
  {
    id: 'agentApiKeys',
    tab: DATA,
    section: 'apiKeys',
    labelKey: 'com_ui_settings_label_agent_api_keys',
    show: (ctx) => ctx.hasRemoteAgents,
    Component: ApiKeys,
  },
  {
    id: 'revokeKeys',
    tab: DATA,
    section: 'apiKeys',
    labelKey: 'com_ui_settings_label_revoke_keys',
    Component: RevokeKeys,
  },
  // Langfuse
  {
    id: 'langfuseConnection',
    tab: SettingsTabValues.LANGFUSE,
    section: 'langfuse',
    labelKey: 'com_ui_langfuse_title',
    keywords: ['langfuse', 'observability', 'tracing', 'telemetry', 'traces'],
    show: (ctx) => ctx.langfuseConnectionAccess,
    Component: LangfuseConnection,
  },
  // Data controls · Danger zone
  {
    id: 'deleteCache',
    tab: DATA,
    section: 'danger',
    labelKey: 'com_ui_settings_label_delete_cache',
    Component: DeleteCache,
  },
  {
    id: 'clearChats',
    tab: DATA,
    section: 'danger',
    labelKey: 'com_ui_settings_label_clear_chats',
    Component: ClearChats,
  },

  // Account · Profile
  {
    id: 'avatar',
    tab: ACCOUNT,
    section: 'profile',
    labelKey: 'com_ui_settings_label_avatar',
    Component: Avatar,
  },
  // Account · Security
  {
    id: 'twoFactor',
    tab: ACCOUNT,
    section: 'security',
    labelKey: 'com_ui_settings_label_2fa',
    show: (ctx) => ctx.isLocalProvider,
    Component: EnableTwoFactorItem,
  },
  {
    id: 'backupCodes',
    tab: ACCOUNT,
    section: 'security',
    labelKey: 'com_ui_settings_label_backup_codes',
    show: (ctx) => ctx.isLocalProvider && ctx.twoFactorEnabled,
    Component: BackupCodesItem,
  },
  {
    id: 'securityDevices',
    tab: ACCOUNT,
    section: 'security',
    labelKey: 'com_ui_security_sessions_devices',
    keywords: ['sessions', 'devices', 'login alerts', 'passkeys', 'security', 'revoke'],
    Component: SecurityDevices,
  },
  // Account · Billing
  {
    id: 'tokenCredits',
    tab: ACCOUNT,
    section: 'billing',
    labelKey: 'com_ui_settings_label_credits',
    show: (ctx) => ctx.balanceEnabled,
    Component: TokenCredits,
  },
  {
    id: 'autoRefill',
    tab: ACCOUNT,
    section: 'billing',
    labelKey: 'com_ui_settings_label_auto_refill',
    show: (ctx) => ctx.balanceEnabled,
    Component: AutoRefill,
  },
  // Account · Danger zone
  {
    id: 'trainingConsent',
    tab: ACCOUNT,
    section: 'danger',
    labelKey: 'com_ui_settings_label_training_consent',
    Component: TrainingConsent,
  },
  {
    id: 'deleteAccount',
    tab: ACCOUNT,
    section: 'danger',
    labelKey: 'com_ui_settings_label_delete_account',
    show: (ctx) => ctx.allowAccountDeletion,
    Component: DeleteAccount,
  },

  // Admin · Overview and account management
  {
    id: 'adminPanel',
    tab: ADMIN_TAB,
    section: 'admin',
    labelKey: 'com_ui_admin_panel',
    keywords: ['admin', 'panel', 'dashboard'],
    Component: AdminPanel,
    show: (ctx) => ctx.isAdmin === true && ctx.adminPanelURL !== '',
  },
  {
    id: 'usersManagement',
    tab: ADMIN_TAB,
    section: 'admin',
    labelKey: 'com_ui_admin_users',
    keywords: ['users', 'accounts', 'people', 'admin', 'roles'],
    Component: UsersManagement,
    show: (ctx) => ctx.isAdmin === true,
  },
  // Admin · Custom providers
  {
    id: 'providersManagement',
    tab: ADMIN_TAB,
    section: 'providers',
    labelKey: 'com_ui_providers',
    keywords: ['providers', 'custom', 'endpoints', 'upstream', 'admin'],
    Component: ProvidersManagement,
    show: (ctx) => ctx.isAdmin === true,
  },
  {
    id: 'enterpriseManagement',
    tab: ADMIN_TAB,
    section: 'admin',
    labelKey: 'com_ui_enterprise_title',
    keywords: ['enterprise', 'scim', 'audit', 'retention', 'domain', 'compliance', 'admin'],
    Component: EnterpriseManagement,
    show: (ctx) => ctx.isAdmin === true,
  },
  // Admin · Billing payments
  {
    id: 'billingPaymentsManagement',
    tab: ADMIN_TAB,
    section: 'billing',
    labelKey: 'com_ui_billing_payments',
    keywords: ['billing', 'dodo', 'payments', 'webhook', 'subscription', 'admin'],
    Component: BillingPaymentsManagement,
    show: (ctx) => ctx.isAdmin === true,
  },
  // Admin · Feedback triage and content moderation
  {
    id: 'feedbackManagement',
    tab: ADMIN_TAB,
    section: 'feedback',
    labelKey: 'com_ui_feedback_admin',
    keywords: ['feedback', 'reports', 'triage', 'moderation', 'admin', 'bugs'],
    Component: FeedbackManagement,
    show: (ctx) => ctx.isAdmin === true,
  },
  // Admin · Student verification audit
  {
    id: 'studentVerifications',
    tab: ADMIN_TAB,
    section: 'student',
    labelKey: 'com_ui_student_admin_title',
    keywords: ['student', 'verification', 'id', 'college', 'discount', 'admin'],
    Component: StudentVerifications,
    show: (ctx) => ctx.isAdmin === true,
  },
  // Admin · Marketplace permissions
  {
    id: 'marketplaceAdmin',
    tab: ADMIN_TAB,
    section: 'marketplace',
    labelKey: 'com_ui_marketplace',
    keywords: ['marketplace', 'agents', 'permissions', 'admin'],
    Component: MarketplaceAdminPanel,
    show: (ctx) => ctx.isAdmin === true,
  },

  // About
  {
    id: 'about',
    tab: ABOUT,
    section: 'about',
    labelKey: 'com_nav_setting_about',
    keywords: ['version', 'build', 'diagnostics'],
    show: (ctx) => ctx.aboutEnabled,
    Component: About,
  },
];
