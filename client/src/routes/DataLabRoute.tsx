import { useState } from 'react';
import { Provider } from 'jotai';
import type { DataTable } from '~/components/DataLab';
import { DATA_LAB_LABELS, DataLabView, parseTable, parseXlsx } from '~/components/DataLab';
import { useLocalize } from '~/hooks';

/**
 * Route shell for Data Lab: lets the user open a local CSV/JSON/XLSX file, then
 * hands the parsed table to the backend-agnostic view.
 */
export default function DataLabRoute() {
  const localize = useLocalize();
  const [dataset, setDataset] = useState<DataTable | null>(null);
  const [error, setError] = useState('');

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    try {
      const table = file.name.toLowerCase().endsWith('.xlsx')
        ? await parseXlsx(await file.arrayBuffer())
        : parseTable(await file.text());
      if (table.columns.length === 0 || table.rows.length === 0) {
        throw new Error('empty dataset');
      }
      setDataset(table);
      setError('');
    } catch {
      setError(localize(DATA_LAB_LABELS.importFailed));
    } finally {
      event.target.value = '';
    }
  };

  return (
    <Provider>
      <div className="flex h-full w-full flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-border-light px-4 py-2">
          <label className="flex cursor-pointer items-center gap-2 rounded-md border border-border-light px-2 py-1 text-xs text-text-secondary hover:bg-surface-hover">
            {localize(DATA_LAB_LABELS.importFile)}
            <input
              type="file"
              accept=".csv,.tsv,.json,.txt,.xlsx,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={handleFile}
              data-testid="datalab-file-input"
              className="sr-only"
            />
          </label>
          {error !== '' && (
            <span role="alert" className="text-xs text-text-destructive">
              {error}
            </span>
          )}
        </div>
        <div className="min-h-0 flex-1">
          <DataLabView dataset={dataset} />
        </div>
      </div>
    </Provider>
  );
}
