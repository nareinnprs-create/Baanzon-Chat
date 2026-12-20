import type { TranslationKeys } from '~/hooks';

/**
 * i18n key registry for the Canvas workspace. Every value is a
 * `com_ui_canvas_*` key in `client/src/locales/en/translation.json`; render
 * them through `useLocalize()` as `localize(CANVAS_LABELS.loading)`, passing
 * `{ index: 1 }` (or the token named in the key's copy) for keys whose text
 * contains a `{{token}}` placeholder.
 *
 * Keeping the key literals here (rather than inline in each component) lets the
 * unused-i18n-keys check see them, and gives the feature one place to look up
 * the name of a label.
 */

/** New keys pending their translation.json entries; keeps `useLocalize` typed. */
const pendingLabel = (key: string) => key as TranslationKeys;

export const CANVAS_LABELS = {
  /** The nav link already owns the feature's name; one key, two surfaces. */
  featureTitle: 'com_ui_canvas_title',
  featureDescription: 'com_ui_canvas_description',
  loading: 'com_ui_canvas_loading',
  emptyTitle: 'com_ui_canvas_empty_title',
  emptyDescription: 'com_ui_canvas_empty_description',
  addFirstBlock: 'com_ui_canvas_add_first_block',
  addBlock: 'com_ui_canvas_add_block',
  removeBlock: 'com_ui_canvas_remove_block',
  moveBlockUp: 'com_ui_canvas_move_block_up',
  moveBlockDown: 'com_ui_canvas_move_block_down',
  titleLabel: 'com_ui_canvas_title_label',
  titlePlaceholder: 'com_ui_canvas_title_placeholder',
  blockLabel: 'com_ui_canvas_block_label',
  editorLabel: 'com_ui_canvas_editor_label',
  aiEdit: 'com_ui_canvas_ai_edit',
  aiEditInstructionLabel: 'com_ui_canvas_ai_edit_instruction_label',
  aiEditInstructionPlaceholder: 'com_ui_canvas_ai_edit_instruction_placeholder',
  aiEditApply: 'com_ui_canvas_ai_edit_apply',
  aiEditCancel: 'com_ui_canvas_ai_edit_cancel',
  aiEditBusy: 'com_ui_canvas_ai_edit_busy',
  aiEditSuccess: 'com_ui_canvas_ai_edit_success',
  aiEditFailure: 'com_ui_canvas_ai_edit_failure',
  selectionAnnouncement: 'com_ui_canvas_selection_announcement',
  undo: 'com_ui_canvas_undo',
  redo: 'com_ui_canvas_redo',
  createVersion: 'com_ui_canvas_create_version',
  versionLabel: 'com_ui_canvas_version_label',
  previewTab: 'com_ui_canvas_preview_tab',
  commentsTab: 'com_ui_canvas_comments_tab',
  versionsTab: 'com_ui_canvas_versions_tab',
  sidePanelLabel: 'com_ui_canvas_side_panel',
  previewHeading: 'com_ui_canvas_preview_heading',
  previewEmpty: 'com_ui_canvas_preview_empty',
  commentsHeading: 'com_ui_canvas_comments_heading',
  commentsEmptyTitle: 'com_ui_canvas_comments_empty_title',
  commentsEmptyDescription: 'com_ui_canvas_comments_empty_description',
  commentComposerLabel: 'com_ui_canvas_comment_composer_label',
  commentComposerPlaceholder: 'com_ui_canvas_comment_composer_placeholder',
  addComment: 'com_ui_canvas_add_comment',
  commentAnchored: 'com_ui_canvas_comment_anchored',
  commentNoAnchor: 'com_ui_canvas_comment_no_anchor',
  resolveComment: 'com_ui_canvas_resolve_comment',
  reopenComment: 'com_ui_canvas_reopen_comment',
  deleteComment: 'com_ui_canvas_delete_comment',
  commentAuthorYou: 'com_ui_canvas_comment_author_you',
  commentResolved: 'com_ui_canvas_comment_resolved',
  commentsUnresolvedCount: 'com_ui_canvas_comments_unresolved_count',
  versionsHeading: 'com_ui_canvas_versions_heading',
  versionsEmptyTitle: 'com_ui_canvas_versions_empty_title',
  versionsEmptyDescription: 'com_ui_canvas_versions_empty_description',
  restoreVersion: 'com_ui_canvas_restore_version',
  deleteVersion: 'com_ui_canvas_delete_version',
  versionCurrent: 'com_ui_canvas_version_current',
  versionCreatedAt: 'com_ui_canvas_version_created_at',
  versionDiffUnchanged: 'com_ui_canvas_version_diff_unchanged',
  versionDiffSummary: 'com_ui_canvas_version_diff_summary',
  commentAdded: 'com_ui_canvas_comment_added',
  versionCreated: 'com_ui_canvas_version_created',
  versionRestored: 'com_ui_canvas_version_restored',
  blockRemoved: 'com_ui_canvas_block_removed',
  failureTitle: 'com_ui_canvas_failure_title',
  failureDescription: 'com_ui_canvas_failure_description',
  retry: 'com_ui_canvas_retry',
  splitResize: 'com_ui_canvas_split_resize',
  leftPane: 'com_ui_canvas_left_pane',
  rightPane: 'com_ui_canvas_right_pane',
  unsavedChanges: pendingLabel('com_ui_canvas_unsaved_changes'),
  savedStatus: pendingLabel('com_ui_canvas_saved_status'),
  exportDocument: pendingLabel('com_ui_canvas_export'),
  exported: pendingLabel('com_ui_canvas_exported'),
  shareDocument: pendingLabel('com_ui_canvas_share'),
  shareCopied: pendingLabel('com_ui_canvas_share_copied'),
  shareFailed: pendingLabel('com_ui_canvas_share_failed'),
  showPanel: pendingLabel('com_ui_canvas_show_panel'),
  hidePanel: pendingLabel('com_ui_canvas_hide_panel'),
  enterFullscreen: 'com_ui_enter_full_screen',
  exitFullscreen: 'com_ui_exit_full_screen',
  aiEditSelection: pendingLabel('com_ui_canvas_ai_edit_selection'),
  aiEditQuickShorter: pendingLabel('com_ui_canvas_ai_quick_shorter'),
  aiEditQuickGrammar: pendingLabel('com_ui_canvas_ai_quick_grammar'),
  aiEditQuickFormal: pendingLabel('com_ui_canvas_ai_quick_formal'),
  commentSelection: pendingLabel('com_ui_canvas_comment_selection'),
  compareVersion: pendingLabel('com_ui_canvas_compare_version'),
  hideComparison: pendingLabel('com_ui_canvas_hide_comparison'),
  versionCompareHeading: pendingLabel('com_ui_canvas_version_compare_heading'),
  versionTitleChanged: pendingLabel('com_ui_canvas_version_title_changed'),
  versionBlockAdded: pendingLabel('com_ui_canvas_version_block_added'),
  versionBlockRemoved: pendingLabel('com_ui_canvas_version_block_removed'),
  versionBlockChanged: pendingLabel('com_ui_canvas_version_block_changed'),
  versionCompareEmpty: pendingLabel('com_ui_canvas_version_compare_empty'),
  commentsFilterLabel: pendingLabel('com_ui_canvas_comments_filter'),
  commentsFilterAll: pendingLabel('com_ui_canvas_comments_filter_all'),
  commentsFilterOpen: pendingLabel('com_ui_canvas_comments_filter_open'),
  commentsFilterResolved: pendingLabel('com_ui_canvas_comments_filter_resolved'),
  commentsFilterEmpty: pendingLabel('com_ui_canvas_comments_filter_empty'),
  commentShortcutHint: pendingLabel('com_ui_canvas_comment_shortcut_hint'),
} as const;

/** The `com_ui_canvas_*` key strings themselves: what `useLocalize()` takes. */
export type CanvasLabelKey = (typeof CANVAS_LABELS)[keyof typeof CANVAS_LABELS];
