import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAtom } from 'jotai';
import { dataService } from 'librechat-data-provider';
import { Alert, Button, EmptyState, Spinner } from '@librechat/client';
import { ChartBar, ChartLine, ChartPie, Download, Save, Table2 } from 'lucide-react';
import type { DataLabDashboardPayload, DataLabDashboardSummary } from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ChartKind, DataColumnType, DataRow, DataTable, DerivedSeries } from './types';
import {
  aggregateByCategory,
  applyFilters,
  describeTable,
  deriveValues,
  formatCell,
  getNumericColumns,
  pickXColumn,
  sortRows,
} from './analysis';
import {
  dataLabChartKindAtom,
  dataLabDerivedSeriesAtom,
  dataLabFiltersAtom,
  dataLabSortAtom,
} from './atoms';
import { DATA_LAB_LABELS, type DataLabLabelKey } from './labels';
import AnalysisActions from './AnalysisActions';
import { coerceNumber, toText } from './parse';
import { downloadXlsx } from './exportXlsx';
import LineChart from './charts/LineChart';
import DataLabTable from './DataLabTable';
import BarChart from './charts/BarChart';
import PieChart from './charts/PieChart';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type RemoteState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: DataTable }
  | { status: 'error'; error?: string };

export interface DataLabViewProps {
  /** Dataset supplied directly by the host. Keep the reference stable / memoized. */
  dataset?: DataTable | null;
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
 * Composes parsing output into the Data Lab: a chart (line/bar/pie), a sortable
 * table and an analysis bar, across explicit loading, empty, success and
 * failure states with a retry affordance. The dataset arrives through props or
 * an injected `loadData`, so the view carries no backend coupling.
 */
export default function DataLabView({
  dataset,
  isLoading,
  error,
  onRetry,
  loadData,
  title,
  className,
}: DataLabViewProps) {
  const localize = useLocalize();
  const [remote, setRemote] = useState<RemoteState>(() => ({
    status: loadData ? 'loading' : 'idle',
  }));
  const loadRef = useRef(loadData);
  const localizeRef = useRef(localize);
  const [chartKind, setChartKind] = useAtom(dataLabChartKindAtom);
  const [sort, setSort] = useAtom(dataLabSortAtom);
  const [filters, setFilters] = useAtom(dataLabFiltersAtom);
  const [derived, setDerived] = useAtom(dataLabDerivedSeriesAtom);
  const [describeActive, setDescribeActive] = useState(false);
  const [savedTable, setSavedTable] = useState<DataTable | null>(null);
  const [savedView, setSavedView] = useState<{
    filters: DataLabDashboardPayload['filters'];
    derived: DerivedSeries[];
    chartKind: ChartKind;
  } | null>(null);
  const [dashboards, setDashboards] = useState<DataLabDashboardSummary[]>([]);
  const [saveName, setSaveName] = useState('');
  const [showSave, setShowSave] = useState(false);
  const [showDashboards, setShowDashboards] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [askText, setAskText] = useState('');
  const [asking, setAsking] = useState(false);
  const [askExplanation, setAskExplanation] = useState('');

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
    }
  }, [dataset]);

  useEffect(() => {
    if (table) {
      setSort(null);
      setFilters([]);
      setDerived([]);
      setDescribeActive(false);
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

  const loadDashboards = useCallback(async () => {
    try {
      const result = await dataService.listDataLabDashboards();
      setDashboards(result.dashboards ?? []);
    } catch {
      setDashboards([]);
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
        await loadDashboards();
      } catch {
        setSaveError(localize(DATA_LAB_LABELS.deleteViewFailed));
      }
    },
    [loadDashboards, localize],
  );

  const saveDashboard = useCallback(async () => {
    if (!table || saveName.trim() === '') {
      return;
    }
    try {
      setSaveError('');
      await dataService.saveDataLabDashboard({
        name: saveName.trim(),
        table: table as unknown as { columns: unknown[]; rows: unknown[] },
        filters: filters as unknown[],
        derived: derived as unknown[],
        chartKind,
      });
      setSaveName('');
      setShowSave(false);
      await loadDashboards();
    } catch {
      setSaveError(localize(DATA_LAB_LABELS.failureDescription));
    }
  }, [chartKind, derived, filters, loadDashboards, localize, saveName, table]);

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

  const xColumn = useMemo(() => (table ? pickXColumn(table) : undefined), [table]);
  const numericColumns = useMemo(() => (table ? getNumericColumns(table) : []), [table]);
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
    const base = numericColumns.slice(0, 3).map((column) => ({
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
  }, [numericColumns, derived, derivedValues]);

  const xAccessor = useCallback(
    (row: DataRow) => (xColumn ? toText(row[xColumn.key] ?? null) : ''),
    [xColumn],
  );

  const pieRows = useMemo<DataRow[]>(() => {
    if (!table || !xColumn || numericColumns.length === 0) {
      return [];
    }
    return aggregateByCategory(rows, xColumn.key, numericColumns[0].key).map((item) => ({
      label: item.label,
      value: item.value,
    }));
  }, [table, rows, xColumn, numericColumns]);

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

  const handleRetry = useCallback(() => {
    if (onRetry) {
      onRetry();
    }
    if (usingRemote) {
      void load();
    }
  }, [onRetry, usingRemote, load]);

  const chartTab = CHART_TABS.find((tab) => tab.kind === chartKind) ?? CHART_TABS[0];
  const chartTabLabel = localize(DATA_LAB_LABELS[chartTab.labelKey]);
  const chartAriaLabel = localize(DATA_LAB_LABELS.chartAria, { 0: chartTabLabel });
  const chartDescription = localize(DATA_LAB_LABELS.chartDescription, {
    0: chartTabLabel,
    1: rows.length,
  });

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
      />
    );
  }

  let body: ReactNode;
  if (loading) {
    body = (
      <p
        role="status"
        className="flex items-center gap-2 text-sm text-text-secondary"
        data-testid="datalab-status"
      >
        <Spinner className="size-4" aria-hidden="true" />
        {localize(DATA_LAB_LABELS.loading)}
      </p>
    );
  } else if (failure) {
    body = (
      <Alert variant="error" data-testid="datalab-status">
        <div className="flex flex-col gap-2">
          <span className="font-medium">{localize(DATA_LAB_LABELS.failureTitle)}</span>
          <span>{failure}</span>
          <div>
            <Button type="button" variant="outline" size="sm" onClick={handleRetry}>
              {localize(DATA_LAB_LABELS.retry)}
            </Button>
          </div>
        </div>
      </Alert>
    );
  } else if (!table || table.columns.length === 0 || table.rows.length === 0) {
    body = (
      <EmptyState
        icon={Table2}
        title={localize(DATA_LAB_LABELS.emptyTitle)}
        description={localize(DATA_LAB_LABELS.emptyDescription)}
      />
    );
  } else {
    body = (
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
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
            onClick={() => {
              setShowSave((open) => !open);
              setSaveError('');
            }}
            data-testid="datalab-save-view"
          >
            <Save className="size-4" aria-hidden="true" />
            {localize(DATA_LAB_LABELS.saveView)}
          </Button>
          {showSave && (
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={saveName}
                onChange={(event) => setSaveName(event.target.value)}
                placeholder={localize(DATA_LAB_LABELS.saveViewName)}
                aria-label={localize(DATA_LAB_LABELS.saveViewName)}
                maxLength={80}
                className="rounded-md border border-border-light bg-surface-primary px-2 py-1 text-sm text-text-primary"
              />
              <Button
                type="button"
                variant="submit"
                size="sm"
                onClick={() => void saveDashboard()}
                disabled={saveName.trim() === ''}
                data-testid="datalab-save-view-confirm"
              >
                {localize(DATA_LAB_LABELS.save)}
              </Button>
            </div>
          )}
        </div>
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
                  className={cn('h-8 gap-1.5', chartKind === tab.kind && 'bg-surface-active-alt')}
                  onClick={() => setChartKind(tab.kind)}
                >
                  <tab.Icon className="size-4" aria-hidden="true" />
                  {localize(DATA_LAB_LABELS[tab.labelKey])}
                </Button>
              ))}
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
          />
        </section>
      </div>
    );
  }

  const heading = title ?? localize(DATA_LAB_LABELS.title);

  return (
    <section
      aria-label={heading}
      className={cn('flex h-full w-full flex-col gap-4 p-4', className)}
    >
      <header className="flex flex-col gap-1">
        <h2 className="text-base font-semibold text-text-primary">{heading}</h2>
        {table ? (
          <p className="text-xs text-text-secondary">
            {localize(DATA_LAB_LABELS.summaryRows, {
              0: table.rows.length,
              1: table.columns.length,
            })}
          </p>
        ) : null}
      </header>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setShowDashboards((open) => !open);
            void loadDashboards();
          }}
          data-testid="datalab-saved-views"
        >
          {localize(DATA_LAB_LABELS.savedViews)}
          {dashboards.length > 0 ? ` (${dashboards.length})` : ''}
        </Button>
        {saveError !== '' && (
          <span role="alert" className="text-xs text-text-destructive">
            {saveError}
          </span>
        )}
      </div>
      {showDashboards && (
        <ul
          className="flex flex-col gap-1 rounded-lg border border-border-light p-2 text-sm"
          data-testid="datalab-dashboard-list"
        >
          {dashboards.length === 0 ? (
            <li className="px-1 py-1 text-text-secondary">
              {localize(DATA_LAB_LABELS.noSavedViews)}
            </li>
          ) : (
            dashboards.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void openDashboard(item.id)}
                  className="truncate text-left text-text-primary hover:underline"
                >
                  {item.name}
                </button>
                <button
                  type="button"
                  onClick={() => void removeDashboard(item.id)}
                  aria-label={`${localize(DATA_LAB_LABELS.deleteView)}: ${item.name}`}
                  className="shrink-0 text-xs text-text-secondary hover:text-text-destructive"
                >
                  {localize(DATA_LAB_LABELS.deleteView)}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
      {body}
    </section>
  );
}
