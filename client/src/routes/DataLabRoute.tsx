import { useCallback, useEffect, useState } from 'react';
import { Provider } from 'jotai';
import type { DataTable } from '~/components/DataLab';
import { DATA_LAB_LABELS, DataLabView, parseTable, parseXlsx } from '~/components/DataLab';
import { useLocalize } from '~/hooks';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const TEXT_MIME_TYPES = new Set([
  'text/csv',
  'text/tab-separated-values',
  'text/plain',
  'application/json',
]);

function isSupportedFile(file: File): boolean {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx') || file.type === XLSX_MIME) {
    return true;
  }
  return /\.(csv|tsv|json|txt)$/.test(name) || TEXT_MIME_TYPES.has(file.type);
}

/**
 * Route shell for Data Lab: imports a local CSV/TSV/JSON/XLSX file (browse,
 * drag-and-drop or paste) and hands the parsed table to the backend-agnostic
 * view. A single import handler feeds the dropzone and the page-level paste
 * listener so the user can paste a file or table text from anywhere.
 */
export default function DataLabRoute() {
  const localize = useLocalize();
  const [dataset, setDataset] = useState<DataTable | null>(null);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);

  const commitTable = useCallback((table: DataTable) => {
    if (table.columns.length === 0 || table.rows.length === 0) {
      throw new Error('empty dataset');
    }
    setDataset(table);
    setError('');
  }, []);

  const handleFile = useCallback(
    async (file: File) => {
      setImporting(true);
      setError('');
      try {
        if (!isSupportedFile(file)) {
          throw new Error('unsupported file');
        }
        const table =
          file.name.toLowerCase().endsWith('.xlsx') || file.type === XLSX_MIME
            ? await parseXlsx(await file.arrayBuffer())
            : parseTable(await file.text());
        commitTable(table);
      } catch {
        setError(localize(DATA_LAB_LABELS.importFailed));
      } finally {
        setImporting(false);
      }
    },
    [commitTable, localize],
  );

  const handleText = useCallback(
    async (text: string) => {
      setImporting(true);
      setError('');
      try {
        commitTable(parseTable(text));
      } catch {
        setError(localize(DATA_LAB_LABELS.importFailed));
      } finally {
        setImporting(false);
      }
    },
    [commitTable, localize],
  );

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      const files = event.clipboardData?.files;
      if (files && files.length > 0) {
        event.preventDefault();
        void handleFile(files[0]);
        return;
      }
      const text = event.clipboardData?.getData('text/plain') ?? '';
      if (text.trim() !== '') {
        event.preventDefault();
        void handleText(text);
      }
    };
    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [handleFile, handleText]);

  return (
    <Provider>
      <DataLabView
        dataset={dataset}
        isLoading={importing}
        importing={importing}
        importError={error || null}
        onImportFile={handleFile}
        onImportText={handleText}
        onDismissImportError={() => setError('')}
      />
    </Provider>
  );
}
