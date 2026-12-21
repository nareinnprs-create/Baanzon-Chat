import type { TOptions } from 'i18next';
import type { TranslationKeys } from '~/hooks/useLocalize';
import I18N from './i18n.json';

/**
 * Browser Agent i18n keys live in `./i18n.json` (English source strings) and
 * are read through `useLocalize()` with those strings as defaults, so the
 * workspace stays usable before the keys are promoted into
 * `client/src/locales/en/translation.json`.
 */
export const BROWSER_AGENT_I18N = I18N;

export type BrowserAgentI18nKey = keyof typeof I18N;

export const BROWSER_AGENT_LABELS = {
  title: 'com_ui_browser_agent_title',
  description: 'com_ui_browser_agent_description',
  safetyTitle: 'com_ui_browser_agent_safety_title',
  safetyText: 'com_ui_browser_agent_safety_text',
  allowlistLabel: 'com_ui_browser_agent_allowlist_label',
  allowlistEmpty: 'com_ui_browser_agent_allowlist_empty',
  privateAllowed: 'com_ui_browser_agent_private_allowed',
  privateBlocked: 'com_ui_browser_agent_private_blocked',
  engineAvailable: 'com_ui_browser_agent_engine_available',
  engineUnavailable: 'com_ui_browser_agent_engine_unavailable',
  disabled: 'com_ui_browser_agent_disabled',
  statusLabel: 'com_ui_browser_agent_status_label',
  workspaceTab: 'com_ui_browser_agent_workspace_tab',
  historyTab: 'com_ui_browser_agent_history_tab',
  goalLabel: 'com_ui_browser_agent_goal_label',
  goalPlaceholder: 'com_ui_browser_agent_goal_placeholder',
  goalRequired: 'com_ui_browser_agent_goal_required',
  startUrlLabel: 'com_ui_browser_agent_start_url_label',
  startUrlPlaceholder: 'com_ui_browser_agent_start_url_placeholder',
  createPlan: 'com_ui_browser_agent_create_plan',
  creatingPlan: 'com_ui_browser_agent_creating_plan',
  planHeading: 'com_ui_browser_agent_plan_heading',
  planEmpty: 'com_ui_browser_agent_plan_empty',
  planRequiresApproval: 'com_ui_browser_agent_plan_requires_approval',
  addStep: 'com_ui_browser_agent_add_step',
  removeStep: 'com_ui_browser_agent_remove_step',
  actionTypeLabel: 'com_ui_browser_agent_action_type_label',
  actionTargetLabel: 'com_ui_browser_agent_action_target_label',
  actionTargetPlaceholder: 'com_ui_browser_agent_action_target_placeholder',
  actionValueLabel: 'com_ui_browser_agent_action_value_label',
  actionValuePlaceholder: 'com_ui_browser_agent_action_value_placeholder',
  actionInvalid: 'com_ui_browser_agent_action_invalid',
  approve: 'com_ui_browser_agent_approve',
  reject: 'com_ui_browser_agent_reject',
  runPlan: 'com_ui_browser_agent_run_plan',
  runStep: 'com_ui_browser_agent_run_step',
  runningPlan: 'com_ui_browser_agent_running_plan',
  stop: 'com_ui_browser_agent_stop',
  stopping: 'com_ui_browser_agent_stopping',
  newRun: 'com_ui_browser_agent_new_run',
  timelineHeading: 'com_ui_browser_agent_timeline_heading',
  logsHeading: 'com_ui_browser_agent_logs_heading',
  resultsHeading: 'com_ui_browser_agent_results_heading',
  resultsEmpty: 'com_ui_browser_agent_results_empty',
  extractedText: 'com_ui_browser_agent_extracted_text',
  extractedLinks: 'com_ui_browser_agent_extracted_links',
  extractedTables: 'com_ui_browser_agent_extracted_tables',
  screenshots: 'com_ui_browser_agent_screenshots',
  openScreenshot: 'com_ui_browser_agent_open_screenshot',
  closeScreenshot: 'com_ui_browser_agent_close_screenshot',
  screenshotLoading: 'com_ui_browser_agent_screenshot_loading',
  screenshotError: 'com_ui_browser_agent_screenshot_error',
  screenshotAlt: 'com_ui_browser_agent_screenshot_alt',
  historyHeading: 'com_ui_browser_agent_history_heading',
  historyEmpty: 'com_ui_browser_agent_history_empty',
  historyOpen: 'com_ui_browser_agent_history_open',
  historyRefresh: 'com_ui_browser_agent_history_refresh',
  historyLoading: 'com_ui_browser_agent_history_loading',
  historySteps: 'com_ui_browser_agent_history_steps',
  errorGeneric: 'com_ui_browser_agent_error_generic',
  errorDismiss: 'com_ui_browser_agent_error_dismiss',
  retry: 'com_ui_browser_agent_retry',
  noRunSelected: 'com_ui_browser_agent_no_run_selected',
} as const;

