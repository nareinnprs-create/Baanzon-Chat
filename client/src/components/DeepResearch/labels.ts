import type { TOptions } from 'i18next';
import type { TranslationKeys } from '~/hooks/useLocalize';

/**
 * i18n key registry for the Deep Research flow. Every value is a
 * `com_ui_deep_research_*` key in `client/src/locales/en/translation.json`;
 * render them through `useLocalize()` as `localize(DEEP_RESEARCH_LABELS.name)`,
 * passing `{ name: value }` for keys whose copy contains a `{{name}}`
 * placeholder.
 *
 * Keeping the key literals here (rather than inline in each component) lets the
 * unused-i18n-keys check see them, and gives the feature one place to look up
 * the name of a label.
 */
export const DEEP_RESEARCH_LABELS = {
  featureTitle: 'com_ui_deep_research_feature_title',
  featureDescription: 'com_ui_deep_research_feature_description',
  topicLabel: 'com_ui_deep_research_topic_label',
  topicPlaceholder: 'com_ui_deep_research_topic_placeholder',
  generatePlan: 'com_ui_deep_research_generate_plan',
  planning: 'com_ui_deep_research_planning',
  planHeading: 'com_ui_deep_research_plan_heading',
  planDescription: 'com_ui_deep_research_plan_description',
  planTopicLabel: 'com_ui_deep_research_plan_topic_label',
  runPlan: 'com_ui_deep_research_run_plan',
  planEmptyTitle: 'com_ui_deep_research_plan_empty_title',
  planEmptyDescription: 'com_ui_deep_research_plan_empty_description',
  addStep: 'com_ui_deep_research_add_step',
  removeStep: 'com_ui_deep_research_remove_step',
  moveStepUp: 'com_ui_deep_research_move_step_up',
  moveStepDown: 'com_ui_deep_research_move_step_down',
  stepTitleLabel: 'com_ui_deep_research_step_title_label',
  stepTitlePlaceholder: 'com_ui_deep_research_step_title_placeholder',
  stepTitleRequired: 'com_ui_deep_research_step_title_required',
  planInvalid: 'com_ui_deep_research_plan_invalid',
  progressHeading: 'com_ui_deep_research_progress_heading',
  progressSummary: 'com_ui_deep_research_progress_summary',
  stepStatusPending: 'com_ui_deep_research_step_status_pending',
  stepStatusRunning: 'com_ui_deep_research_step_status_running',
  stepStatusPaused: 'com_ui_deep_research_step_status_paused',
  stepStatusCompleted: 'com_ui_deep_research_step_status_completed',
  stepStatusFailed: 'com_ui_deep_research_step_status_failed',
  stepStatusSkipped: 'com_ui_deep_research_step_status_skipped',
  pause: 'com_ui_deep_research_pause',
  resume: 'com_ui_deep_research_resume',
  cancel: 'com_ui_deep_research_cancel',
  runningAnnouncement: 'com_ui_deep_research_running_announcement',
  pausedAnnouncement: 'com_ui_deep_research_paused_announcement',
  completedAnnouncement: 'com_ui_deep_research_completed_announcement',
  cancelledAnnouncement: 'com_ui_deep_research_cancelled_announcement',
  failedAnnouncement: 'com_ui_deep_research_failed_announcement',
  reportHeading: 'com_ui_deep_research_report_heading',
  reportSummary: 'com_ui_deep_research_report_summary',
  reportSources: 'com_ui_deep_research_report_sources',
  reportCitationPlaceholder: 'com_ui_deep_research_report_citation_placeholder',
  reportEmpty: 'com_ui_deep_research_report_empty',
  copyReport: 'com_ui_deep_research_copy_report',
  copiedReport: 'com_ui_deep_research_copied_report',
  exportPdf: 'com_ui_deep_research_export_pdf',
  askReport: 'com_ui_deep_research_ask_report',
  askAction: 'com_ui_deep_research_ask_action',
  asking: 'com_ui_deep_research_asking',
  askPlaceholder: 'com_ui_deep_research_ask_placeholder',
  askFailed: 'com_ui_deep_research_ask_failed',
  retry: 'com_ui_deep_research_retry',
  startOver: 'com_ui_deep_research_start_over',
  failureTitle: 'com_ui_deep_research_failure_title',
  failureDescription: 'com_ui_deep_research_failure_description',
  cancelledTitle: 'com_ui_deep_research_cancelled_title',
  cancelledDescription: 'com_ui_deep_research_cancelled_description',
  noStepsError: 'com_ui_deep_research_no_steps_error',
  noPlanError: 'com_ui_deep_research_no_plan_error',
  unavailableError: 'com_ui_deep_research_unavailable_error',
  // Added with the U15/P3 workspace UX. English fallbacks keep the flow usable
  // until the locale files pick these keys up.
  newResearch: 'com_ui_deep_research_new_research',
  askFollowUp: 'com_ui_deep_research_ask_follow_up',
  regeneratePlan: 'com_ui_deep_research_regenerate_plan',
  stepQueryLabel: 'com_ui_deep_research_step_query_label',
  stepQueryPlaceholder: 'com_ui_deep_research_step_query_placeholder',
  validationSummary: 'com_ui_deep_research_validation_summary',
  phaseSearch: 'com_ui_deep_research_phase_search',
  phaseSynthesis: 'com_ui_deep_research_phase_synthesis',
  synthesisAnnouncement: 'com_ui_deep_research_synthesis_announcement',
  retryStep: 'com_ui_deep_research_retry_step',
  reportOutline: 'com_ui_deep_research_report_outline',
  exportMarkdown: 'com_ui_deep_research_export_markdown',
  exportJson: 'com_ui_deep_research_export_json',
  citationIssues: 'com_ui_deep_research_citation_issues',
  strictCitations: 'com_ui_deep_research_strict_citations',
  strictCitationsOn: 'com_ui_deep_research_strict_citations_on',
  strictCitationsOff: 'com_ui_deep_research_strict_citations_off',
  strictBlocked: 'com_ui_deep_research_strict_blocked',
  resumeRun: 'com_ui_deep_research_resume_run',
} as const;

