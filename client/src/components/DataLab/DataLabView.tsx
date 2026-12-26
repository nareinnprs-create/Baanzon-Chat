import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAtom } from 'jotai';
import { dataService } from 'librechat-data-provider';
import { Alert, Button, Dropdown, useMediaQuery } from '@librechat/client';
import { ChartBar, ChartLine, ChartPie, Download, Save, Table2, X } from 'lucide-react';
import type {
  DataLabDashboardPayload,
  DataLabDashboardSummary,
  DataLabShareMode,
} from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ChartKind, DataColumnType, DataRow, DataTable, DerivedSeries } from './types';
import type { ChartInstance } from './charts/echarts';
import {
  aggregateByCategory,
  applyFilters,
  describeTable,
  deriveValues,
  formatCell,
  getNumericColumns,
  pickXColumn,
  sortRows,
  buildAnalysisRows,
  ANALYSIS_CSV_HEADER,
} from './analysis';
import {
  dataLabChartKindAtom,
  dataLabDerivedSeriesAtom,
  dataLabFiltersAtom,
  dataLabSortAtom,
} from './atoms';
import { DATA_LAB_LABELS, type DataLabLabelKey } from './labels';
import { WorkspaceShell } from '~/components/Workspace';
import AnalysisActions from './AnalysisActions';
import SavedViewsPanel from './SavedViewsPanel';
import { coerceNumber, toText } from './parse';
import DataImportZone from './DataImportZone';
import SaveViewDialog from './SaveViewDialog';
import { downloadXlsx } from './exportXlsx';
import { tokenColor } from './charts/theme';
import LineChart from './charts/LineChart';
import { downloadCsv } from './exportCsv';
import DataLabTable from './DataLabTable';
import BarChart from './charts/BarChart';
import PieChart from './charts/PieChart';
import PythonPanel from './PythonPanel';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type RemoteState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: DataTable }
  | { status: 'error'; error?: string };

export interface DataLabInitialView {
  name?: string;
  table: DataTable;
  filters: DataLabDashboardPayload['filters'];
  derived: DerivedSeries[];
  chartKind: ChartKind;
}

export interface DataLabViewProps {
  /** Dataset supplied directly by the host. Keep the reference stable / memoized. */
  dataset?: DataTable | null;
  /** A read-only saved/shared view to load on mount (table plus view state). */
  initialView?: DataLabInitialView | null;
  /** External loading flag; otherwise derived from the injected loader. */
  isLoading?: boolean;
  /** External failure message; otherwise derived from the injected loader. */
  error?: string | null;
  /** Retry handler for external loading/error. */
  onRetry?: () => void;
  /** Injected loader used when `dataset` is not supplied. Must be stable. */
  loadData?: () => Promise<DataTable>;
  title?: string;
  className?: string;
  /** File import handler supplied by the route; enables the dropzone and header import control. */
  onImportFile?: (file: File) => void | Promise<void>;
  /** Pasted text import handler supplied by the route. */
  onImportText?: (text: string) => void | Promise<void>;
  importError?: string | null;
  onDismissImportError?: () => void;
  /** True while a host-supplied import is in flight, for the loading copy. */
  importing?: boolean;
}

const CHART_TABS: Array<{ kind: ChartKind; labelKey: DataLabLabelKey; Icon: LucideIcon }> = [
  { kind: 'line', labelKey: 'chartLine', Icon: ChartLine },
  { kind: 'bar', labelKey: 'chartBar', Icon: ChartBar },
  { kind: 'pie', labelKey: 'chartPie', Icon: ChartPie },
];

const TYPE_LABELS: Record<DataColumnType, DataLabLabelKey> = {
  number: 'typeNumber',
  date: 'typeDate',
  string: 'typeString',
};

const STAT_HEADERS: DataLabLabelKey[] = [
  'statColumn',
  'statType',
  'statCount',
  'statMissing',
  'statUnique',
  'statMin',
  'statMax',
  'statMean',
  'statSum',
];

function formatStat(value: number | undefined): string {
  return value === undefined ? '' : formatCell(value, 'number');
}

