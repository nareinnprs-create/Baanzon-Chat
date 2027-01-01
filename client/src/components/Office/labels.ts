import { useCallback } from 'react';
import type { TOptions } from 'i18next';
import type { TranslationKeys } from '~/hooks';
import { useLocalize } from '~/hooks';
import messages from './i18n.json';

export const OFFICE_MESSAGES: Record<string, string> = messages;

export const OFFICE_LABELS = {
  title: 'com_ui_office_title',
  description: 'com_ui_office_description',
  tabDocs: 'com_ui_office_tab_docs',
  tabSlides: 'com_ui_office_tab_slides',
  tabSheets: 'com_ui_office_tab_sheets',
  documents: 'com_ui_office_documents',
  mobileDocuments: 'com_ui_office_mobile_documents',
  newDocument: 'com_ui_office_new_document',
  emptyTitle: 'com_ui_office_empty_title',
  emptyDescription: 'com_ui_office_empty_description',
  createFirst: 'com_ui_office_create_first',
  noSelection: 'com_ui_office_no_selection',
  noSelectionDescription: 'com_ui_office_no_selection_description',
  titleLabel: 'com_ui_office_title_label',
  titlePlaceholder: 'com_ui_office_title_placeholder',
  duplicate: 'com_ui_office_duplicate',
  delete: 'com_ui_office_delete',
  saved: 'com_ui_office_saved',
  saving: 'com_ui_office_saving',
  unsaved: 'com_ui_office_unsaved',
  saveFailed: 'com_ui_office_save_failed',
  exportDocx: 'com_ui_office_export_docx',
  exportPptx: 'com_ui_office_export_pptx',
  exportXlsx: 'com_ui_office_export_xlsx',
  exportPdf: 'com_ui_office_export_pdf',
  exporting: 'com_ui_office_exporting',
  exportFailed: 'com_ui_office_export_failed',
  aiAssist: 'com_ui_office_ai_assist',
  aiPromptLabel: 'com_ui_office_ai_prompt_label',
  aiPromptPlaceholder: 'com_ui_office_ai_prompt_placeholder',
  aiActionLabel: 'com_ui_office_ai_action_label',
  aiActionGenerate: 'com_ui_office_ai_action_generate',
  aiActionRewrite: 'com_ui_office_ai_action_rewrite',
  aiApply: 'com_ui_office_ai_apply',
  aiBusy: 'com_ui_office_ai_busy',
  aiSuccess: 'com_ui_office_ai_success',
  aiFallback: 'com_ui_office_ai_fallback',
  aiFailed: 'com_ui_office_ai_failed',
  aiClose: 'com_ui_office_ai_close',
  docsAddBlock: 'com_ui_office_docs_add_block',
  blockHeading: 'com_ui_office_block_heading',
  blockParagraph: 'com_ui_office_block_paragraph',
  blockList: 'com_ui_office_block_list',
  blockCode: 'com_ui_office_block_code',
  blockTable: 'com_ui_office_block_table',
  blockImage: 'com_ui_office_block_image',
  blockLink: 'com_ui_office_block_link',
  blockTypeLabel: 'com_ui_office_block_type_label',
  blockLabel: 'com_ui_office_block_label',
  blockTextLabel: 'com_ui_office_block_text_label',
  blockHeadingTextLabel: 'com_ui_office_block_heading_text_label',
  blockLevelLabel: 'com_ui_office_block_level_label',
  blockOrderedLabel: 'com_ui_office_block_ordered_label',
  blockItemsLabel: 'com_ui_office_block_items_label',
  blockLanguageLabel: 'com_ui_office_block_language_label',
  blockCodeLabel: 'com_ui_office_block_code_label',
  blockUrlLabel: 'com_ui_office_block_url_label',
  blockUrlPlaceholder: 'com_ui_office_block_url_placeholder',
  blockImageUrlPlaceholder: 'com_ui_office_block_image_url_placeholder',
  blockAltLabel: 'com_ui_office_block_alt_label',
  blockCaptionLabel: 'com_ui_office_block_caption_label',
  blockLinkTextLabel: 'com_ui_office_block_link_text_label',
  tableAddRow: 'com_ui_office_table_add_row',
  tableAddColumn: 'com_ui_office_table_add_column',
  tableRemoveRow: 'com_ui_office_table_remove_row',
  tableRemoveColumn: 'com_ui_office_table_remove_column',
  tableCellLabel: 'com_ui_office_table_cell_label',
  tableHeaderNote: 'com_ui_office_table_header_note',
  moveUp: 'com_ui_office_move_up',
  moveDown: 'com_ui_office_move_down',
  remove: 'com_ui_office_remove',
  blockDuplicate: 'com_ui_office_block_duplicate',
  docsEmpty: 'com_ui_office_docs_empty',
  markdownHint: 'com_ui_office_markdown_hint',
  slidesAdd: 'com_ui_office_slides_add',
  slideLabel: 'com_ui_office_slide_label',
  slideLayoutLabel: 'com_ui_office_slide_layout_label',
  slideLayoutTitle: 'com_ui_office_slide_layout_title',
  slideLayoutBullets: 'com_ui_office_slide_layout_bullets',
  slideLayoutSection: 'com_ui_office_slide_layout_section',
  slideLayoutImage: 'com_ui_office_slide_layout_image',
  slideTitleLabel: 'com_ui_office_slide_title_label',
  slideBulletsLabel: 'com_ui_office_slide_bullets_label',
  slideNotesLabel: 'com_ui_office_slide_notes_label',
  slideImageUrlLabel: 'com_ui_office_slide_image_url_label',
  slideImageAltLabel: 'com_ui_office_slide_image_alt_label',
  slidePreviewLabel: 'com_ui_office_slide_preview_label',
  slideMoveUp: 'com_ui_office_slide_move_up',
  slideMoveDown: 'com_ui_office_slide_move_down',
  slideDuplicate: 'com_ui_office_slide_duplicate',
  slideDelete: 'com_ui_office_slide_delete',
  slidesEmpty: 'com_ui_office_slides_empty',
  sheetAddRow: 'com_ui_office_sheet_add_row',
  sheetAddColumn: 'com_ui_office_sheet_add_column',
  sheetColumnLabel: 'com_ui_office_sheet_column_label',
  sheetCellLabel: 'com_ui_office_sheet_cell_label',
  sheetRowLabel: 'com_ui_office_sheet_row_label',
  sheetFormulaHint: 'com_ui_office_sheet_formula_hint',
  sheetPasteHint: 'com_ui_office_sheet_paste_hint',
  sheetEmpty: 'com_ui_office_sheet_empty',
  sheetActiveCell: 'com_ui_office_sheet_active_cell',
  aiResult: 'com_ui_office_ai_result',
  loading: 'com_ui_office_loading',
  retry: 'com_ui_office_retry',
  listFailed: 'com_ui_office_list_failed',
  openFailed: 'com_ui_office_open_failed',
  createFailed: 'com_ui_office_create_failed',
  duplicateFailed: 'com_ui_office_duplicate_failed',
  deleteFailed: 'com_ui_office_delete_failed',
  saveRetry: 'com_ui_office_save_retry',
  updated: 'com_ui_office_updated',
  docUntitled: 'com_ui_office_doc_untitled',
  slidesUntitled: 'com_ui_office_slides_untitled',
  sheetUntitled: 'com_ui_office_sheet_untitled',
  printTitle: 'com_ui_office_print_title',
  printPage: 'com_ui_office_print_page',
  blockPreviewAlt: 'com_ui_office_block_preview_alt',
  importFile: 'com_ui_office_import_file',
  importing: 'com_ui_office_importing',
  importFailed: 'com_ui_office_import_failed',
  saveConflict: 'com_ui_office_save_conflict',
  comments: 'com_ui_office_comments',
  commentsEmpty: 'com_ui_office_comments_empty',
  commentInputLabel: 'com_ui_office_comment_input_label',
  commentPlaceholder: 'com_ui_office_comment_placeholder',
  commentSubmit: 'com_ui_office_comment_submit',
  commentSubmitting: 'com_ui_office_comment_submitting',
  commentFailed: 'com_ui_office_comment_failed',
  commentEdit: 'com_ui_office_comment_edit',
  commentDelete: 'com_ui_office_comment_delete',
  commentSave: 'com_ui_office_comment_save',
  commentCancel: 'com_ui_office_comment_cancel',
  commentUpdateFailed: 'com_ui_office_comment_update_failed',
  limitsHelp: 'com_ui_office_limits_help',
  importTooLarge: 'com_ui_office_import_too_large',
  exportTooLarge: 'com_ui_office_export_too_large',
} as const;

export type OfficeLabelKey = (typeof OFFICE_LABELS)[keyof typeof OFFICE_LABELS];

function interpolate(template: string, options?: TOptions): string {
  if (!options) {
    return template;
  }
  const values = options as Record<string, unknown>;
  return template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (match, token: string) => {
    const value = values[token];
    return value == null ? match : String(value);
  });
}

/**
 * Localizes Office copy through the app translator and falls back to the
 * feature's bundled `i18n.json` when the key has not been promoted into the
 * global locale bundle yet. Once promoted, translations win automatically.
 */
export function useOfficeLocalize(): (key: OfficeLabelKey, options?: TOptions) => string {
  const localize = useLocalize();
  return useCallback(
    (key: OfficeLabelKey, options?: TOptions) => {
      const translated = localize(key as TranslationKeys, options);
      if (translated === key) {
        return interpolate(OFFICE_MESSAGES[key] ?? key, options);
      }
      return translated;
    },
    [localize],
  );
}
