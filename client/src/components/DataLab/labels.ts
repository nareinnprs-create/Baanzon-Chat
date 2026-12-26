import type { TranslationKeys } from '~/hooks';
import type { FilterOperator } from './types';

/**
 * i18n key registry for Data Lab. Every value is a `com_ui_data_lab_*` key in
 * `client/src/locales/en/translation.json`; render them through `useLocalize()`
 * as `localize(DATA_LAB_LABELS.name)`, passing `{ 0: value }` for keys whose
 * copy contains a `{{0}}` placeholder.
 *
 * Keeping the key literals here (rather than inline in each component) lets the
 * unused-i18n-keys check see them, and gives the feature one place to look up
 * the name of a label.
 */

/** Keys added for the UX pass that await their English entries in translation.json. */
function pendingLabel(key: string): TranslationKeys {
  return key as TranslationKeys;
}

export const DATA_LAB_LABELS = {
  title: 'com_ui_data_lab_title',
  description: 'com_ui_data_lab_description',
  loading: 'com_ui_data_lab_loading',
  retry: 'com_ui_data_lab_retry',
  emptyTitle: 'com_ui_data_lab_empty_title',
  emptyDescription: 'com_ui_data_lab_empty_description',
  failureTitle: 'com_ui_data_lab_failure_title',
  failureDescription: 'com_ui_data_lab_failure_description',
  chartSectionTitle: 'com_ui_data_lab_chart_section_title',
  tableSectionTitle: 'com_ui_data_lab_table_section_title',
  chartLine: 'com_ui_data_lab_chart_line',
  chartBar: 'com_ui_data_lab_chart_bar',
  chartPie: 'com_ui_data_lab_chart_pie',
  chartNoData: 'com_ui_data_lab_chart_no_data',
  chartLegend: 'com_ui_data_lab_chart_legend',
  chartAria: 'com_ui_data_lab_chart_aria',
  chartDescription: 'com_ui_data_lab_chart_description',
  actions: 'com_ui_data_lab_actions',
  describe: 'com_ui_data_lab_describe',
  describeTitle: 'com_ui_data_lab_describe_title',
  statColumn: 'com_ui_data_lab_stat_column',
  statType: 'com_ui_data_lab_stat_type',
  statCount: 'com_ui_data_lab_stat_count',
  statMissing: 'com_ui_data_lab_stat_missing',
  statUnique: 'com_ui_data_lab_stat_unique',
  statMin: 'com_ui_data_lab_stat_min',
  statMax: 'com_ui_data_lab_stat_max',
  statMean: 'com_ui_data_lab_stat_mean',
  statSum: 'com_ui_data_lab_stat_sum',
  filterColumn: 'com_ui_data_lab_filter_column',
  filterOperator: 'com_ui_data_lab_filter_operator',
  filterValue: 'com_ui_data_lab_filter_value',
  filterAdd: 'com_ui_data_lab_filter_add',
  filterClear: 'com_ui_data_lab_filter_clear',
  filterRemove: 'com_ui_data_lab_filter_remove',
  filterEmpty: 'com_ui_data_lab_filter_empty',
  operatorContains: 'com_ui_data_lab_operator_contains',
  operatorEquals: 'com_ui_data_lab_operator_equals',
  operatorGreaterThan: 'com_ui_data_lab_operator_greater_than',
  operatorLessThan: 'com_ui_data_lab_operator_less_than',
  deriveColumn: 'com_ui_data_lab_derive_column',
  deriveMode: 'com_ui_data_lab_derive_mode',
  deriveAdd: 'com_ui_data_lab_derive_add',
  modeCumulative: 'com_ui_data_lab_mode_cumulative',
  modePercent: 'com_ui_data_lab_mode_percent',
  tableCaption: 'com_ui_data_lab_table_caption',
  tableEmpty: 'com_ui_data_lab_table_empty',
  summaryRows: 'com_ui_data_lab_summary_rows',
  sortBy: 'com_ui_data_lab_sort_by',
  typeNumber: 'com_ui_data_lab_type_number',
  typeDate: 'com_ui_data_lab_type_date',
  typeString: 'com_ui_data_lab_type_string',
  exportXlsx: 'com_ui_data_lab_export_xlsx',
  saveView: 'com_ui_data_lab_save_view',
  savedViews: 'com_ui_data_lab_saved_views',
  saveViewName: 'com_ui_data_lab_save_view_name',
  save: 'com_ui_data_lab_save',
  deleteView: 'com_ui_data_lab_delete_view',
  deleteViewFailed: 'com_ui_data_lab_delete_view_failed',
  noSavedViews: 'com_ui_data_lab_no_saved_views',
  askData: 'com_ui_data_lab_ask_data',
  askApply: 'com_ui_data_lab_ask_apply',
  askFailed: 'com_ui_data_lab_ask_failed',
  importFile: 'com_ui_data_lab_import',
  importFailed: 'com_ui_data_lab_import_failed',
  importDropzoneLabel: pendingLabel('com_ui_data_lab_import_dropzone_label'),
  importDropzoneTitle: pendingLabel('com_ui_data_lab_import_dropzone_title'),
  importDropzoneHint: pendingLabel('com_ui_data_lab_import_dropzone_hint'),
  importBrowse: pendingLabel('com_ui_data_lab_import_browse'),
  importing: pendingLabel('com_ui_data_lab_importing'),
  savedViewsLoading: pendingLabel('com_ui_data_lab_saved_views_loading'),
  savedViewsLoadFailed: pendingLabel('com_ui_data_lab_saved_views_load_failed'),
  savedViewsEmptyHint: pendingLabel('com_ui_data_lab_saved_views_empty_hint'),
  saveDialogTitle: pendingLabel('com_ui_data_lab_save_dialog_title'),
  saveViewNameRequired: pendingLabel('com_ui_data_lab_save_view_name_required'),
  saveViewNameTooLong: pendingLabel('com_ui_data_lab_save_view_name_too_long'),
  saveViewFailed: pendingLabel('com_ui_data_lab_save_view_failed'),
  cancel: pendingLabel('com_ui_data_lab_cancel'),
  close: pendingLabel('com_ui_data_lab_close'),
  dismiss: pendingLabel('com_ui_data_lab_dismiss'),
  chartAxisX: pendingLabel('com_ui_data_lab_chart_axis_x'),
  chartSeries: pendingLabel('com_ui_data_lab_chart_series'),
  chartSeriesAll: pendingLabel('com_ui_data_lab_chart_series_all'),
  chartValue: pendingLabel('com_ui_data_lab_chart_value'),
  exportCsv: pendingLabel('com_ui_data_lab_export_csv'),
  exportChart: pendingLabel('com_ui_data_lab_export_chart'),
  tableSummary: pendingLabel('com_ui_data_lab_table_summary'),
  resizeColumn: pendingLabel('com_ui_data_lab_resize_column'),
  activeFilters: pendingLabel('com_ui_data_lab_active_filters'),
  exportAnalysis: pendingLabel('com_ui_data_lab_export_analysis'),
  shareView: pendingLabel('com_ui_data_lab_share_view'),
  shareViewFailed: pendingLabel('com_ui_data_lab_share_view_failed'),
  shareLinkCopied: pendingLabel('com_ui_data_lab_share_link_copied'),
} as const;

export type DataLabLabelKey = keyof typeof DATA_LAB_LABELS;

/** Maps each filter operator to the label key that names it. */
export const DATA_LAB_FILTER_OPERATOR_LABELS: Record<FilterOperator, DataLabLabelKey> = {
  contains: 'operatorContains',
  equals: 'operatorEquals',
  greaterThan: 'operatorGreaterThan',
  lessThan: 'operatorLessThan',
};
