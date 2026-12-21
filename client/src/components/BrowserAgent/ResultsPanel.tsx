import { Button } from '@librechat/client';
import { ExternalLink, Image as ImageIcon, Link2, Table2 } from 'lucide-react';
import type { BrowserRunRecord, BrowserTable } from './types';
import { localizeBrowserAgent } from './labels';
import useLocalize from '~/hooks/useLocalize';

export interface ResultsPanelProps {
  run: BrowserRunRecord;
  onOpenScreenshot: (url: string) => void;
}

function ResultTable({ table, index }: { table: BrowserTable; index: number }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border-light">
      <table
        className="w-full border-collapse text-left text-xs"
        data-testid={`browser-agent-table-${index}`}
      >
        {table.headers.length > 0 ? (
          <thead className="bg-surface-secondary text-text-secondary">
            <tr>
              {table.headers.map((header, cellIndex) => (
                <th
                  key={`${header}-${cellIndex}`}
                  className="border-b border-border-light px-2 py-1.5 font-medium"
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>
        ) : null}
        <tbody>
          {table.rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-b border-border-light last:border-b-0">
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className="px-2 py-1.5 text-text-primary">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Aggregated extracted results for the finished run plus the screenshot gallery. */
export default function ResultsPanel({ run, onOpenScreenshot }: ResultsPanelProps) {
  const localize = useLocalize();
  const results = run.results;
  const hasContent =
    results != null &&
    (Boolean(results.text) ||
      (results.links?.length ?? 0) > 0 ||
      (results.tables?.length ?? 0) > 0 ||
      (results.screenshots?.length ?? 0) > 0);

  return (
    <section
      className="flex flex-col gap-3 rounded-xl border border-border-light bg-surface-primary p-3 sm:p-4"
      data-testid="browser-agent-results"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-text-primary">
          {localizeBrowserAgent(localize, 'resultsHeading')}
        </h2>
        {results?.finalUrl ? (
          <a
            href={results.finalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-text-secondary hover:text-text-primary"
          >
            <ExternalLink className="size-3.5" aria-hidden="true" />
            {results.title || results.finalUrl}
          </a>
        ) : null}
      </div>

      {!hasContent ? (
        <p className="text-xs text-text-secondary">
          {localizeBrowserAgent(localize, 'resultsEmpty')}
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          {results?.text ? (
            <div className="flex flex-col gap-1.5">
              <h3 className="text-xs font-medium text-text-secondary">
                {localizeBrowserAgent(localize, 'extractedText')}
              </h3>
              <pre
                data-testid="browser-agent-result-text"
                className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-secondary p-3 font-sans text-xs text-text-primary"
              >
                {results.text}
              </pre>
            </div>
          ) : null}

          {results?.links && results.links.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <h3 className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
                <Link2 className="size-3.5" aria-hidden="true" />
                {`${localizeBrowserAgent(localize, 'extractedLinks')} (${results.links.length})`}
              </h3>
              <ul
                data-testid="browser-agent-result-links"
                className="flex max-h-56 flex-col gap-1 overflow-auto rounded-lg border border-border-light p-2 text-xs"
              >
                {results.links.map((link, index) => (
                  <li key={`${link.href}-${index}`} className="break-all">
                    <a
                      href={link.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-text-secondary underline-offset-2 hover:text-text-primary hover:underline"
                    >
                      {link.text || link.href}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {results?.tables && results.tables.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <h3 className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
                <Table2 className="size-3.5" aria-hidden="true" />
                {`${localizeBrowserAgent(localize, 'extractedTables')} (${results.tables.length})`}
              </h3>
              <div className="flex flex-col gap-2" data-testid="browser-agent-result-tables">
                {results.tables.map((table, index) => (
                  <ResultTable key={index} table={table} index={index} />
                ))}
              </div>
            </div>
          ) : null}

          {results?.screenshots && results.screenshots.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <h3 className="flex items-center gap-1.5 text-xs font-medium text-text-secondary">
                <ImageIcon className="size-3.5" aria-hidden="true" />
                {`${localizeBrowserAgent(localize, 'screenshots')} (${results.screenshots.length})`}
              </h3>
              <div className="flex flex-wrap gap-2" data-testid="browser-agent-result-screenshots">
                {results.screenshots.map((url, index) => (
                  <Button
                    key={`${url}-${index}`}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onOpenScreenshot(url)}
                  >
                    <ImageIcon className="size-3.5" aria-hidden="true" />
                    {localizeBrowserAgent(localize, 'openScreenshot')}
                  </Button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
}
