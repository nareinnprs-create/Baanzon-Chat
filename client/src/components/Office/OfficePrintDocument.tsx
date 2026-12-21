import { useMemo } from 'react';
import { createPortal } from 'react-dom';
import type { DocContent, OfficeDocument, SheetContent, SlidesContent } from './types';
import { docContentOf, sheetContentOf, slidesContentOf } from './model';
import { OFFICE_LABELS as L, useOfficeLocalize } from './labels';
import { evaluateSheet } from './formula';

export interface OfficePrintDocumentProps {
  document: OfficeDocument | null;
}

const PRINT_HEADING_CLASSES: Record<number, string> = {
  1: 'text-xl font-semibold text-text-primary',
  2: 'text-lg font-semibold text-text-primary',
  3: 'text-base font-semibold text-text-primary',
};

function PrintDocs({ title, content }: { title: string; content: DocContent }) {
  const t = useOfficeLocalize();
  return (
    <article className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold text-text-primary">{title}</h1>
      {content.blocks.map((block) => {
        if (block.type === 'heading') {
          const level = block.level ?? 1;
          return (
            <h2 key={block.id} className={PRINT_HEADING_CLASSES[level] ?? PRINT_HEADING_CLASSES[1]}>
              {block.text}
            </h2>
          );
        }
        if (block.type === 'list') {
          const items = (block.items ?? []).filter((item) => item.trim() !== '');
          return block.ordered ? (
            <ol key={block.id} className="list-decimal pl-6 text-sm text-text-primary">
              {items.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ol>
          ) : (
            <ul key={block.id} className="list-disc pl-6 text-sm text-text-primary">
              {items.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          );
        }
        if (block.type === 'code') {
          return (
            <pre
              key={block.id}
              className="whitespace-pre-wrap rounded-lg border border-border-light bg-surface-secondary p-3 font-mono text-xs text-text-primary"
            >
              {block.text}
            </pre>
          );
        }
        if (block.type === 'table') {
          const rows = block.rows ?? [];
          return (
            <div key={block.id} className="flex flex-col gap-1">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr>
                    {(rows[0] ?? []).map((cell, index) => (
                      <th
                        key={index}
                        className="border border-border-medium px-2 py-1 text-left font-semibold text-text-primary"
                      >
                        {cell}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(1).map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {row.map((cell, cellIndex) => (
                        <td
                          key={cellIndex}
                          className="border border-border-medium px-2 py-1 text-text-primary"
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              {block.caption ? (
                <p className="text-xs italic text-text-secondary">{block.caption}</p>
              ) : null}
            </div>
          );
        }
        if (block.type === 'image') {
          return (
            <figure key={block.id} className="flex flex-col items-center gap-1">
              {block.url ? (
                <img
                  src={block.url}
                  alt={block.alt || t(L.blockPreviewAlt)}
                  className="max-h-96 max-w-full object-contain"
                />
              ) : null}
              {block.caption ? (
                <figcaption className="text-xs italic text-text-secondary">
                  {block.caption}
                </figcaption>
              ) : null}
            </figure>
          );
        }
        if (block.type === 'link') {
          return (
            <p key={block.id} className="text-sm text-text-primary">
              <a href={block.url} className="underline">
                {block.text || block.url}
              </a>
            </p>
          );
        }
        return (
          <p key={block.id} className="whitespace-pre-wrap text-sm text-text-primary">
            {block.text}
          </p>
        );
      })}
    </article>
  );
}

function PrintSlides({ title, content }: { title: string; content: SlidesContent }) {
  const t = useOfficeLocalize();
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-text-primary">{title}</h1>
      {content.slides.map((slide, index) => (
        <section
          key={slide.id}
          className="flex break-after-page flex-col gap-3 rounded-xl border border-border-medium p-6"
        >
          <span className="text-xs text-text-secondary">{t(L.printPage, { 0: index + 1 })}</span>
          <h2 className="text-xl font-semibold text-text-primary">{slide.title}</h2>
          {slide.bullets.some((bullet) => bullet.trim() !== '') ? (
            <ul className="list-disc pl-6 text-sm text-text-primary">
              {slide.bullets
                .filter((bullet) => bullet.trim() !== '')
                .map((bullet, bulletIndex) => (
                  <li key={bulletIndex}>{bullet}</li>
                ))}
            </ul>
          ) : null}
          {slide.image?.url ? (
            <img
              src={slide.image.url}
              alt={slide.image.alt || t(L.blockPreviewAlt)}
              className="max-h-72 max-w-full object-contain"
            />
          ) : null}
          {slide.notes ? (
            <p className="whitespace-pre-wrap text-xs italic text-text-secondary">{slide.notes}</p>
          ) : null}
        </section>
      ))}
    </div>
  );
}

function PrintSheet({ title, content }: { title: string; content: SheetContent }) {
  const evaluated = useMemo(() => evaluateSheet(content), [content]);
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-bold text-text-primary">{title}</h1>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr>
            {content.columns.map((column) => (
              <th
                key={column.id}
                className="border border-border-medium px-2 py-1 text-left font-semibold text-text-primary"
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {content.rows.map((row, rowIndex) => (
            <tr key={row.id}>
              {content.columns.map((column) => {
                const raw = row.cells[column.id] ?? '';
                const cell = evaluated.rows[rowIndex]?.cells?.[column.id];
                const display = raw.trim().startsWith('=') ? (cell?.display ?? '') : raw;
                return (
                  <td
                    key={column.id}
                    className="border border-border-medium px-2 py-1 text-text-primary"
                  >
                    {display}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Layout-only print isolation: hides the app shell while the document prints. */
const PRINT_ISOLATION_STYLES = `
@media print {
  body > *:not(.office-print-root) { display: none !important; }
  .office-print-root { display: block !important; }
  @page { margin: 12mm; }
}
`;

function PrintBody({ document }: { document: OfficeDocument }) {
  if (document.kind === 'slides') {
    return <PrintSlides title={document.title} content={slidesContentOf(document)} />;
  }
  if (document.kind === 'sheet') {
    return <PrintSheet title={document.title} content={sheetContentOf(document)} />;
  }
  return <PrintDocs title={document.title} content={docContentOf(document)} />;
}

/**
 * Print-only rendering used by the "Print / PDF" export fallback. Hidden on
 * screen and revealed in a body portal while `window.print()` runs.
 */
export default function OfficePrintDocument({ document: doc }: OfficePrintDocumentProps) {
  if (!doc || typeof globalThis.document === 'undefined') {
    return null;
  }
  return createPortal(
    <div
      data-testid="office-print-document"
      className="office-print-root hidden bg-surface-primary p-8 text-text-primary print:block"
    >
      <style>{PRINT_ISOLATION_STYLES}</style>
      <PrintBody document={doc} />
    </div>,
    globalThis.document.body,
  );
}