export type BrowserAgentLabelKey = keyof typeof BROWSER_AGENT_LABELS;

type Localize = (key: TranslationKeys, options?: TOptions) => string;

export function localizeBrowserAgent(
  localize: Localize,
  key: BrowserAgentLabelKey,
  options?: TOptions,
): string {
  const translationKey = BROWSER_AGENT_LABELS[key];
  return localize(translationKey as unknown as TranslationKeys, {
    defaultValue: BROWSER_AGENT_I18N[translationKey],
    ...options,
  });
}

export function localizeBrowserAgentKey(
  localize: Localize,
  key: BrowserAgentI18nKey,
  options?: TOptions,
): string {
  return localize(key as unknown as TranslationKeys, {
    defaultValue: BROWSER_AGENT_I18N[key],
    ...options,
  });
}

export const ACTION_TYPE_LABEL_KEYS: Record<string, BrowserAgentI18nKey> = {
  navigate: 'com_ui_browser_agent_action_navigate',
  click: 'com_ui_browser_agent_action_click',
  type: 'com_ui_browser_agent_action_type',
  select: 'com_ui_browser_agent_action_select',
  scroll: 'com_ui_browser_agent_action_scroll',
  wait: 'com_ui_browser_agent_action_wait',
  extractText: 'com_ui_browser_agent_action_extract_text',
  extractLinks: 'com_ui_browser_agent_action_extract_links',
  extractTables: 'com_ui_browser_agent_action_extract_tables',
  screenshot: 'com_ui_browser_agent_action_screenshot',
  goBack: 'com_ui_browser_agent_action_go_back',
  goForward: 'com_ui_browser_agent_action_go_forward',
  openTab: 'com_ui_browser_agent_action_open_tab',
  switchTab: 'com_ui_browser_agent_action_switch_tab',
  closeTab: 'com_ui_browser_agent_action_close_tab',
  listTabs: 'com_ui_browser_agent_action_list_tabs',
  fillForm: 'com_ui_browser_agent_action_fill_form',
};

export const RUN_STATUS_LABEL_KEYS: Record<string, BrowserAgentI18nKey> = {
  pending_approval: 'com_ui_browser_agent_status_pending_approval',
  approved: 'com_ui_browser_agent_status_approved',
  running: 'com_ui_browser_agent_status_running',
  completed: 'com_ui_browser_agent_status_completed',
  failed: 'com_ui_browser_agent_status_failed',
  cancelled: 'com_ui_browser_agent_status_cancelled',
  rejected: 'com_ui_browser_agent_status_rejected',
};

export const STEP_STATUS_LABEL_KEYS: Record<string, BrowserAgentI18nKey> = {
  pending: 'com_ui_browser_agent_step_pending',
  running: 'com_ui_browser_agent_step_running',
  completed: 'com_ui_browser_agent_step_completed',
  failed: 'com_ui_browser_agent_step_failed',
  cancelled: 'com_ui_browser_agent_step_cancelled',
};

export const ANNOUNCEMENT_LABEL_KEYS: Record<string, BrowserAgentI18nKey> = {
  pending_approval: 'com_ui_browser_agent_announcement_pending_approval',
  approved: 'com_ui_browser_agent_announcement_approved',
  rejected: 'com_ui_browser_agent_announcement_rejected',
  running: 'com_ui_browser_agent_announcement_running',
  completed: 'com_ui_browser_agent_announcement_completed',
  failed: 'com_ui_browser_agent_announcement_failed',
  cancelled: 'com_ui_browser_agent_announcement_cancelled',
};