export type DeepResearchLabelKey = keyof typeof DEEP_RESEARCH_LABELS;

/** English fallbacks for keys not yet present in every locale file. */
export const DEEP_RESEARCH_FALLBACKS: Partial<Record<DeepResearchLabelKey, string>> = {
  newResearch: 'New research',
  askFollowUp: 'Ask follow-up',
  regeneratePlan: 'Regenerate plan',
  stepQueryLabel: 'Step query',
  stepQueryPlaceholder: 'What should this step find out?',
  validationSummary: '{{count}} step(s) still need a title.',
  phaseSearch: 'Search',
  phaseSynthesis: 'Synthesis',
  synthesisAnnouncement: 'All steps complete. Synthesizing the report.',
  retryStep: 'Retry step',
  reportOutline: 'Outline',
  exportMarkdown: 'Export Markdown',
  exportJson: 'Export JSON',
  citationIssues: '{{count}} citation issue(s) detected. Review sources before sharing.',
  strictCitations: 'Strict citations',
  strictCitationsOn: 'Strict citations: on',
  strictCitationsOff: 'Strict citations: off',
  strictBlocked: 'Export blocked: {{count}} citation issue(s) must be resolved before export.',
  resumeRun: 'Resume run',
};

type Localize = (key: TranslationKeys, options?: TOptions) => string;

/** Localizes a Deep Research label, falling back to English for new keys. */
export function localizeDeepResearch(
  localize: Localize,
  key: DeepResearchLabelKey,
  options?: TOptions,
): string {
  const fallback = DEEP_RESEARCH_FALLBACKS[key];
  const translationKey = DEEP_RESEARCH_LABELS[key] as unknown as TranslationKeys;
  return localize(
    translationKey,
    fallback != null ? { defaultValue: fallback, ...options } : options,
  );
}

export const RESEARCH_TEMPLATE_IDS = ['market', 'competitor', 'academic', 'policy'] as const;

export const RESEARCH_TEMPLATE_LABEL_KEYS: Record<string, TranslationKeys> = {
  market: 'com_ui_research_template_market',
  competitor: 'com_ui_research_template_competitor',
  academic: 'com_ui_research_template_academic',
  policy: 'com_ui_research_template_policy',
};

export const RESEARCH_SCOPE_REGION_LABEL_KEYS: Record<string, TranslationKeys> = {
  global: 'com_ui_deep_research_scope_region_global',
  IN: 'com_ui_deep_research_scope_region_in',
  US: 'com_ui_deep_research_scope_region_us',
  EU: 'com_ui_deep_research_scope_region_eu',
};

export const RESEARCH_SCOPE_DATE_LABEL_KEYS: Record<string, TranslationKeys> = {
  any: 'com_ui_deep_research_scope_date_any',
  year: 'com_ui_deep_research_scope_date_year',
  month: 'com_ui_deep_research_scope_date_month',
};

export const RESEARCH_SCOPE_DEPTH_LABEL_KEYS: Record<string, TranslationKeys> = {
  quick: 'com_ui_deep_research_scope_depth_quick',
  standard: 'com_ui_deep_research_scope_depth_standard',
  deep: 'com_ui_deep_research_scope_depth_deep',
};

export const RESEARCH_SCOPE_LANGUAGE_LABEL_KEYS: Record<string, TranslationKeys> = {
  en: 'com_ui_deep_research_scope_language_en',
  hi: 'com_ui_deep_research_scope_language_hi',
};