/**
 * Composes parsing output into the Data Lab: a chart (line/bar/pie), a
 * spreadsheet-style table, saved views, and an analysis bar inside the shared
 * WorkspaceShell, across explicit loading, empty, success and failure states.
 * The dataset arrives through props or an injected `loadData`, so the view
 * carries no backend coupling.
 */
export default function DataLabView({
  dataset,
  initialView,
  isLoading,
  error,
  onRetry,
  loadData,
  title,
  className,
  onImportFile,
  onImportText,
  importError,
  onDismissImportError,
  importing = false,
}: DataLabViewProps) {
  const localize = useLocalize();
  const isMobile = useMediaQuery('(max-width: 1023px)');
  const [remote, setRemote] = useState<RemoteState>(() => ({
    status: loadData ? 'loading' : 'idle',
  }));
  const loadRef = useRef(loadData);
  const localizeRef = useRef(localize);
  const savedViewsRef = useRef<HTMLDivElement>(null);
  const chartInstanceRef = useRef<ChartInstance | null>(null);
  const [chartKind, setChartKind] = useAtom(dataLabChartKindAtom);
  const [sort, setSort] = useAtom(dataLabSortAtom);
  const [filters, setFilters] = useAtom(dataLabFiltersAtom);
  const [derived, setDerived] = useAtom(dataLabDerivedSeriesAtom);
  const [describeActive, setDescribeActive] = useState(false);
  const [savedTable, setSavedTable] = useState<DataTable | null>(null);
  const [sharedViewName, setSharedViewName] = useState<string | null>(null);
  const [savedView, setSavedView] = useState<{
    filters: DataLabDashboardPayload['filters'];
    derived: DerivedSeries[];
    chartKind: ChartKind;
  } | null>(null);
  const [dashboards, setDashboards] = useState<DataLabDashboardSummary[]>([]);
  const [dashboardsLoading, setDashboardsLoading] = useState(false);
  const [dashboardsError, setDashboardsError] = useState('');
  const [activeDashboardId, setActiveDashboardId] = useState<string | null>(null);
  const [saveName, setSaveName] = useState('');
  const [saveNameTouched, setSaveNameTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showSave, setShowSave] = useState(false);
  const [showDashboards, setShowDashboards] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [shareNotice, setShareNotice] = useState('');
  const [shareMode, setShareMode] = useState<DataLabShareMode>('live');
  const [askText, setAskText] = useState('');
  const [asking, setAsking] = useState(false);
  const [askExplanation, setAskExplanation] = useState('');
  const [xKey, setXKey] = useState<string | null>(null);
  const [seriesKey, setSeriesKey] = useState('');
  const [pieValueKey, setPieValueKey] = useState<string | null>(null);

  useEffect(() => {
    loadRef.current = loadData;
  }, [loadData]);

  useEffect(() => {
    localizeRef.current = localize;
  }, [localize]);

  const load = useCallback(async () => {
    const loader = loadRef.current;
    if (!loader) {
      return;
    }
    setRemote({ status: 'loading' });
    try {
      const data = await loader();
      setRemote({ status: 'success', data });
    } catch (caught) {
      setRemote({
        status: 'error',
        error:
          caught instanceof Error
            ? caught.message
            : localizeRef.current(DATA_LAB_LABELS.failureDescription),
      });
    }
  }, []);

  const usingRemote = dataset == null && loadData != null;

  useEffect(() => {
    if (usingRemote) {
      void load();
    }
  }, [usingRemote, load]);

  const table =
    savedTable ?? dataset ?? (usingRemote && remote.status === 'success' ? remote.data : null);
  const loading = isLoading ?? (usingRemote && remote.status === 'loading');
  const failure = error ?? (usingRemote && remote.status === 'error' ? remote.error : null);

  useEffect(() => {
    if (dataset != null) {
      setSavedTable(null);
      setSavedView(null);
      setActiveDashboardId(null);
      setSharedViewName(null);
    }
  }, [dataset]);

  useEffect(() => {
    if (table) {
      setSort(null);
      setFilters([]);
      setDerived([]);
      setDescribeActive(false);
      setXKey(null);
      setSeriesKey('');
      setPieValueKey(null);
    }
  }, [table, setSort, setFilters, setDerived]);

  /** A loaded saved view re-applies its filters and chart after the reset above. */
  useEffect(() => {
    if (savedView == null) {
      return;
    }
    setFilters((savedView.filters ?? []) as typeof filters);
    setDerived(savedView.derived ?? []);
    setChartKind(savedView.chartKind);
  }, [savedView, setFilters, setDerived, setChartKind]);

  /** A shared read-only view arrives from the route with its table and view state. */
  useEffect(() => {
    if (initialView == null) {
      return;
    }
    setSavedTable(initialView.table);
    setSavedView({
      filters: initialView.filters ?? [],
      derived: initialView.derived ?? [],
      chartKind: initialView.chartKind ?? 'line',
    });
    setSharedViewName(initialView.name ?? null);
    setActiveDashboardId(null);
  }, [initialView]);

  const loadDashboards = useCallback(async () => {
    setDashboardsLoading(true);
    setDashboardsError('');
    try {
      const result = await dataService.listDataLabDashboards();
      setDashboards(result.dashboards ?? []);
    } catch {
      setDashboardsError(localizeRef.current(DATA_LAB_LABELS.savedViewsLoadFailed));
    } finally {
      setDashboardsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboards();
  }, [loadDashboards]);

  const openDashboard = useCallback(
    async (id: string) => {
      try {
        const dashboard = await dataService.getDataLabDashboard(id);
        setSavedTable(dashboard.table as unknown as DataTable);
        setSavedView({
          filters: dashboard.filters,
          derived: (dashboard.derived ?? []) as DerivedSeries[],
          chartKind: (dashboard.chartKind as ChartKind) ?? 'line',
        });
        setActiveDashboardId(id);
        setSharedViewName(null);
        setShowDashboards(false);
      } catch {
        setSaveError(localize(DATA_LAB_LABELS.failureDescription));
      }
    },
    [localize],
  );

  const removeDashboard = useCallback(
    async (id: string) => {
      try {
        setSaveError('');
        await dataService.deleteDataLabDashboard(id);
        if (activeDashboardId === id) {
          setActiveDashboardId(null);
        }
        await loadDashboards();
      } catch {
        setSaveError(localize(DATA_LAB_LABELS.deleteViewFailed));
      }
    },
    [activeDashboardId, loadDashboards, localize],
  );

  const shareDashboard = useCallback(
    async (id: string) => {
      try {
        setSaveError('');
        setShareNotice('');
        const result = await dataService.shareDataLabDashboard(id, shareMode);
        const link = `${window.location.origin}/data-lab?share=${result.token}`;
        try {
          await navigator.clipboard?.writeText(link);
        } catch {
          /* Clipboard access can be blocked; the link still exists on the server. */
        }
        setShareNotice(localize(DATA_LAB_LABELS.shareLinkCopied));
        await loadDashboards();
      } catch {
        setSaveError(localize(DATA_LAB_LABELS.shareViewFailed));
      }
    },
    [loadDashboards, localize, shareMode],
  );

  const trimmedSaveName = saveName.trim();
  let saveNameError: string | null = null;
  if (trimmedSaveName === '') {
    if (saveNameTouched) {
      saveNameError = localize(DATA_LAB_LABELS.saveViewNameRequired);
    }
  } else if (saveName.length > 80) {
    saveNameError = localize(DATA_LAB_LABELS.saveViewNameTooLong);
  }

  const saveDashboard = useCallback(async () => {
    const name = saveName.trim();
    setSaveNameTouched(true);
    if (!table || name === '' || saveName.length > 80) {
      return;
    }
    setSaving(true);
    setSaveError('');
    try {
      const result = await dataService.saveDataLabDashboard({
        name,
        table: table as unknown as { columns: unknown[]; rows: unknown[] },
        filters: filters as unknown[],
        derived: derived as unknown[],
        chartKind,
      });
      setActiveDashboardId(result?.dashboard?.id ?? null);
      if (sharedViewName != null) {
        setSharedViewName(null);
        setShareNotice(localize(DATA_LAB_LABELS.sharedViewImported));
      }
      setSaveName('');
      setSaveNameTouched(false);
      setShowSave(false);
      await loadDashboards();
    } catch {
      setSaveError(localize(DATA_LAB_LABELS.saveViewFailed));
    } finally {
      setSaving(false);
    }
  }, [chartKind, derived, filters, loadDashboards, localize, saveName, sharedViewName, table]);

  /** Natural-language view change: validated spec comes back from the server. */
  const askData = useCallback(async () => {
    const question = askText.trim();
    if (!table || question === '' || asking) {
      return;
    }
    setAsking(true);
    setSaveError('');
    try {
      const result = await dataService.queryDataLab({
        query: question,
        columns: table.columns,
        sampleRows: table.rows.slice(0, 20),
      });
      setFilters(result.filters as unknown as typeof filters);
      setDerived((result.derived ?? []) as DerivedSeries[]);
      setSort(result.sort ?? null);
      if (result.chartKind != null) {
        setChartKind(result.chartKind);
      }
      setAskExplanation(result.explanation ?? '');
      setAskText('');
    } catch {
      setAskExplanation('');
      setSaveError(localize(DATA_LAB_LABELS.askFailed));
    } finally {
      setAsking(false);
    }
  }, [askText, asking, localize, setChartKind, setDerived, setFilters, setSort, table]);

  const xColumn = useMemo(() => {
    if (!table) {
      return undefined;
    }
    return table.columns.find((column) => column.key === xKey) ?? pickXColumn(table);
  }, [table, xKey]);
  const numericColumns = useMemo(() => (table ? getNumericColumns(table) : []), [table]);
  const pieValueColumn = useMemo(
    () => numericColumns.find((column) => column.key === pieValueKey) ?? numericColumns[0],
    [numericColumns, pieValueKey],
  );
  const filteredRows = useMemo(
    () => (table ? applyFilters(table.rows, filters) : []),
    [table, filters],
  );
  const rows = useMemo(
    () => (table ? sortRows(filteredRows, sort, table.columns) : []),
    [table, filteredRows, sort],
  );
  const derivedValues = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const item of derived) {
      map.set(item.key, deriveValues(rows, item.column, item.mode));
    }
    return map;
  }, [derived, rows]);

  const series = useMemo(() => {
    const selected =
      seriesKey !== ''
        ? numericColumns.filter((column) => column.key === seriesKey)
        : numericColumns.slice(0, 3);
    const base = selected.map((column) => ({
      key: column.key,
      label: column.label,
      value: (row: DataRow) => coerceNumber(row[column.key] ?? null) ?? 0,
    }));
    const extra = derived.map((item) => ({
      key: item.key,
      label: item.label,
      value: (_row: DataRow, index: number) => derivedValues.get(item.key)?.[index] ?? 0,
    }));
    return [...base, ...extra];
  }, [numericColumns, seriesKey, derived, derivedValues]);

  const xAccessor = useCallback(
    (row: DataRow) => (xColumn ? toText(row[xColumn.key] ?? null) : ''),
    [xColumn],
  );

  const pieRows = useMemo<DataRow[]>(() => {
    if (!table || !xColumn || !pieValueColumn) {
      return [];
    }
    return aggregateByCategory(rows, xColumn.key, pieValueColumn.key).map((item) => ({
      label: item.label,
      value: item.value,
    }));
  }, [table, rows, xColumn, pieValueColumn]);

  const stats = useMemo(
    () => (describeActive && table ? describeTable({ columns: table.columns, rows }) : []),
    [describeActive, table, rows],
  );

  const exportXlsx = useCallback(() => {
    if (!table) {
      return;
    }
    const header = [
      ...table.columns.map((column) => column.label),
      ...derived.map((item) => item.label),
    ];
    const body = rows.map((row, index) => [
      ...table.columns.map((column) => row[column.key] ?? ''),
      ...derived.map((item) => derivedValues.get(item.key)?.[index] ?? ''),
    ]);
    downloadXlsx(title || 'data-lab', header, body);
  }, [derived, derivedValues, rows, table, title]);

  const exportCsv = useCallback(() => {
    if (!table) {
      return;
    }
    const header = [
      ...table.columns.map((column) => column.label),
      ...derived.map((item) => item.label),
    ];
    const body = rows.map((row, index) => [
      ...table.columns.map((column) => row[column.key] ?? ''),
      ...derived.map((item) => derivedValues.get(item.key)?.[index] ?? ''),
    ]);
    downloadCsv(title || 'data-lab', header, body);
  }, [derived, derivedValues, rows, table, title]);

  const exportAnalysis = useCallback(() => {
    if (!table) {
      return;
    }
    const stats = describeTable({ columns: table.columns, rows });
    downloadCsv(`${title || 'data-lab'}-analysis`, ANALYSIS_CSV_HEADER, buildAnalysisRows(stats));
  }, [rows, table, title]);

  const handleChartInstance = useCallback((chart: ChartInstance | null) => {
    chartInstanceRef.current = chart;
  }, []);

  const exportChartPng = useCallback(() => {
    const chart = chartInstanceRef.current;
    if (!chart || typeof chart.getDataURL !== 'function') {
      return;
    }
    const background = tokenColor(document.documentElement, '--surface-primary');
    const url = chart.getDataURL({
      type: 'png',
      pixelRatio: 2,
      ...(background ? { backgroundColor: background } : {}),
    });
    if (!url) {
      return;
    }
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${(title || 'data-lab')
      .trim()
      .replace(/\s+/g, '-')
      .toLowerCase()}-${chartKind}.png`;
    anchor.click();
  }, [chartKind, title]);

  const handleRetry = useCallback(() => {
    if (onRetry) {
      onRetry();
    }
    if (usingRemote) {
      void load();
    }
  }, [onRetry, usingRemote, load]);

  const handleToggleSavedViews = useCallback(() => {
    void loadDashboards();
    if (isMobile) {
      setShowDashboards((open) => !open);
      return;
    }
    const container = savedViewsRef.current;
    const target = container?.querySelector<HTMLElement>('button');
    (target ?? container)?.focus();
  }, [isMobile, loadDashboards]);

  const renderSavedViews = (showHeading: boolean) => (
    <SavedViewsPanel
      dashboards={dashboards}
      loading={dashboardsLoading}
      error={dashboardsError}
      activeId={activeDashboardId}
      showHeading={showHeading}
      onOpen={openDashboard}
      onDelete={removeDashboard}
      onShare={shareDashboard}
      shareMode={shareMode}
      onShareModeChange={setShareMode}
      onRetry={() => void loadDashboards()}
    />
  );

  const chartTab = CHART_TABS.find((tab) => tab.kind === chartKind) ?? CHART_TABS[0];
  const chartTabLabel = localize(DATA_LAB_LABELS[chartTab.labelKey]);
  const chartAriaLabel = localize(DATA_LAB_LABELS.chartAria, { 0: chartTabLabel });
  const chartDescription = localize(DATA_LAB_LABELS.chartDescription, {
    0: chartTabLabel,
    1: rows.length,
  });

  const hasTable = table != null && table.columns.length > 0 && table.rows.length > 0;
  const isEmpty = !loading && !failure && !hasTable;
  const heading = title ?? localize(DATA_LAB_LABELS.title);
  let description = localize(DATA_LAB_LABELS.description);
  if (failure) {
    description = localize(DATA_LAB_LABELS.failureTitle);
  } else if (table) {
    description = localize(DATA_LAB_LABELS.summaryRows, {
      0: table.rows.length,
      1: table.columns.length,
    });
  }

  let chart: ReactNode;
  if (chartKind === 'pie') {
    chart = (
      <PieChart
        data={pieRows}
        category={(row) => toText(row.label ?? null)}
        value={(row) => coerceNumber(row.value ?? null) ?? 0}
        ariaLabel={chartAriaLabel}
        description={chartDescription}
        emptyLabel={localize(DATA_LAB_LABELS.chartNoData)}
        onInstance={handleChartInstance}
      />
    );
  } else if (chartKind === 'bar') {
    chart = (
      <BarChart
        data={rows}
        x={xAccessor}
        xLabel={xColumn?.label}
        series={series}
        ariaLabel={chartAriaLabel}
        description={chartDescription}
        emptyLabel={localize(DATA_LAB_LABELS.chartNoData)}
        onInstance={handleChartInstance}
      />
    );
  } else {
    chart = (
      <LineChart
        data={rows}
        x={xAccessor}
        xLabel={xColumn?.label}
        series={series}
        ariaLabel={chartAriaLabel}
        description={chartDescription}
        emptyLabel={localize(DATA_LAB_LABELS.chartNoData)}
        onInstance={handleChartInstance}
      />
    );
  }

  let body: ReactNode = null;
  if (!loading && !failure && !isEmpty && table) {
    const columnOptions = table.columns.map((column) => ({
      value: column.key,
      label: column.label,
    }));
    const numericOptions = numericColumns.map((column) => ({
      value: column.key,
      label: column.label,
    }));
    body = (
      <div className="flex flex-col gap-4 p-4 sm:p-6">
        {importError != null && importError !== '' ? (
          <Alert variant="error" data-testid="datalab-import-error">
            <div className="flex items-center justify-between gap-2">
              <span>{importError}</span>
              {onDismissImportError ? (
                <button
                  type="button"
                  onClick={onDismissImportError}
                  aria-label={localize(DATA_LAB_LABELS.dismiss)}
                  className="rounded p-1 text-text-secondary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </Alert>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={askText}
            onChange={(event) => setAskText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void askData();
              }
            }}
            placeholder={localize(DATA_LAB_LABELS.askData)}
            aria-label={localize(DATA_LAB_LABELS.askData)}
            data-testid="datalab-ask-input"
            className="min-w-0 flex-1 rounded-md border border-border-light bg-surface-primary px-2 py-1 text-sm text-text-primary"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={asking || askText.trim() === ''}
            onClick={() => void askData()}
            data-testid="datalab-ask-apply"
          >
            {localize(DATA_LAB_LABELS.askApply)}
          </Button>
          {askExplanation !== '' && (
            <span className="text-xs text-text-secondary" data-testid="datalab-ask-explanation">
              {askExplanation}
            </span>
          )}
        </div>
        <AnalysisActions
          columns={table.columns}
          filters={filters}
          describeActive={describeActive}
          onDescribe={() => setDescribeActive((active) => !active)}
          onAddFilter={(filter) => setFilters((current) => [...current, filter])}
          onRemoveFilter={(index) =>
            setFilters((current) => current.filter((_item, position) => position !== index))
          }
          onClearFilters={() => setFilters([])}
          onDerive={(item) => setDerived((current) => [...current, item])}
        />

        {stats.length > 0 ? (
          <section className="rounded-lg border border-border-light p-4">
            <h3 className="mb-2 text-sm font-semibold text-text-primary">
              {localize(DATA_LAB_LABELS.describeTitle)}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border-medium text-xs text-text-secondary">
                  <tr>
                    {STAT_HEADERS.map((header) => (
                      <th
                        key={header}
                        scope="col"
                        className="whitespace-nowrap px-2 py-2 font-medium"
                      >
                        {localize(DATA_LAB_LABELS[header])}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-light">
                  {stats.map((stat) => (
                    <tr key={stat.key}>
                      <td className="whitespace-nowrap px-2 py-2 text-text-primary">
                        {stat.label}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-text-secondary">
                        {localize(DATA_LAB_LABELS[TYPE_LABELS[stat.type]])}
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums">{stat.count}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{stat.missing}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{stat.unique}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{formatStat(stat.min)}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{formatStat(stat.max)}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{formatStat(stat.mean)}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{formatStat(stat.sum)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        <section className="rounded-lg border border-border-light p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-text-primary">
              {localize(DATA_LAB_LABELS.chartSectionTitle)}
            </h3>
            <div
              role="group"
              aria-label={localize(DATA_LAB_LABELS.chartSectionTitle)}
              className="inline-flex rounded-lg border border-border-light p-0.5"
            >
              {CHART_TABS.map((tab) => (
                <Button
                  key={tab.kind}
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-pressed={chartKind === tab.kind}
                  data-testid={`datalab-chart-tab-${tab.kind}`}
                  className={cn('h-8 gap-1.5', chartKind === tab.kind && 'bg-surface-active-alt')}
                  onClick={() => setChartKind(tab.kind)}
                >
                  <tab.Icon className="size-4" aria-hidden="true" />
                  {localize(DATA_LAB_LABELS[tab.labelKey])}
                </Button>
              ))}
            </div>
          </div>
          <div className="mb-3 flex flex-wrap items-end gap-2" data-testid="datalab-chart-toolbar">
            {table.columns.length > 1 ? (
              <div className="flex flex-col gap-1">
                <span className="text-[11px] text-text-secondary">
                  {localize(DATA_LAB_LABELS.chartAxisX)}
                </span>
                <Dropdown
                  ariaLabel={localize(DATA_LAB_LABELS.chartAxisX)}
                  value={xColumn?.key ?? ''}
                  onChange={(value) => setXKey(value)}
                  options={columnOptions}
                  sizeClasses="w-36"
                  testId="datalab-chart-x-axis"
                />
              </div>
            ) : null}
            {chartKind === 'pie'
              ? numericColumns.length > 1 && (
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] text-text-secondary">
                      {localize(DATA_LAB_LABELS.chartValue)}
                    </span>
                    <Dropdown
                      ariaLabel={localize(DATA_LAB_LABELS.chartValue)}
                      value={pieValueColumn?.key ?? ''}
                      onChange={(value) => setPieValueKey(value)}
                      options={numericOptions}
                      sizeClasses="w-36"
                      testId="datalab-chart-value"
                    />
                  </div>
                )
              : numericColumns.length > 1 && (
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] text-text-secondary">
                      {localize(DATA_LAB_LABELS.chartSeries)}
                    </span>
                    <Dropdown
                      ariaLabel={localize(DATA_LAB_LABELS.chartSeries)}
                      value={seriesKey}
                      onChange={setSeriesKey}
                      options={[
                        { value: '', label: localize(DATA_LAB_LABELS.chartSeriesAll) },
                        ...numericOptions,
                      ]}
                      sizeClasses="w-44"
                      testId="datalab-chart-series"
                    />
                  </div>
                )}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={exportChartPng}
                data-testid="datalab-export-chart"
              >
                <Download className="size-4" aria-hidden="true" />
                {localize(DATA_LAB_LABELS.exportChart)}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={exportCsv}
                data-testid="datalab-export-csv"
              >
                <Download className="size-4" aria-hidden="true" />
                {localize(DATA_LAB_LABELS.exportCsv)}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={exportXlsx}
                data-testid="datalab-export-xlsx"
              >
                <Download className="size-4" aria-hidden="true" />
                {localize(DATA_LAB_LABELS.exportXlsx)}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={exportAnalysis}
                data-testid="datalab-export-analysis"
              >
                <Download className="size-4" aria-hidden="true" />
                {localize(DATA_LAB_LABELS.exportAnalysis)}
              </Button>
            </div>
          </div>
          {chart}
        </section>

        <section className="rounded-lg border border-border-light p-4">
          <h3 className="mb-3 text-sm font-semibold text-text-primary">
            {localize(DATA_LAB_LABELS.tableSectionTitle)}
          </h3>
          <DataLabTable
            table={{ columns: table.columns, rows }}
            sort={sort}
            onSortChange={setSort}
            totalRowCount={table.rows.length}
            filters={filters}
            onRemoveFilter={(index) =>
              setFilters((current) => current.filter((_item, position) => position !== index))
            }
            onClearFilters={() => setFilters([])}
          />
        </section>

        <PythonPanel table={table} />
      </div>
    );
  }

  const actions = (
    <>
      {!isEmpty && onImportFile != null ? (
        <DataImportZone
          onFile={onImportFile}
          onText={onImportText}
          variant="compact"
          busy={loading}
        />
      ) : null}
      {hasTable && sharedViewName == null ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setShowSave(true);
            setSaveError('');
            setSaveName('');
            setSaveNameTouched(false);
          }}
          data-testid="datalab-save-view"
        >
          <Save className="size-4" aria-hidden="true" />
          {localize(DATA_LAB_LABELS.saveView)}
        </Button>
      ) : null}
      {hasTable && sharedViewName != null ? (
        <>
          <span className="text-xs text-text-secondary">
            {localize(DATA_LAB_LABELS.sharedViewReadOnly)}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setShowSave(true);
              setSaveError('');
              setSaveName(sharedViewName.trim() || localize(DATA_LAB_LABELS.importSharedView));
              setSaveNameTouched(false);
            }}
            data-testid="datalab-import-shared-view"
          >
            <Save className="size-4" aria-hidden="true" />
            {localize(DATA_LAB_LABELS.importSharedView)}
          </Button>
        </>
      ) : null}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleToggleSavedViews}
        aria-expanded={isMobile ? showDashboards : undefined}
        data-testid="datalab-saved-views"
      >
        {localize(DATA_LAB_LABELS.savedViews)}
        {dashboards.length > 0 ? ` (${dashboards.length})` : ''}
      </Button>
      {saveError !== '' && !showSave ? (
        <span role="alert" className="text-xs text-text-destructive">
          {saveError}
        </span>
      ) : null}
      {shareNotice !== '' ? (
        <span role="status" className="text-xs text-text-secondary">
          {shareNotice}
        </span>
      ) : null}
    </>
  );

  return (
    <>
      <WorkspaceShell
        title={heading}
        description={description}
        icon={<Table2 className="size-4" aria-hidden="true" />}
        actions={actions}
        sidebar={
          isMobile ? undefined : (
            <div ref={savedViewsRef} tabIndex={-1} className="focus:outline-none">
              {renderSavedViews(true)}
            </div>
          )
        }
        sidebarLabel={localize(DATA_LAB_LABELS.savedViews)}
        className={className}
        loading={loading}
        loadingLabel={localize(importing ? DATA_LAB_LABELS.importing : DATA_LAB_LABELS.loading)}
        error={failure ?? null}
        onRetry={handleRetry}
        empty={isEmpty}
        emptyTitle={localize(DATA_LAB_LABELS.emptyTitle)}
        emptyDescription={localize(DATA_LAB_LABELS.emptyDescription)}
        emptyIcon={Table2}
        emptyAction={
          onImportFile != null ? (
            <DataImportZone
              onFile={onImportFile}
              onText={onImportText}
              variant="dropzone"
              busy={loading}
              error={importError}
              className="mt-2"
            />
          ) : null
        }
      >
        {body}
      </WorkspaceShell>

      {isMobile && showDashboards ? (
        <div className="fixed inset-0 z-50 flex justify-end">
          <button
            type="button"
            aria-label={localize(DATA_LAB_LABELS.close)}
            onClick={() => setShowDashboards(false)}
            className="absolute inset-0 cursor-default bg-surface-overlay/60"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={localize(DATA_LAB_LABELS.savedViews)}
            className="relative z-10 flex h-full w-80 max-w-[85vw] flex-col gap-3 overflow-y-auto border-l border-border-light bg-surface-primary p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-text-primary">
                {localize(DATA_LAB_LABELS.savedViews)}
              </h2>
              <button
                type="button"
                onClick={() => setShowDashboards(false)}
                aria-label={localize(DATA_LAB_LABELS.close)}
                className="rounded p-1 text-text-secondary hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            {renderSavedViews(false)}
          </aside>
        </div>
      ) : null}

      <SaveViewDialog
        open={showSave}
        name={saveName}
        nameError={showSave ? saveNameError : null}
        error={showSave ? saveError : null}
        saving={saving}
        onNameChange={(value) => {
          setSaveName(value);
          setSaveNameTouched(true);
        }}
        onSave={() => void saveDashboard()}
        onClose={() => {
          setShowSave(false);
          setSaveName('');
          setSaveNameTouched(false);
          setSaveError('');
        }}
      />
    </>
  );
}
